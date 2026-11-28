<script lang="ts">
  import type { CornerInfo, Plan, Point, ScaffoldConfig, Vec } from '../domain/types';
  import { CORNER_DECK_COLOR } from './colors';
  import { cornerMarkers, cornerWedges, type CornerNumbers } from './corners';
  import CornerMarkers from './CornerMarkers.svelte';
  import type { OpeningPosition, Sketch } from '../domain/sketch';
  import type { FieldRect } from './sketchGeometry';
  import { buildDesigner } from './designerGeometry';
  import type { Positions, SelItem } from './sketchEdit';

  interface Props {
    sketch: Sketch;
    pos: Positions;
    freeIds: string[];
    residuals: Record<string, number>;
    warnCm: number;
    openings: Record<string, OpeningPosition[]>;
    fields: FieldRect[];
    fieldCorners: Point[];
    fieldShift: Vec;
    selection: SelItem[];
    highlightId: string | null;
    ontap: (item: SelItem) => void;
    onbackground: () => void;
    /** Plan (outline coordinates) and its corners for the corner flip markers. */
    corners?: { plan: Plan; corners: CornerInfo[]; config: ScaffoldConfig; numbers?: CornerNumbers } | null;
    onflip?: (key: string) => void;
  }
  let p: Props = $props();

  let width = $state(358);
  let vh = $state(800);

  const m = $derived(
    buildDesigner({
      sketch: p.sketch,
      pos: p.pos,
      freeIds: p.freeIds,
      residuals: p.residuals,
      warnCm: p.warnCm,
      openings: p.openings,
      fields: p.fields,
      fieldCorners: p.fieldCorners,
      fieldShift: p.fieldShift,
      widthPx: width,
      maxHeightPx: Math.max(260, vh * 0.5),
    }),
  );
  const s = $derived(m.s);
  /** Corner markers, kept >= 50 px from the building corner so the corner dot stays tappable. */
  const markers = $derived(
    p.corners && p.onflip
      ? cornerMarkers(p.corners.plan, p.corners.corners, p.corners.config, 50 * s, { numbers: p.corners.numbers, mitreGap: 14 * s })
      : [],
  );
  /** Wedges of the skew corners (outline coordinates, drawn in the fields group). */
  const wedges = $derived(p.corners ? cornerWedges(p.corners.corners) : []);
  /**
   * Corner labels at skew corners move to the building side (mirrored at the corner point), so they do not hide the
   * wedge, which lies outside where the label normally sits.
   */
  const labelPos = $derived.by(() => {
    const out: Record<string, { x: number; y: number }> = {};
    const mitreAt = (p.corners?.corners ?? [])
      .filter((c) => wedges.some((w) => w.key === c.key))
      .map((c) => ({ x: c.at.x + m.fieldShift.x, y: c.at.y + m.fieldShift.y }));
    for (const c of m.corners) {
      const hit = mitreAt.some((a) => Math.abs(a.x - c.x) <= 1.5 && Math.abs(a.y - c.y) <= 1.5);
      out[c.id] = hit ? { x: 2 * c.x - c.labelPos.x, y: 2 * c.y - c.labelPos.y } : c.labelPos;
    }
    return out;
  });
  const isSel = (kind: SelItem['kind'], id: string) => p.selection.some((x) => x.kind === kind && x.id === id);
</script>

<svelte:window bind:innerHeight={vh} />

