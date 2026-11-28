<svelte:options namespace="svg" />

<script lang="ts">
  /**
   * Tap targets at the scaffold corners (inside an <svg>): a small disc with a bar along the through run. Tapping
   * flips which run passes through. Sizes are given in screen px and scaled by `u` (drawing units per px).
   */
  import type { CornerMarker } from './corners';

  interface Props {
    markers: CornerMarker[];
    /** Drawing units per screen px. */
    u: number;
    onflip: (key: string) => void;
  }
  let { markers, u, onflip }: Props = $props();

  /** Hit radius in px: 22, shrunk (to >= 14) where markers are close together so their tap areas do not overlap. */
  const hitR = $derived(
    markers.map((m) => {
      let r = 22;
      for (const o of markers) {
        if (o === m) continue;
        const dpx = Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y) / (u || 1);
        r = Math.min(r, Math.max(14, dpx / 2));
      }
      return r;
    }),
  );

  function key(e: KeyboardEvent, k: string) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onflip(k);
    }
  }
</script>

{#each markers as m, i (m.key)}
  {@const bx = m.dir.x * 6 * u}
  {@const by = m.dir.y * 6 * u}
  <g
    class="cm"
    class:flipped={m.flipped}
    role="button"
    tabindex="0"
    aria-label={m.label}
    onclick={(e) => { e.stopPropagation(); onflip(m.key); }}
    onkeydown={(e) => key(e, m.key)}
  >
    <title>{m.label}</title>
    <circle class="hit" cx={m.pos.x} cy={m.pos.y} r={hitR[i] * u} />
    <circle class="disc" cx={m.pos.x} cy={m.pos.y} r={9.5 * u} stroke-width={2.2 * u} />
    <line class="bar" x1={m.pos.x - bx} y1={m.pos.y - by} x2={m.pos.x + bx} y2={m.pos.y + by} stroke-width={3 * u} />
  </g>
{/each}

<style>
  .cm { cursor: pointer; outline: none; }
  .hit { fill: transparent; stroke: none; pointer-events: all; }
  .disc { fill: var(--surface); stroke: var(--accent); pointer-events: none; }
  .bar { stroke: var(--accent); stroke-linecap: round; pointer-events: none; }
  .flipped .disc { fill: var(--accent); stroke: var(--surface); }
  .flipped .bar { stroke: var(--surface); }
  .cm:focus-visible .disc { stroke: var(--text); stroke-width: 3px; }
</style>
