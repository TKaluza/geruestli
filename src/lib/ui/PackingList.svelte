<script lang="ts">
  import type { PackingItem } from '../domain/types';
  import { fieldColor } from './colors';

  interface Props {
    items: PackingItem[];
  }
  let { items }: Props = $props();

  const sorted = $derived(
    [...items].sort((a, b) => b.fieldLength - a.fieldLength || b.deckWidth - a.deckWidth),
  );
  const total = $derived(items.reduce((sum, i) => sum + i.count, 0));
</script>

{#if items.length === 0}
  <p class="empty">Keine Felder geplant.</p>
{:else}
  <table>
    <thead>
      <tr>
        <th scope="col">Feldlänge</th>
        <th scope="col">Belagbreite</th>
        <th scope="col" class="num">Anzahl</th>
      </tr>
    </thead>
    <tbody>
      {#each sorted as item (item.fieldLength + '-' + item.deckWidth)}
        <tr>
          <td>
            <span class="swatch" style:background={fieldColor(item.fieldLength)}></span>
            {item.fieldLength} cm
          </td>
          <td>{item.deckWidth} cm</td>
          <td class="num">{item.count}</td>
        </tr>
      {/each}
    </tbody>
    <tfoot>
      <tr>
        <th scope="row" colspan="2">Felder total</th>
        <td class="num">{total}</td>
      </tr>
    </tfoot>
  </table>
{/if}

<style>
  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
    font-size: 1.05rem;
  }
  th, td {
    padding: 0.6rem 0.5rem;
    border-bottom: 1px solid var(--border);
    text-align: left;
  }
  thead th { font-size: 0.9rem; color: var(--muted); }
  tfoot th, tfoot td { font-weight: 800; border-bottom: 0; border-top: 2px solid var(--text); }
  .num { text-align: right; }
  td.num { font-weight: 700; }
  .swatch {
    display: inline-block;
    width: 0.9rem;
    height: 0.9rem;
    margin-right: 0.35rem;
    border-radius: 2px;
    vertical-align: -0.1rem;
  }
  .empty { color: var(--muted); }
</style>
