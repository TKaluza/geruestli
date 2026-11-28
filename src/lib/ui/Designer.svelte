<script lang="ts">
  import type { CornerInfo, Outline, PackingItem, Plan, Point, ScaffoldConfig, ScaffoldSystem, Vec } from '../domain/types';
  import type { Inventory } from '../domain/inventory';
  import type { OpeningPosition, Sketch, SketchSolution, WallOpeningCheck } from '../domain/sketch';
  import {
    WARN_DEVIATION_CM,
    appendWall,
    buildModel3D,
    buildPlanWithStock,
    closeChain,
    emptySketch,
    openingCheck,
    packingList,
    planCorners,
    planWarnings,
    removeLastWall,
    sketchToOutline,
    solveSketch,
  } from '../engine/index';
  import { errorMessage } from './format';
  import { applySelections, defaultSelections, dropSelections } from './planUtil';
  import {
    cornerDeckItems, cornerNumbers, cornerWedges, flipCorner, isFlipped, isMitreCorner, pruneByWallCount, warningItems,
    type CornerOverrides, type WarningItem,
  } from './corners';
  import CornerPanel from './CornerPanel.svelte';
  import CornerWarnings from './CornerWarnings.svelte';
  import { stockInfo, stockMode, type StockInfo } from './stock';
  import type { Model3D } from '../domain/model3d';
  import { configHeight, levelsNote } from './levels';
  import type { ViewState } from './storage';
  import SketchViews from './SketchViews.svelte';
  import StockBanner from './StockBanner.svelte';
  import * as E from './sketchEdit';
  import type { SelItem } from './sketchEdit';
  import { scaffoldFields, type FieldRect } from './sketchGeometry';
  import AppendPanel from './AppendPanel.svelte';
  import DesignerCanvas from './DesignerCanvas.svelte';
  import MeasurementList from './MeasurementList.svelte';
  import PackingList from './PackingList.svelte';
  import SelectionPanel from './SelectionPanel.svelte';
  import StatusBanner from './StatusBanner.svelte';
  import SystemConfig from './SystemConfig.svelte';
  import WallResults from './WallResults.svelte';

  interface Props {
    sketch: Sketch;
    config: ScaffoldConfig;
    system: ScaffoldSystem | undefined;
    systems: ScaffoldSystem[];
    inventory: Inventory;
    selections: Record<string, number>;
    onsketch: (next: Sketch) => void;
    onconfig: (c: ScaffoldConfig) => void;
    onselections: (next: Record<string, number>) => void;
    onlager?: () => void;
    view: ViewState;
    onview: (v: ViewState) => void;
    /** Corner through-run overrides for the designer outline (Outline.cornerThrough). */
    cornerOverrides: CornerOverrides;
    oncorners: (next: CornerOverrides) => void;
  }
  let {
    sketch, config, system, systems, inventory, selections, onsketch, onconfig, onselections, onlager, view, onview,
    cornerOverrides, oncorners,
  }: Props = $props();

  const warnCm = WARN_DEVIATION_CM;
  let selection = $state<SelItem[]>([]);
  let highlightId = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  let panelHeight = $state(0);

  // ---- Solve ----
  type Solved = { ok: true; sol: SketchSolution | null } | { ok: false; error: string };
  const solved = $derived.by((): Solved => {
    if (sketch.walls.length === 0) return { ok: true, sol: null };
    try {
      return { ok: true, sol: solveSketch(sketch) };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });
  const sol = $derived(solved.ok ? solved.sol : null);
  const pos = $derived<E.Positions>({ ...E.positionsOf(sketch), ...(sol?.points ?? {}) });
  const residuals = $derived(sol?.residuals ?? {});
  const freeIds = $derived(sol?.freePointIds ?? []);
  const underdetermined = $derived(!!sol && sol.dof > 0);
  const closed = $derived(E.isClosed(sketch));

  const warnCount = $derived(
    sketch.measurements.filter((m) => E.measurementState(m, residuals[m.id], warnCm) === 'warn').length,
  );

  // ---- Openings ----
  const checks = $derived.by((): Record<string, WallOpeningCheck> => {
    const out: Record<string, WallOpeningCheck> = {};
    for (const w of sketch.walls) {
      const L = E.wallLength(sketch, pos, w.id);
      if (L == null) continue;
      try {
        out[w.id] = openingCheck(w, Math.round(L));
      } catch {
        /* drawn without openings */
      }
    }
    return out;
  });
  const openingPositions = $derived(
    Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, c.positions])) as Record<string, OpeningPosition[]>,
  );

  // ---- Plan ----
  type PlanResult =
    | { kind: 'none'; reason: string }
    | { kind: 'error'; error: string }
    | { kind: 'ok'; outline: Outline; plan: Plan; defaults: Record<string, number>; packing: PackingItem[]; shift: Vec };
  const planResult = $derived.by((): PlanResult => {
    if (sketch.walls.length === 0) return { kind: 'none', reason: 'Noch keine Wände gezeichnet.' };
    if (!solved.ok) return { kind: 'error', error: solved.error };
    if (!sol) return { kind: 'none', reason: 'Keine Lösung.' };
    if (!system) return { kind: 'error', error: 'Kein Gerüstsystem verfügbar.' };
    try {
      const raw = sketchToOutline(sketch, sol);
      if (!raw) return { kind: 'none', reason: 'Die Wände bilden keinen zusammenhängenden Wandzug – Gerüstplanung nicht möglich.' };
      const outline: Outline = { ...raw, cornerThrough: { ...cornerOverrides } };
      const base = buildPlanWithStock(outline, system, { ...config }, inventory);
      const plan = applySelections(base, selections);
      // Translation outline → sketch coordinates (sketchToOutline shifts rounded coordinates to min 0).
      const used = new Set(sketch.walls.flatMap((w) => [w.a, w.b]));
      let mx = Infinity, my = Infinity;
      for (const id of used) {
        const q = pos[id];
        if (!q) continue;
        mx = Math.min(mx, Math.round(q.x));
        my = Math.min(my, Math.round(q.y));
      }
      const shift = Number.isFinite(mx) ? { x: mx, y: my } : { x: 0, y: 0 };
      return { kind: 'ok', outline, plan, defaults: defaultSelections(base), packing: packingList(plan, { ...config }), shift };
    } catch (e) {
      return { kind: 'error', error: errorMessage(e) };
    }
  });
  const corners = $derived.by((): CornerInfo[] => {
    if (planResult.kind !== 'ok') return [];
    try {
      return planCorners(planResult.plan, { ...config });
    } catch {
      return [];
    }
  });
  /** Corner numbers = the designer's corner point labels (E1, …) at the building corners. */
  const numbers = $derived.by(() => {
    if (planResult.kind !== 'ok') return {};
    const shift = planResult.shift;
    return cornerNumbers(corners, (p) => {
      const x = p.x + shift.x;
      const y = p.y + shift.y;
      for (const pt of sketch.points) {
        const q = pos[pt.id];
        if (q && Math.abs(Math.round(q.x) - x) <= 1 && Math.abs(Math.round(q.y) - y) <= 1) return E.pointLabel(sketch, pt.id);
      }
      return null;
    });
  });
  const warnings = $derived.by((): WarningItem[] => {
    if (planResult.kind !== 'ok') return [];
    try {
      return warningItems(planWarnings(planResult.plan, { ...config }), numbers);
    } catch {
      return [];
    }
  });

  function flip(c: CornerInfo) {
    if (isMitreCorner(c)) return; // both runs end at skew corners: nothing to flip
    oncorners(flipCorner(cornerOverrides, c, corners.map((k) => k.key)));
    onselections(dropSelections(selections, c.walls));
  }

  function flipKey(key: string) {
    const c = corners.find((k) => k.key === key);
    if (c) flip(c);
  }

  function resetCorners() {
    const changed = corners.filter(isFlipped).flatMap((c) => c.walls);
    oncorners({});
    onselections(dropSelections(selections, changed));
  }

  const stock = $derived.by((): { info: StockInfo | null; error: string | null } => {
    if (planResult.kind !== 'ok') return { info: null, error: null };
    try {
      return { info: stockInfo(planResult.plan, { ...config }, inventory), error: null };
    } catch (e) {
      return { info: null, error: errorMessage(e) };
    }
  });
  /** 3D model, only while the iso view is shown. */
  const model3d = $derived.by((): { ok: true; model: Model3D } | { ok: false; error: string } | null => {
    if (view.kind !== 'iso') return null;
    if (planResult.kind === 'error') return { ok: false, error: planResult.error };
    if (planResult.kind !== 'ok') return { ok: false, error: planResult.reason };
    try {
      return { ok: true, model: buildModel3D(planResult.outline, planResult.plan, { ...config }) };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });
  const fieldData = $derived.by((): { fields: FieldRect[]; corners: Point[]; shift: Vec } => {
    if (planResult.kind !== 'ok') return { fields: [], corners: [], shift: { x: 0, y: 0 } };
    try {
      const f = scaffoldFields(planResult.plan, config);
      // Wedge points of skew corners count for the drawing's bounding box too.
      const wedgePts = cornerWedges(corners).flatMap((w) => w.pts);
      return { fields: f.fields, corners: [...f.corners, ...wedgePts], shift: planResult.shift };
    } catch {
      return { fields: [], corners: [], shift: { x: 0, y: 0 } };
    }
  });

  // ---- Edits ----
  /** Runs an edit; solves and writes converged positions back; drops UI state of removed items. */
  function apply(edit: () => Sketch) {
    try {
      let next = edit();
      if (next.walls.length > 0) {
        const s = solveSketch(next);
        if (s.converged) next = E.withSolvedPositions(next, s.points);
      }
      const pids = new Set(next.points.map((p) => p.id));
      const wids = new Set(next.walls.map((w) => w.id));
      selection = selection.filter((s) => (s.kind === 'point' ? pids.has(s.id) : wids.has(s.id)));
      if (highlightId && !next.measurements.some((m) => m.id === highlightId)) highlightId = null;
      if (next.walls.length < sketch.walls.length) {
        // Plan wall ids are w{index}: forget choices of walls that no longer exist (ids get reused).
        const keep: Record<string, number> = {};
        for (const [k, v] of Object.entries(selections)) {
          const i = Number(k.replace(/^w/, ''));
          if (Number.isInteger(i) && i < next.walls.length) keep[k] = v;
        }
        onselections(keep);
        oncorners(pruneByWallCount(cornerOverrides, next.walls.length));
      }
      actionError = null;
      onsketch(next);
    } catch (e) {
      actionError = errorMessage(e);
    }
  }

  let canvasEl = $state<HTMLElement | null>(null);

  function tap(item: SelItem) {
    const wasEmpty = selection.length === 0;
    selection = E.toggleSelection(selection, item);
    if (wasEmpty && selection.length > 0) {
      // The edit sheet covers the lower part of the screen: bring the drawing to the top.
      requestAnimationFrame(() => {
        const r = canvasEl?.getBoundingClientRect();
        if (r && (r.top < 0 || r.bottom > window.innerHeight * 0.54)) window.scrollBy({ top: r.top - 8, behavior: 'smooth' });
      });
    }
  }
</script>

<div class="designer" style:padding-bottom={`${panelHeight + 16}px`}>
  {#if !solved.ok}
    <div class="error" role="alert">
      <strong>Berechnung nicht möglich</strong>
      <p>{solved.error}</p>
    </div>
  {:else}
    <StatusBanner solution={sol} {warnCm} {warnCount} wallCount={sketch.walls.length} />
  {/if}

  {#if actionError}
    <div class="error" role="alert">
      <strong>Aktion nicht möglich</strong>
      <p>{actionError}</p>
      <button type="button" class="btn small" onclick={() => (actionError = null)}>OK</button>
    </div>
  {/if}

  {#if sketch.walls.length > 0}
    <section bind:this={canvasEl}>
      <SketchViews {view} {onview} model={model3d} isoHint="Bearbeiten nur in der Draufsicht: Ecken und Wände dort antippen.">
        {#snippet top()}
      <DesignerCanvas
        {sketch}
        {pos}
        {freeIds}
        {residuals}
        {warnCm}
        openings={openingPositions}
        fields={fieldData.fields}
        fieldCorners={fieldData.corners}
        fieldShift={fieldData.shift}
        {selection}
        {highlightId}
        ontap={tap}
        onbackground={() => { selection = []; highlightId = null; }}
        corners={planResult.kind === 'ok' ? { plan: planResult.plan, corners, config, numbers } : null}
        onflip={flipKey}
      />
      <p class="legend">
        <span class="sw hatch"></span> Gebäude
        <span class="sw free"></span> bewegliche Ecke
        <span class="sw diag"></span> Diagonale
        <span class="sw warn"></span> Abweichung ≥ {warnCm} cm
        {#if corners.some((c) => !isMitreCorner(c))}<span class="sw corner"></span> Ecke tauschen{/if}
        {#if corners.some((c) => c.class === 'adjustable' || c.class === 'round')}<span class="sw cdeck"></span> Eckboden{/if}
        {#if corners.some((c) => isMitreCorner(c) && c.class !== 'adjustable' && c.class !== 'round')}<span class="sw open"></span> Ecke offen{/if}
      </p>
      <p class="hint">Ecke oder Wand antippen zum Bearbeiten. Zwei Ecken antippen für ein Diagonalmass, Ecke + Wand für einen Abstand.</p>
        {/snippet}
      </SketchViews>
      <CornerPanel {corners} {numbers} onflip={flip} onreset={resetCorners} />
    </section>

    <section>
      <h2>Masse</h2>
      <MeasurementList
        {sketch}
        {residuals}
        {warnCm}
        sortByDeviation={!!sol && sol.redundancy > 0}
        {highlightId}
        onhighlight={(id) => (highlightId = id)}
        onedit={(next) => apply(() => next)}
      />
    </section>
  {/if}

  <section>
    <h2>Gerüst</h2>
    <SystemConfig {systems} {config} onchange={onconfig} />
  </section>

  {#if planResult.kind === 'ok'}
    {#if underdetermined}
      <div class="note" role="note">
        <strong>Masse noch nicht endgültig</strong>
        <p>Die Skizze ist unterbestimmt – die Gerüstplanung beruht auf geschätzten Längen.</p>
      </div>
    {/if}
    <StockBanner info={stock.info} error={stock.error} {onlager} />
    <CornerWarnings items={warnings} />
    <section>
      <h2>Wände</h2>
      {#if planResult.plan.walls.length === 0}
        <p class="hint">Keine Wand mit Gerüst.</p>
      {:else}
        <WallResults
          plan={planResult.plan}
          defaults={planResult.defaults}
          onselect={(id, i) => onselections({ ...selections, [id]: i })}
          overStock={stock.info?.over}
          onredistribute={stock.info?.limited ? () => onselections({}) : undefined}
        />
      {/if}
    </section>
    <section>
      <h2>Packliste</h2>
      <PackingList
        items={planResult.packing}
        stock={stock.info?.check}
        mode={stockMode(inventory)}
        levelsNote={levelsNote(planResult.plan)}
        cornerDecks={cornerDeckItems(corners)}
      />
    </section>
  {:else if planResult.kind === 'error'}
    <div class="error" role="alert">
      <strong>Gerüstplanung nicht möglich</strong>
      <p>{planResult.error}</p>
    </div>
  {:else if sketch.walls.length > 0}
    <div class="note"><p>{planResult.reason}</p></div>
  {/if}
</div>

<div class="sheet" bind:clientHeight={panelHeight}>
  <div class="sheet-inner">
    {#if selection.length > 0}
      <SelectionPanel
        {sketch}
        {pos}
        {residuals}
        {warnCm}
        {selection}
        {checks}
        onedit={(next) => apply(() => next)}
        onclear={() => (selection = [])}
        defaultHeight={configHeight(config)}
        levelsOverride={config.levelsOverride ?? null}
      />
    {:else}
      <AppendPanel
        wallCount={sketch.walls.length}
        {closed}
        onappend={(len, turn, mode) => apply(() => appendWall(sketch, len, turn, mode))}
        onclose={() => apply(() => closeChain(sketch))}
        onremovelast={() => apply(() => removeLastWall(sketch))}
        onreset={() => { selection = []; highlightId = null; onselections({}); oncorners({}); apply(() => emptySketch()); }}
      />
    {/if}
  </div>
</div>

<style>
  .designer { display: flex; flex-direction: column; gap: 0.75rem; margin-top: 1rem; }
  section { margin-top: 0.5rem; }
  h2 {
    margin: 0 0 0.6rem;
    font-size: 0.95rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.4rem;
    margin: 0.4rem 0 0;
    font-size: 0.82rem;
    color: var(--muted);
  }
  .sw { display: inline-block; width: 1rem; height: 0.7rem; border-radius: 2px; margin-left: 0.4rem; }
  .sw:first-child { margin-left: 0; }
  .sw.hatch { background: repeating-linear-gradient(45deg, var(--hatch) 0 2px, var(--building) 2px 5px); }
  .sw.free { background: var(--free); border-radius: 50%; width: 0.75rem; height: 0.75rem; }
  .sw.diag { height: 0; border-top: 2px dashed var(--ok); }
  .sw.warn { height: 0; border-top: 3px solid var(--danger); }
  .sw.cdeck { background: repeating-linear-gradient(45deg, var(--corner-deck) 0 3px, color-mix(in srgb, var(--corner-deck) 50%, #fff) 3px 5px); }
  .sw.open { border: 2px dashed var(--warn); background: var(--warn-soft); }
  .sw.corner { width: 0.85rem; height: 0.85rem; border: 2px solid var(--accent); border-radius: 50%; background: var(--surface); }
  .hint { margin: 0.3rem 0 0; font-size: 0.86rem; color: var(--muted); }
  .error {
    padding: 0.75rem 1rem;
    border: 2px solid var(--danger);
    border-radius: var(--radius);
    background: var(--danger-soft);
  }
  .error strong { color: var(--danger); }
  .error p { margin: 0.3rem 0; overflow-wrap: anywhere; }
  .note {
    padding: 0.6rem 0.9rem;
    border: 2px solid var(--free);
    border-radius: var(--radius);
    background: var(--warn-soft);
  }
  .note strong { color: var(--warn); }
  .note p { margin: 0.2rem 0 0; }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 10;
    background: var(--surface);
    border-top: 3px solid var(--accent);
    box-shadow: 0 -6px 18px rgb(0 0 0 / 0.18);
    padding-bottom: env(safe-area-inset-bottom);
  }
  .sheet-inner {
    max-width: 52rem;
    margin: 0 auto;
    max-height: 46vh;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0.6rem var(--gutter) 0.7rem;
  }
</style>
