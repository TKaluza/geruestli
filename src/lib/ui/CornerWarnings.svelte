<script lang="ts">
  /**
   * Compact list of corner warnings and notes (planWarnings) near the results. Warnings ("!") first and always open;
   * a list with notes only is collapsed to one line.
   */
  import type { WarningItem } from './corners';

  interface Props {
    items: WarningItem[];
  }
  let { items }: Props = $props();

  const warns = $derived(items.filter((x) => x.severity === 'warn').length);
  const notes = $derived(items.length - warns);
</script>

{#if items.length > 0}
  <details class="cw" class:warn={warns > 0} open={warns > 0}>
    <summary>
      {#if warns > 0}
        <span class="ico" aria-hidden="true">!</span>
        <strong>Ecken prüfen: {warns} {warns === 1 ? 'Warnung' : 'Warnungen'}</strong>
        {#if notes > 0}<span class="more">+ {notes} {notes === 1 ? 'Hinweis' : 'Hinweise'}</span>{/if}
      {:else}
        <span class="ico info" aria-hidden="true">i</span>
        <strong>Ecken: {notes} {notes === 1 ? 'Hinweis' : 'Hinweise'}</strong>
      {/if}
    </summary>
    <ul>
      {#each items as w (w.key)}
        <li class={w.severity}>
          <span class="who">{#if w.severity === 'warn'}<span class="ico small" aria-label="Warnung">!</span>{/if}Ecke {w.corner}</span>
          <span class="txt">{w.text}</span>
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  .cw {
    border: 2px solid var(--border);
    border-left-width: 6px;
    border-radius: var(--radius);
    background: var(--surface);
  }
  .cw.warn { border-color: var(--warn); background: var(--warn-soft); }
  summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.1rem 0.5rem;
    min-height: 2.75rem;
    padding: 0.4rem 0.75rem;
    cursor: pointer;
  }
  .warn summary strong { color: var(--warn); }
  .more { color: var(--muted); font-size: 0.86rem; }
  .ico {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 1.35rem;
    height: 1.35rem;
    border-radius: 50%;
    background: var(--warn);
    color: var(--surface);
    font-weight: 900;
    font-size: 0.9rem;
  }
  .ico.info { background: var(--muted); font-style: italic; font-family: Georgia, serif; }
  .ico.small { width: 1.05rem; height: 1.05rem; margin-right: 0.3rem; font-size: 0.75rem; vertical-align: 0.05rem; }
  ul { margin: 0; padding: 0 0.75rem 0.5rem; list-style: none; }
  li {
    display: flex;
    flex-direction: column;
    padding: 0.35rem 0;
    border-top: 1px solid var(--border);
    font-size: 0.9rem;
  }
  .who { font-weight: 700; }
  li.warn .who { color: var(--warn); }
  li.info .txt { color: var(--muted); }
</style>
