<script lang="ts">
  import type { Cm, CornerInfo, Outline, Plan, ScaffoldConfig } from '../domain/types';
  import { fieldColor } from './colors';
  import { cornerMarkers } from './corners';
  import CornerMarkers from './CornerMarkers.svelte';
  import { buildSketch } from './sketchGeometry';

  interface Props {
    outline: Outline;
    plan: Plan;
    config: ScaffoldConfig;
    /** Corners with two runs (planCorners); markers are shown when `onflip` is given. */
    corners?: CornerInfo[];
    onflip?: (key: string) => void;
  }
  let { outline, plan, config, corners = [], onflip }: Props = $props();

  const model = $derived(buildSketch(outline, plan, config));
  const fs = $derived(model.fontSize);

  let widthPx = $state(358);
  let vh = $state(800);
  /** Drawing units per screen px (svg width 100 %, height capped at 75vh, aspect ratio kept). */
  const u = $derived.by(() => {
    const [, , w, h] = model.viewBox.split(' ').map(Number);
    if (!(w > 0) || !(h > 0)) return 1;
    const wp = Math.max(widthPx, 100);
    const hp = Math.min((wp * h) / w, 0.75 * vh);
    return Math.max(w / wp, h / hp);
  });
  const markers = $derived(onflip ? cornerMarkers(plan, corners, config) : []);

  /** Field lengths used in the sketch, longest first, for the legend. */
  const legend = $derived.by(() => {
    const counts = new Map<Cm, number>();
    for (const f of model.fields) counts.set(f.length, (counts.get(f.length) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[0] - a[0]);
  });

  /** Show the length inside a field only if the text fits. */
  function fits(length: Cm): boolean {
    const small = fs * 0.62;
    return length > small * 2.2 && config.deckWidth > small * 1.1;
  }
</script>

<svelte:window bind:innerHeight={vh} />

<figure class="sketch" bind:clientWidth={widthPx}>
  <svg viewBox={model.viewBox} role="img" aria-label="Skizze Grundriss mit Gerüstfeldern">
    {#if model.closed}
      <polygon class="building" points={model.outlinePoints} stroke-width={fs * 0.12} />
    {:else}
      <polyline class="wall-line" points={model.outlinePoints} stroke-width={fs * 0.2} />
    {/if}

    {#each model.fields as f (f.key)}
      <polygon class="field" points={f.points} fill={f.color} stroke-width={fs * 0.06} />
      {#if fits(f.length)}
        <text
          class="field-text"
          x={f.center.x}
          y={f.center.y}
          font-size={fs * 0.62}
          transform={`rotate(${f.angle} ${f.center.x} ${f.center.y})`}
        >{f.length}</text>
      {/if}
    {/each}

    {#each model.dimLines as l (l.key)}
      <line class="dim-line" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke-width={fs * 0.05} />
    {/each}

    {#each model.dimLabels as d (d.key)}
      <text
        class="dim"
        x={d.pos.x}
        y={d.pos.y}
        font-size={fs * 0.85}
        stroke-width={fs * 0.18}
        transform={`rotate(${d.angle} ${d.pos.x} ${d.pos.y})`}
      >{d.text}</text>
    {/each}

    {#each model.wallLabels as w (w.key)}
      <text class="wall-label" x={w.pos.x} y={w.pos.y} font-size={fs} stroke-width={fs * 0.2}>{w.text}</text>
    {/each}

    {#if onflip && markers.length > 0}
      <CornerMarkers {markers} {u} {onflip} />
    {/if}
  </svg>

  {#if legend.length > 0}
    <figcaption>
      <ul class="legend">
        {#each legend as [len, n] (len)}
          <li>
            <span class="swatch" style:background={fieldColor(len)}></span>
            <span>{len} cm</span>
            <span class="count">×{n}</span>
          </li>
        {/each}
      </ul>
      <p class="note">Masse in cm · Belagbreite {config.deckWidth} cm · Wandabstand {config.wallGap} cm</p>
    </figcaption>
  {/if}
</figure>

<style>
  .sketch { margin: 0; }
  svg {
    display: block;
    width: 100%;
    height: auto;
    max-height: 75vh;
    background: var(--sketch-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .building {
    fill: var(--building);
    stroke: var(--text);
    stroke-linejoin: round;
  }
  .wall-line {
    fill: none;
    stroke: var(--text);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .field {
    stroke: var(--sketch-bg);
    fill-opacity: 0.9;
  }
  .field-text {
    fill: #fff;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
    pointer-events: none;
  }
  .dim-line { stroke: var(--muted); }
  .dim, .wall-label {
    fill: var(--text);
    text-anchor: middle;
    dominant-baseline: central;
    paint-order: stroke;
    stroke: var(--sketch-bg);
    stroke-linejoin: round;
    font-variant-numeric: tabular-nums;
  }
  .dim { font-weight: 600; }
  .wall-label { font-weight: 800; fill: var(--accent); }
  figcaption { margin-top: 0.5rem; }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .legend li { display: flex; align-items: center; gap: 0.4rem; font-weight: 600; }
  .swatch {
    width: 1.1rem;
    height: 1.1rem;
    border-radius: 3px;
    flex: none;
  }
  .count { color: var(--muted); font-weight: 400; }
  .note { margin: 0.4rem 0 0; font-size: 0.85rem; color: var(--muted); }
</style>
