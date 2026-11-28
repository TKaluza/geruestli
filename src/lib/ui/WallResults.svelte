<script lang="ts">
  import type { Plan } from '../domain/types';
  import { compactFields, fieldCountText, overhangText, wallLabel } from './format';
  import { levelsText, wallLevelsOf } from './levels';

  interface Props {
    plan: Plan;
    onselect: (wallId: string, index: number) => void;
    /** Per wall id and alternative: would exceed the stock given the other walls' selections. */
    overStock?: Record<string, boolean[]>;
    /** Resets the selections to the stock-aware defaults; button shown when given. */
    onredistribute?: () => void;
  }
  let { plan, onselect, overStock = {}, onredistribute }: Props = $props();
</script>

{#if onredistribute}
  <div class="redistribute">
    <button type="button" class="btn accent" onclick={onredistribute}>↻ Neu verteilen</button>
    <span>Wahl zurücksetzen auf die Verteilung nach Lagerbestand.</span>
  </div>
{/if}

<div class="walls">
  {#each plan.walls as wp (wp.wall.id)}
    <article class="card">
      <div class="title">
        <h3>{wallLabel(wp.wall.index)} – {wp.wall.length} cm</h3>
        <span class="lv">{levelsText(wallLevelsOf(wp))}</span>
      </div>
      <p class="req">
        Gerüstlänge {wp.requirement.minLength}{wp.requirement.maxLength !== wp.requirement.minLength
          ? `–${wp.requirement.maxLength}`
          : ''} cm{wp.height !== undefined ? ` · Höhe ${wp.height} cm` : ''}
      </p>
      {#if wp.solutions.length === 0}
        <p class="none">Keine passende Feldkombination gefunden.</p>
      {:else}
        <div class="options" role="radiogroup" aria-label={`Lösungen ${wallLabel(wp.wall.index)}`}>
          {#each wp.solutions as s, i (i)}
            {@const over = overStock[wp.wall.id]?.[i] === true}
            <button
              class:over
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
                {#if over}<span class="badge">über Lagerbestand</span>{/if}
              </span>
            </button>
          {/each}
        </div>
      {/if}
    </article>
  {/each}
</div>

<style>
  .redistribute { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.75rem; }
  .redistribute .btn { flex: none; min-height: 3rem; }
  .redistribute span { font-size: 0.86rem; color: var(--muted); }
  .walls { display: flex; flex-direction: column; gap: 0.75rem; }
  .card {
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  h3 { margin: 0; font-size: 1.15rem; }
  .title { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
  .lv {
    flex: none;
    padding: 0.1rem 0.55rem;
    border: 2px solid var(--accent);
    border-radius: 999px;
    color: var(--accent);
    font-size: 0.85rem;
    font-weight: 800;
    white-space: nowrap;
  }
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
  button.over { border-style: dashed; }
  button.over.active { border-color: var(--danger); border-style: solid; background: var(--danger-soft); }
  .badge {
    align-self: flex-start;
    margin-top: 0.2rem;
    padding: 0.05rem 0.45rem;
    border: 1px solid var(--danger);
    border-radius: 999px;
    color: var(--danger);
    font-size: 0.8rem;
    font-weight: 700;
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