<div class="canvas" bind:clientWidth={width}>
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <svg
    viewBox={m.viewBox}
    style:height={`${m.heightPx}px`}
    role="img"
    aria-label="Wand-Designer Grundriss"
    onclick={(e) => { if (e.target === e.currentTarget) p.onbackground(); }}
  >
    <defs>
      <pattern id="dz-hatch" patternUnits="userSpaceOnUse" width={6 * s} height={6 * s} patternTransform="rotate(45)">
        <rect width={6 * s} height={6 * s} class="hatch-bg" />
        <line x1="0" y1="0" x2="0" y2={6 * s} class="hatch-line" stroke-width={1.6 * s} />
      </pattern>
      <pattern id="dz-cdeck" patternUnits="userSpaceOnUse" width={5 * s} height={5 * s} patternTransform="rotate(45)">
        <rect width={5 * s} height={5 * s} fill={CORNER_DECK_COLOR} />
        <line x1="0" y1="0" x2="0" y2={5 * s} stroke="#fff" stroke-opacity="0.55" stroke-width={1.8 * s} />
      </pattern>
    </defs>

    <!-- Scaffold fields -->
    <g transform={`translate(${m.fieldShift.x} ${m.fieldShift.y})`} class="fields">
      {#each m.fields as f (f.key)}
        <polygon points={f.points} fill={f.color} stroke-width={1 * s} />
        {#if f.length * 1 > 34 * s}
          <text
            class="field-text"
            x={f.center.x}
            y={f.center.y}
            font-size={10 * s}
            transform={`rotate(${f.angle} ${f.center.x} ${f.center.y})`}
          >{f.length}</text>
        {/if}
      {/each}
      {#each wedges as w (w.key)}
        {#if w.covered}
          <polygon class="wedge covered" points={w.points} stroke-width={1 * s} />
        {:else}
          <polygon class="wedge open" points={w.points} stroke-width={2 * s} stroke-dasharray={`${4 * s} ${3 * s}`} />
        {/if}
      {/each}
    </g>

    <!-- Walls -->
    {#each m.walls as w (w.id)}
      {@const sel = isSel('wall', w.id)}
      {@const hl = p.highlightId !== null && p.highlightId === w.lengthId}
      <g class="wall" class:sel class:hl class:neutral={w.neutral}>
        <polygon class="strip" points={w.strip} stroke-width={1 * s} />
        <line class="face" x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} stroke-width={(sel || hl ? 4 : 2.5) * s} />
        {#each w.openings as o (o.id)}
          <polygon class={`op ${o.kind}`} points={o.rect} stroke-width={1 * s} />
          {#if o.kind === 'window'}
            <line class="glass" x1={o.x1} y1={o.y1} x2={o.x2} y2={o.y2} stroke-width={1.5 * s} />
          {:else if o.swing}
            <path class="swing" d={o.swing} stroke-width={1 * s} />
          {/if}
        {/each}
        <line
          class="hit"
          role="button"
          tabindex="-1"
          aria-label={`Wand ${w.label}`}
          x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2}
          stroke-width={36 * s}
          onclick={() => p.ontap({ kind: 'wall', id: w.id })}
        />
      </g>
    {/each}

    <!-- Measurements -->
    {#each m.dims as d (d.id)}
      {@const hl = p.highlightId === d.id}
      <g class={`dim ${d.state} ${d.kind}`} class:hl>
        {#if d.path}
          <path d={d.path} stroke-width={(hl ? 3 : 1.4) * s} stroke-dasharray={d.kind === 'diagonal' ? `${6 * s} ${4 * s}` : undefined} />
        {/if}
        {#if d.text}
          <text x={d.textPos.x} y={d.textPos.y} font-size={12 * s} stroke-width={3.5 * s}
            transform={d.textAngle ? `rotate(${d.textAngle} ${d.textPos.x} ${d.textPos.y})` : undefined}>{d.text}</text>
        {/if}
      </g>
    {/each}

    <!-- Wall labels -->
    {#each m.walls as w (w.id)}
      <text
        class={`wall-label ${w.state}`}
        class:sel={isSel('wall', w.id)}
        x={w.labelPos.x}
        y={w.labelPos.y}
        font-size={13 * s}
        stroke-width={3.5 * s}
        transform={`rotate(${w.labelAngle} ${w.labelPos.x} ${w.labelPos.y})`}
      >{w.label}</text>
    {/each}

    <!-- Corners -->
    {#each m.corners as c (c.id)}
      {@const sel = isSel('point', c.id)}
      <g class="corner" class:sel class:free={c.free}>
        {#if c.free}
          <circle class="free-ring" cx={c.x} cy={c.y} r={14 * s} stroke-width={3 * s} />
        {/if}
        <circle class="dot" cx={c.x} cy={c.y} r={(sel ? 9 : 7) * s} stroke-width={2 * s} />
        <text class="corner-label" x={labelPos[c.id]?.x ?? c.labelPos.x} y={labelPos[c.id]?.y ?? c.labelPos.y} font-size={12.5 * s} stroke-width={3.5 * s}>{c.label}</text>
        <circle
          class="hit"
          role="button"
          tabindex="-1"
          aria-label={`Ecke ${c.label}`}
          cx={c.x}
          cy={c.y}
          r={24 * s}
          onclick={() => p.ontap({ kind: 'point', id: c.id })}
        />
      </g>
    {/each}

    {#if p.onflip && markers.length > 0}
      <g transform={`translate(${m.fieldShift.x} ${m.fieldShift.y})`}>
        <CornerMarkers {markers} u={s} onflip={p.onflip} />
      </g>
    {/if}
  </svg>
</div>

<style>
  .canvas { width: 100%; }
  svg {
    display: block;
    width: 100%;
    background: var(--sketch-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
  }
  .hatch-bg { fill: var(--building); }
  .hatch-line { stroke: var(--hatch); }
  .fields, .dim, .strip, .face, .op, .glass, .swing, .free-ring, .dot { pointer-events: none; }
  .fields polygon { stroke: var(--sketch-bg); fill-opacity: 0.85; }
  .fields .wedge.covered { fill: url(#dz-cdeck); fill-opacity: 1; }
  .fields .wedge.open { fill: var(--warn-soft); fill-opacity: 0.7; stroke: var(--warn); stroke-linejoin: round; }
  .field-text {
    fill: #fff;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
    pointer-events: none;
  }
  .strip { fill: url(#dz-hatch); stroke: var(--text); stroke-opacity: 0.5; }
  .neutral .strip { fill: var(--building); stroke: var(--muted); stroke-dasharray: 2 2; }
  .face { stroke: var(--text); stroke-linecap: round; }
  .neutral .face { stroke: var(--muted); }
  .wall.sel .face, .wall.hl .face { stroke: var(--accent); }
  .wall.sel .strip { stroke: var(--accent); stroke-opacity: 1; }
  .op { stroke: var(--text); }
  .op.window { fill: var(--sketch-bg); }
  .op.door { fill: var(--door); }
  .glass { stroke: var(--window); }
  .swing { fill: none; stroke: var(--door); }
  .hit { stroke: transparent; fill: transparent; cursor: pointer; pointer-events: all; }
  line.hit { stroke-linecap: round; }
  .hit:focus { outline: none; }

  .dim path { fill: none; stroke: var(--ok); }
  .dim text, .wall-label, .corner-label {
    text-anchor: middle;
    dominant-baseline: central;
    paint-order: stroke;
    stroke: var(--sketch-bg);
    stroke-linejoin: round;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .dim text { fill: var(--ok); font-weight: 700; }
  .dim.assumed path { stroke: var(--muted); }
  .dim.assumed text { fill: var(--muted); font-weight: 500; }
  .dim.warn path { stroke: var(--danger); }
  .dim.warn text { fill: var(--danger); }
  .dim.hl path { stroke: var(--accent); }
  .dim.hl text { fill: var(--accent); }

  .wall-label { font-weight: 800; fill: var(--text); }
  .wall-label.none { fill: var(--muted); font-style: italic; }
  .wall-label.warn { fill: var(--danger); }
  .wall-label.sel { fill: var(--accent); }

  .dot { fill: var(--surface); stroke: var(--text); }
  .corner.sel .dot { fill: var(--accent); stroke: var(--accent); }
  .corner.free .dot { fill: var(--free); stroke: var(--free); }
  .corner.free.sel .dot { stroke: var(--accent); }
  .free-ring { fill: none; stroke: var(--free); opacity: 0.6; }
  .corner-label { font-weight: 700; fill: var(--accent); }
  .corner.free .corner-label { fill: var(--warn); }
</style>
