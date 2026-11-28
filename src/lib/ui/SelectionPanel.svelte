<script lang="ts">
  import type { Side, Sketch, WallOpeningCheck } from '../domain/sketch';
  import CmInput from './CmInput.svelte';
  import MeasureEditor from './MeasureEditor.svelte';
  import OpeningsEditor from './OpeningsEditor.svelte';
  import * as E from './sketchEdit';
  import { DEFAULT_HEIGHT, HEIGHT_BOUNDS, safeLevelInfo } from './levels';
  import type { Positions, SelItem } from './sketchEdit';

  interface Props {
    sketch: Sketch;
    pos: Positions;
    residuals: Record<string, number>;
    warnCm: number;
    selection: SelItem[];
    checks: Record<string, WallOpeningCheck>;
    onedit: (next: Sketch) => void;
    onclear: () => void;
    /** Building height from the config (placeholder for the per-wall height). */
    defaultHeight?: number;
    /** Fixed levels from the config (null = automatic). */
    levelsOverride?: number | null;
  }
  let p: Props = $props();

  const points = $derived(p.selection.filter((s) => s.kind === 'point').map((s) => s.id));
  const walls = $derived(p.selection.filter((s) => s.kind === 'wall').map((s) => s.id));
  const kind = $derived(
    walls.length === 1 && points.length === 0 ? 'wall'
    : points.length === 1 && walls.length === 0 ? 'corner'
    : points.length === 2 ? 'pair'
    : points.length === 1 && walls.length === 1 ? 'pointLine'
    : 'none',
  );

  const E_ = (id: string) => E.pointLabel(p.sketch, id);
  const W_ = (id: string) => E.wallLabelOf(p.sketch, id);
  const isWarn = (id: string | undefined, isAngle = false) => {
    if (!id) return false;
    const r = p.residuals[id];
    if (r === undefined) return false;
    return Math.abs(r) >= (isAngle ? E.angleWarnDeg(p.warnCm) : p.warnCm);
  };

  // ---- wall ----
  const wall = $derived(kind === 'wall' ? E.getWall(p.sketch, walls[0]) : undefined);
  const wallLen = $derived(wall ? E.wallLength(p.sketch, p.pos, wall.id) : null);
  const lenM = $derived(wall ? E.findDistance(p.sketch, wall.a, wall.b) : undefined);
  const sides: { v: Side; label: string }[] = [
    { v: 'left', label: 'Seite A' },
    { v: 'right', label: 'Seite B' },
    { v: 'none', label: 'kein Gerüst' },
  ];

  const ownHeight = $derived(wall?.height ?? null);
  const effHeight = $derived(ownHeight ?? p.defaultHeight ?? DEFAULT_HEIGHT);
  const wallLevelInfo = $derived(safeLevelInfo(effHeight, p.levelsOverride));

  // ---- corner ----
  const corner = $derived(kind === 'corner' ? points[0] : null);
  const cw = $derived(corner ? E.cornerWalls(p.sketch, corner) : {});
  const angleM = $derived(cw.inWall && cw.outWall ? E.findAngle(p.sketch, cw.inWall.id, cw.outWall.id) : undefined);
  const turn = $derived(cw.inWall && cw.outWall ? E.turnBetween(p.sketch, p.pos, cw.inWall.id, cw.outWall.id) : null);
  const angleMode = $derived<E.AngleMode>(!angleM ? 'free' : angleM.assumed ? 'assumed' : 'measured');
  const angleDir = $derived<1 | -1>((angleM?.value ?? turn ?? 90) < 0 ? -1 : 1);
  const turnText = (t: number | null) =>
    t == null ? '–' : Math.abs(t) < 0.05 ? '0° (gerade)' : `${E.fmtNum(Math.abs(t))}° ${t > 0 ? 'rechts' : 'links'}`;

  function setMeasuredAngle(abs: number | null, dir: 1 | -1) {
    if (!corner || abs == null) return;
    p.onedit(E.setCornerAngle(p.sketch, corner, 'measured', dir * abs, turn));
  }

  // ---- pair / pointLine ----
  const pairM = $derived(kind === 'pair' ? E.findDistance(p.sketch, points[0], points[1]) : undefined);
  const pairWall = $derived(kind === 'pair' ? E.wallBetween(p.sketch, points[0], points[1]) : undefined);
  const plWall = $derived(kind === 'pointLine' ? E.getWall(p.sketch, walls[0]) : undefined);
  const plM = $derived(kind === 'pointLine' ? E.findPointLine(p.sketch, points[0], walls[0]) : undefined);
</script>

