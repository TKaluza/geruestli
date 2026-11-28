<script lang="ts">
  /**
   * Compact list of the scaffold corners below the top view: which run passes through, a swap button per corner and
   * a reset for corners that deviate from the default (longer wall runs through). Skew (mitre) corners cannot be
   * swapped: they show their status (corner deck or open, with the building angle) instead of a button.
   */
  import type { CornerInfo } from '../domain/types';
  import { cornerKindText, cornerName, cornerSeverity, cornerStatusText, isFlipped, isMitreCorner, type CornerNumbers } from './corners';

  interface Props {
    corners: CornerInfo[];
    /** Corner numbers (E1, …) as in the drawing. */
    numbers?: CornerNumbers;
    onflip: (corner: CornerInfo) => void;
    onreset: () => void;
  }
  let { corners, numbers, onflip, onreset }: Props = $props();

  const changed = $derived(corners.filter((c) => !isMitreCorner(c) && isFlipped(c)).length);
  const switchable = $derived(corners.filter((c) => !isMitreCorner(c)).length);
  const warns = $derived(corners.filter((c) => cornerSeverity(c) === 'warn').length);
</script>

{#if corners.length > 0}
  <div class="corners">
    <details>
      <summary>
        <span class="t">Ecken ({corners.length})</span>
        {#if changed > 0}<span class="badge">{changed} geändert</span>{/if}
        {#if warns > 0}<span class="badge warn">! {warns} prüfen</span>{/if}
        {#if switchable > 0}<span class="sub">Kreis an der Ecke antippen tauscht den durchlaufenden Zug</span>{/if}
      </summary>
      <ul>
        {#each corners as c (c.key)}
          {@const mitre = isMitreCorner(c)}
          {@const flipped = !mitre && isFlipped(c)}
          {@const sev = cornerSeverity(c)}
          <li class:flipped class:warn={sev === 'warn'}>
            <span class="what">
              <span><strong>{cornerName(c, numbers)}</strong> · {cornerKindText(c)}</span>
              <span class="thr">
                {#if mitre && sev === 'warn'}<span class="ico" aria-hidden="true">!</span>{/if}{cornerStatusText(c)}{flipped ? ' (geändert)' : ''}
              </span>
            </span>
            {#if !mitre}
              <button type="button" class="btn small" onclick={() => onflip(c)} aria-label={`Ecke ${cornerName(c, numbers)} tauschen`}>⇄ Tauschen</button>
            {/if}
          </li>
        {/each}
      </ul>
    </details>
    {#if changed > 0}
      <button type="button" class="btn small reset" onclick={onreset}>↺ Ecken zurücksetzen</button>
    {/if}
  </div>
{/if}

<style>
  .corners { display: flex; flex-direction: column; gap: 0.4rem; margin-top: 0.5rem; }
  details {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.1rem 0.5rem;
    min-height: 2.75rem;
    padding: 0.4rem 0.75rem;
    cursor: pointer;
  }
  .t { font-weight: 700; }
  .sub { flex-basis: 100%; font-size: 0.82rem; color: var(--muted); }
  .badge {
    padding: 0.05rem 0.45rem;
    border: 1px solid var(--accent);
    border-radius: 999px;
    color: var(--accent);
    font-size: 0.8rem;
    font-weight: 700;
  }
  ul { margin: 0; padding: 0 0.75rem 0.5rem; list-style: none; }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.35rem 0;
    border-top: 1px solid var(--border);
  }
  .what { display: flex; flex-direction: column; min-width: 0; font-size: 0.92rem; }
  .thr { color: var(--muted); }
  li.flipped .thr { color: var(--accent); font-weight: 700; }
  li.warn .thr { color: var(--warn); font-weight: 700; }
  li { min-height: 2.75rem; }
  .badge.warn { border-color: var(--warn); color: var(--warn); }
  .ico {
    display: inline-grid;
    place-items: center;
    width: 1.1rem;
    height: 1.1rem;
    margin-right: 0.3rem;
    border-radius: 50%;
    background: var(--warn);
    color: var(--surface);
    font-size: 0.8rem;
    font-weight: 900;
    vertical-align: 0.05rem;
  }
  li .btn { flex: none; min-height: 2.75rem; }
  .reset { align-self: flex-start; min-height: 2.75rem; }
</style>
