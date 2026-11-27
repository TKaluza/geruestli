<script lang="ts">
  import type { Sketch } from '../domain/sketch';
  import CmInput from './CmInput.svelte';
  import * as E from './sketchEdit';

  interface Props {
    sketch: Sketch;
    residuals: Record<string, number>;
    warnCm: number;
    /** Sort by deviation (overdetermined). */
    sortByDeviation: boolean;
    highlightId: string | null;
    onhighlight: (id: string | null) => void;
    onedit: (next: Sketch) => void;
  }
  let p: Props = $props();

  const rows = $derived.by(() => {
    const list = p.sketch.measurements.map((m, i) => ({
      m,
      i,
      info: E.describeMeasurement(p.sketch, m),
      res: p.residuals[m.id],
      state: E.measurementState(m, p.residuals[m.id], p.warnCm),
      score: E.deviationScore(m, p.residuals[m.id]),
    }));
    if (p.sortByDeviation) list.sort((a, b) => b.score - a.score || a.i - b.i);
    return list;
  });

  function valueOf(v: number, unit: 'cm' | '°') {
    return unit === '°' ? Math.abs(v) : v;
  }
  function commit(id: string, v: number | null, unit: 'cm' | '°', old: number) {
    if (v == null) return;
    const val = unit === '°' ? (old < 0 ? -v : v) : v;
    p.onedit(E.updateMeasurement(p.sketch, id, { value: val }));
  }
</script>

{#if rows.length === 0}
  <p class="empty">Noch keine Masse.</p>
{:else}
  <ul class="list">
    {#each rows as r (r.m.id)}
      {@const hl = p.highlightId === r.m.id}
      <li class={`row ${r.state}`} class:hl>
        <button type="button" class="top" aria-pressed={hl} onclick={() => p.onhighlight(hl ? null : r.m.id)}>
          <span class="what">
            <span class="kind">{r.info.kind}</span>
            <span class="conn">{r.info.connects}</span>
          </span>
          <span class="badges">
            {#if r.m.assumed}<span class="badge muted">angenommen</span>{/if}
            {#if r.m.fixed}<span class="badge fixed">fest</span>{/if}
          </span>
          <span class="res" title="Abweichung (berechnet − gemessen)">{E.residualText(r.res, r.info.unit)}</span>
        </button>
        <div class="actions">
          <CmInput label={`Wert ${r.info.kind} ${r.info.connects}`} value={valueOf(r.m.value, r.info.unit)}
            unit={r.info.unit === '°' ? `° ${r.m.value < 0 ? 'links' : r.m.value > 0 ? 'rechts' : ''}` : 'cm'}
            decimals={r.info.unit === '°'} min={0} max={r.info.unit === '°' ? 180 : Infinity}
            onchange={(v) => commit(r.m.id, v, r.info.unit, r.m.value)} />
          <button type="button" class="btn small" class:accent={r.m.fixed} aria-pressed={!!r.m.fixed}
            onclick={() => p.onedit(E.updateMeasurement(p.sketch, r.m.id, { fixed: !r.m.fixed }))}>{r.m.fixed ? '✓ fest' : 'fest'}</button>
          <button type="button" class="btn small danger" aria-label={`${r.info.kind} ${r.info.connects} löschen`}
            onclick={() => { if (hl) p.onhighlight(null); p.onedit(E.removeMeasurement(p.sketch, r.m.id)); }}>Löschen</button>
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .empty { margin: 0; color: var(--muted); }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.4rem; }
  .row {
    border: 1px solid var(--border);
    border-left: 5px solid var(--ok);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 0.35rem 0.5rem 0.5rem;
  }
  .row.assumed { border-left-color: var(--muted); }
  .row.warn { border-left-color: var(--danger); background: var(--danger-soft); }
  .row.hl { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
  .top {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    min-height: 2.75rem;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .what { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.2; }
  .kind { font-size: 0.8rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .conn { font-weight: 700; overflow-wrap: anywhere; }
  .badges { display: flex; flex-wrap: wrap; gap: 0.25rem; justify-content: flex-end; }
  .badge { font-size: 0.75rem; padding: 0.1rem 0.4rem; border-radius: 999px; border: 1px solid var(--border); white-space: nowrap; }
  .badge.muted { color: var(--muted); }
  .badge.fixed { border-color: var(--accent); color: var(--accent); font-weight: 700; }
  .res { font-weight: 700; font-variant-numeric: tabular-nums; min-width: 4.2rem; text-align: right; white-space: nowrap; }
  .warn .res { color: var(--danger); }
  .actions { display: flex; gap: 0.35rem; margin-top: 0.25rem; }
  .actions > :global(.wrap) { flex: 1; }
</style>