<div class="sel">
  <div class="head">
    <strong>
      {#if kind === 'wall' && wall}Wand {W_(wall.id)} <span class="sub">({E_(wall.a)}–{E_(wall.b)})</span>
      {:else if kind === 'corner' && corner}Ecke {E_(corner)}
      {:else if kind === 'pair'}{E_(points[0])} und {E_(points[1])}
      {:else if kind === 'pointLine'}{E_(points[0])} und {W_(walls[0])}
      {:else}Auswahl{/if}
    </strong>
    <button type="button" class="btn small" onclick={p.onclear}>Fertig</button>
  </div>

  {#if kind === 'wall' && wall}
    <MeasureEditor
      title="Wandlänge"
      measurement={lenM}
      current={wallLen}
      residual={lenM ? p.residuals[lenM.id] : undefined}
      warn={isWarn(lenM?.id)}
      addLabel="Länge setzen"
      onadd={(v) => p.onedit(E.setDistance(p.sketch, wall.a, wall.b, v))}
      onupdate={(v) => lenM && p.onedit(E.updateMeasurement(p.sketch, lenM.id, { value: v }))}
      onfixed={(f) => lenM && p.onedit(E.updateMeasurement(p.sketch, lenM.id, { fixed: f }))}
      onremove={() => lenM && p.onedit(E.removeMeasurement(p.sketch, lenM.id))}
    />

    <div class="block">
      <div class="title">Gerüstseite</div>
      <div class="segmented" role="radiogroup" aria-label="Gerüstseite">
        {#each sides as s (s.v)}
          <button type="button" role="radio" aria-checked={wall.scaffoldSide === s.v}
            onclick={() => p.onedit(E.setSide(p.sketch, wall.id, s.v))}>{s.label}</button>
        {/each}
      </div>
      <p class="hint">A = links, B = rechts in Richtung {E_(wall.a)} → {E_(wall.b)}. Schraffiert = Gebäude.</p>
      <button type="button" class="btn small" onclick={() => p.onedit(E.flipAllSides(p.sketch))}>⇄ Gerüstseite überall wechseln</button>
    </div>

    <div class="block">
      <label class="title" for="wall-height">Höhe dieser Wand</label>
      <div class="row">
        <CmInput
          id="wall-height"
          label="Höhe dieser Wand"
          value={ownHeight}
          placeholder={`${p.defaultHeight ?? DEFAULT_HEIGHT} (Gebäudehöhe)`}
          allowEmpty
          min={HEIGHT_BOUNDS.min}
          max={HEIGHT_BOUNDS.max}
          onchange={(v) => p.onedit(E.setWallHeight(p.sketch, wall.id, v))}
        />
        {#if ownHeight !== null}
          <button type="button" class="btn small" onclick={() => p.onedit(E.setWallHeight(p.sketch, wall.id, null))}>Wie Gebäude</button>
        {/if}
      </div>
      <p class="hint">
        {ownHeight === null ? `Leer = Gebäudehöhe ${p.defaultHeight ?? DEFAULT_HEIGHT} cm.` : 'Eigene Höhe für diese Wand.'}
        {#if wallLevelInfo.ok}{wallLevelInfo.info.text}{/if}
      </p>
    </div>

    <div class="block">
      <OpeningsEditor
        {wall}
        fromLabel={E_(wall.a)}
        toLabel={E_(wall.b)}
        length={wallLen}
        check={p.checks[wall.id] ?? null}
        warnCm={p.warnCm}
        onadd={(k) => p.onedit(E.addOpening(p.sketch, wall.id, k))}
        onupdate={(id, patch) => p.onedit(E.updateOpening(p.sketch, wall.id, id, patch))}
        onremove={(id) => p.onedit(E.removeOpening(p.sketch, wall.id, id))}
        onclosinggap={(g) => p.onedit(E.setClosingGap(p.sketch, wall.id, g))}
      />
    </div>
  {:else if kind === 'corner' && corner}
    {#if !cw.inWall || !cw.outWall}
      <p class="hint">Endpunkt der Wandkette – hier gibt es keinen Winkel.</p>
    {:else}
      <p class="info">Winkel {W_(cw.inWall.id)} → {W_(cw.outWall.id)}: aktuell {turnText(turn)}</p>
      <div class="segmented modes" role="radiogroup" aria-label="Winkel an der Ecke">
        <button type="button" role="radio" aria-checked={angleMode === 'assumed'}
          onclick={() => p.onedit(E.setCornerAngle(p.sketch, corner, 'assumed', undefined, angleM?.value ?? turn))}>Rechter Winkel angenommen</button>
        <button type="button" role="radio" aria-checked={angleMode === 'measured'}
          onclick={() => setMeasuredAngle(Math.round(Math.abs(angleM?.value ?? turn ?? 90) * 10) / 10, angleDir)}>Gemessen</button>
        <button type="button" role="radio" aria-checked={angleMode === 'free'}
          onclick={() => p.onedit(E.setCornerAngle(p.sketch, corner, 'free'))}>Frei</button>
      </div>
      {#if angleMode === 'measured' && angleM}
        <div class="row">
          <div class="segmented dir" role="radiogroup" aria-label="Richtung">
            <button type="button" role="radio" aria-checked={angleDir === -1} onclick={() => setMeasuredAngle(Math.abs(angleM.value), -1)}>↰ Links</button>
            <button type="button" role="radio" aria-checked={angleDir === 1} onclick={() => setMeasuredAngle(Math.abs(angleM.value), 1)}>↱ Rechts</button>
          </div>
          <CmInput label="Abknickwinkel in Grad" value={Math.abs(angleM.value)} unit="°" decimals min={0} max={180}
            onchange={(v) => setMeasuredAngle(v, angleDir)} />
        </div>
        <p class="hint">Abknickwinkel: 0° = gerade weiter, 90° = rechter Winkel. Abweichung {E.residualText(p.residuals[angleM.id], '°')}</p>
      {:else if angleMode === 'free'}
        <p class="hint">Ohne Winkel: Die Ecke muss durch ein Diagonalmass bestimmt werden.</p>
      {:else}
        <p class="hint">Annahme ±90°. Abweichung {E.residualText(angleM ? p.residuals[angleM.id] : undefined, '°')}</p>
      {/if}
    {/if}
    <p class="hint tip">Tipp: Eine zweite Ecke antippen für ein Diagonalmass, oder eine Wand für «Abstand Ecke–Wand».</p>
  {:else if kind === 'pair'}
    <MeasureEditor
      title={pairWall ? `Länge ${W_(pairWall.id)}` : `Mass zwischen ${E_(points[0])} und ${E_(points[1])}`}
      measurement={pairM}
      current={E.dist(p.pos, points[0], points[1])}
      residual={pairM ? p.residuals[pairM.id] : undefined}
      warn={isWarn(pairM?.id)}
      addLabel="Mass hinzufügen"
      onadd={(v) => p.onedit(E.setDistance(p.sketch, points[0], points[1], v))}
      onupdate={(v) => pairM && p.onedit(E.updateMeasurement(p.sketch, pairM.id, { value: v }))}
      onfixed={(f) => pairM && p.onedit(E.updateMeasurement(p.sketch, pairM.id, { fixed: f }))}
      onremove={() => pairM && p.onedit(E.removeMeasurement(p.sketch, pairM.id))}
    />
  {:else if kind === 'pointLine' && plWall}
    {#if plWall.a === points[0] || plWall.b === points[0]}
      <p class="hint">Die Ecke {E_(points[0])} liegt auf der Wand {W_(plWall.id)} – kein Abstand möglich.</p>
    {:else}
      <MeasureEditor
        title={`Abstand Ecke ${E_(points[0])} – Wand ${W_(plWall.id)} (senkrecht)`}
        measurement={plM}
        current={E.pointLineDist(p.sketch, p.pos, points[0], plWall.id)}
        residual={plM ? p.residuals[plM.id] : undefined}
        warn={isWarn(plM?.id)}
        addLabel="Abstand hinzufügen"
        onadd={(v) => p.onedit(E.setPointLine(p.sketch, points[0], plWall.id, v))}
        onupdate={(v) => plM && p.onedit(E.updateMeasurement(p.sketch, plM.id, { value: v }))}
        onfixed={(f) => plM && p.onedit(E.updateMeasurement(p.sketch, plM.id, { fixed: f }))}
        onremove={() => plM && p.onedit(E.removeMeasurement(p.sketch, plM.id))}
      />
    {/if}
  {/if}
</div>

<style>
  .sel { display: flex; flex-direction: column; gap: 0.6rem; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .head strong { font-size: 1.1rem; }
  .sub { color: var(--muted); font-weight: 500; }
  .block { display: flex; flex-direction: column; gap: 0.35rem; padding-top: 0.5rem; border-top: 1px solid var(--border); }
  .title { font-weight: 700; }
  .row { display: flex; gap: 0.4rem; align-items: stretch; }
  .row > :global(.wrap) { flex: 1; }
  .dir { flex: 1.3; }
  .modes > button { font-size: 0.88rem; }
  .info { margin: 0; font-weight: 600; }
  .hint { margin: 0; font-size: 0.86rem; color: var(--muted); }
  .tip { font-style: italic; }
</style>
