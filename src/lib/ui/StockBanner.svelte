<script lang="ts">
  import type { StockInfo } from './stock';
  import { shortageItems, shortageTitle } from './stock';

  interface Props {
    info: StockInfo | null;
    /** Engine error while checking the stock. */
    error?: string | null;
    onlager?: () => void;
  }
  let { info, error = null, onlager }: Props = $props();
</script>

{#if error}
  <div class="banner bad" role="alert">
    <strong>Lagerprüfung nicht möglich</strong>
    <span>{error}</span>
  </div>
{:else if info && !info.check.ok}
  <div class="banner bad" role="alert">
    <strong>{shortageTitle(info.check)}</strong>
    <span>Fehlend: {shortageItems(info.check).join(', ')}</span>
    {#if onlager}<button type="button" class="btn small" onclick={onlager}>Lager bearbeiten</button>{/if}
  </div>
{:else if info?.limited}
  <div class="banner good" role="status">
    <strong>Lager reicht</strong>
    <span>Alle benötigten {info.check.lines.some((l) => l.part.kind !== 'field') ? 'Teile' : 'Felder'} sind am Lager.</span>
  </div>
{/if}

<style>
  .banner {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.2rem;
    margin-top: 1rem;
    padding: 0.6rem 0.8rem;
    border: 2px solid var(--border);
    border-left-width: 6px;
    border-radius: var(--radius);
    background: var(--surface);
  }
  .banner span { font-size: 0.95rem; overflow-wrap: anywhere; }
  .banner .btn { margin-top: 0.35rem; }
  .bad { border-color: var(--danger); background: var(--danger-soft); }
  .bad strong { color: var(--danger); font-size: 1.05rem; }
  .good { border-color: var(--ok); }
  .good strong { color: var(--ok); }
  .good span { color: var(--muted); }
</style>
