<script lang="ts">
  import type { Plan } from '../domain/types';
  import { compactFields, fieldCountText, overhangText, wallLabel } from './format';

  interface Props {
    plan: Plan;
    onselect: (wallId: string, index: number) => void;
  }
  let { plan, onselect }: Props = $props();
</script>

<div class="walls">
  {#each plan.walls as wp (wp.wall.id)}
    <article class="card">
      <h3>{wallLabel(wp.wall.index)} – {wp.wall.length} cm</h3>
      <p class="req">
        Gerüstlänge {wp.requirement.minLength}{wp.requirement.maxLength !== wp.requirement.minLength
          ? `–${wp.requirement.maxLength}`
          : ''} cm
      </p>
      {#if wp.solutions.length === 0}
        <p class="none">Keine passende Feldkombination gefunden.</p>
      {:else}
        <div class="options" role="radiogroup" aria-label={`Lösungen ${wallLabel(wp.wall.index)}`}>
          {#each wp.solutions as s, i (i)}
            <button
              type="button"
              role="radio"
              aria-checked={wp.selected === i}
              class:active={wp.selected === i}
              onclick={() => onselect(wp.wall.id, i)}
            >
              <span class="mark" aria-hidden="true"></span>
              <span class="text">
                <span class="main">
                  <span class="seg"><strong>{fieldCountText(s.fieldCount)}</strong> · {s.totalLength} cm ·</span>
                  <span class="seg" class:zero={s.overhang === 0}>{overhangText(s.overhang)}</span>
                </span>
                <span class="list">{compactFields(s.fields)}</span>
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </article>
  {/each}
</div>

<style>
  .walls { display: flex; flex-direction: column; gap: 0.75rem; }
  .card {
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  h3 { margin: 0; font-size: 1.15rem; }
  .req { margin: 0.1rem 0 0.6rem; color: var(--muted); font-size: 0.9rem; }
  .none { margin: 0; color: var(--danger); font-weight: 600; }
  .options { display: flex; flex-direction: column; gap: 0.4rem; }
  button {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-height: 3.25rem;
    padding: 0.5rem 0.75rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  button.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .mark {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    border: 2px solid var(--muted);
    border-radius: 50%;
  }
  button.active .mark {
    border-color: var(--accent);
    background: radial-gradient(circle, var(--accent) 45%, transparent 50%);
  }
  .text { display: flex; flex-direction: column; min-width: 0; }
  .main { line-height: 1.3; }
  .seg { white-space: nowrap; }
  .zero { color: var(--ok); font-weight: 600; }
  .list {
    color: var(--muted);
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
  }
</style>
