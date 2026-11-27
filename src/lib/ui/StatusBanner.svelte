<script lang="ts">
  import type { SketchSolution } from '../domain/sketch';
  import { fmtNum } from './sketchEdit';

  interface Props {
    solution: SketchSolution | null;
    warnCm: number;
    /** Number of measurements with a deviation >= warn threshold. */
    warnCount: number;
    wallCount: number;
  }
  let { solution, warnCm, warnCount, wallCount }: Props = $props();

  const under = $derived(solution ? solution.dof > 0 : false);
  const over = $derived(solution ? solution.redundancy > 0 : false);
  const bigDev = $derived(solution ? solution.maxDeviation >= warnCm || warnCount > 0 : false);
</script>

{#if wallCount === 0}
  <div class="banner info" role="status">
    <strong>Noch keine Wände</strong>
    <span>Erste Wandlänge unten eingeben und mit «Wand anhängen» beginnen.</span>
  </div>
{:else if solution}
  <div class="stack" role="status" aria-live="polite">
    {#if !solution.converged}
      <div class="banner bad">
        <strong>Berechnung nicht konvergiert</strong>
        <span>Die Masse passen nicht zusammen. Bitte Masse mit grosser Abweichung prüfen.</span>
      </div>
    {/if}
    {#if under}
      <div class="banner under">
        <strong>Unterbestimmt – es {solution.dof === 1 ? 'fehlt' : 'fehlen'} noch {solution.dof} {solution.dof === 1 ? 'Mass' : 'Masse'}</strong>
        <span>{solution.freePointIds.length > 0 ? 'Markierte Ecken sind noch beweglich.' : 'Die Form ist noch beweglich.'}</span>
      </div>
    {/if}
    {#if over && bigDev}
      <div class="banner bad">
        <strong>Überbestimmt – grösste Abweichung {fmtNum(solution.maxDeviation)} cm</strong>
        <span>Ab {warnCm} cm: rot markiertes Mass nachmessen{under ? '' : ' · sonst vollständig bestimmt'}.</span>
      </div>
    {:else if !under}
      <div class="banner good">
        <strong>Vollständig bestimmt</strong>
        {#if over}
          <span>Überbestimmt – grösste Abweichung {fmtNum(solution.maxDeviation)} cm ({solution.redundancy} {solution.redundancy === 1 ? 'Kontrollmass' : 'Kontrollmasse'})</span>
        {/if}
      </div>
    {:else if over}
      <div class="banner good">
        <span>Zugleich überbestimmt – grösste Abweichung {fmtNum(solution.maxDeviation)} cm</span>
      </div>
    {/if}
  </div>
{/if}

<style>
  .stack { display: flex; flex-direction: column; gap: 0.4rem; }
  .banner {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.55rem 0.75rem;
    border: 2px solid var(--border);
    border-left-width: 6px;
    border-radius: var(--radius);
    background: var(--surface);
  }
  .banner span { font-size: 0.92rem; color: var(--muted); }
  .good { border-color: var(--ok); }
  .good strong { color: var(--ok); }
  .under { border-color: var(--free); background: var(--warn-soft); }
  .under strong { color: var(--warn); }
  .bad { border-color: var(--danger); background: var(--danger-soft); }
  .bad strong { color: var(--danger); }
  .bad span { color: var(--text); }
  .info strong { color: var(--muted); }
</style>
