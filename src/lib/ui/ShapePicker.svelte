<script lang="ts">
  import type { Cm, ShapeTemplate } from '../domain/types';
  import { iconPoints } from './sketchGeometry';

  interface Props {
    templates: ShapeTemplate[];
    selectedId: string;
    onselect: (id: string) => void;
  }
  let { templates, selectedId, onselect }: Props = $props();

  function icon(t: ShapeTemplate): { points: string; closed: boolean } | null {
    try {
      const values: Record<string, Cm> = {};
      for (const p of t.params) values[p.key] = p.default;
      const outline = t.build(values);
      return { points: iconPoints(outline), closed: outline.closed };
    } catch {
      return null;
    }
  }
</script>

<div class="shapes" role="radiogroup" aria-label="Grundform">
  {#each templates as t (t.id)}
    {@const ic = icon(t)}
    <button
      type="button"
      role="radio"
      aria-checked={t.id === selectedId}
      class:active={t.id === selectedId}
      onclick={() => onselect(t.id)}
    >
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        {#if ic}
          {#if ic.closed}
            <polygon points={ic.points} />
          {:else}
            <polyline points={ic.points} />
          {/if}
        {/if}
      </svg>
      <span>{t.name}</span>
    </button>
  {/each}
</div>

<style>
  .shapes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }
  @media (min-width: 640px) {
    .shapes { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  button {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 3.5rem;
    padding: 0.5rem 0.75rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  button.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  svg { flex: none; }
  polygon, polyline {
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  polygon { fill: var(--building); }
  span { line-height: 1.2; }
</style>
