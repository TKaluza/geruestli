<script lang="ts">
  import type { StockCheck } from '../domain/inventory';
  import type { PackingItem } from '../domain/types';
  import { fieldColor } from './colors';
  import { hasLimitedStock } from './stock';

  interface Props {
    items: PackingItem[];
    /** Stock check for the plan; stock columns appear when anything is limited. */
    stock?: StockCheck | null;
  }
  let { items, stock = null }: Props = $props();

  const sorted = $derived(
    [...items].sort((a, b) => b.fieldLength - a.fieldLength || b.deckWidth - a.deckWidth),
  );
  const total = $derived(items.reduce((sum, i) => sum + i.count, 0));
  const withStock = $derived(!!stock && hasLimitedStock(stock));

  type Row = { key: string; length?: number; width?: number; label: string; needed: number; available: number | null; missing: number };
  const stockRows = $derived.by((): Row[] => {
    if (!stock) return [];
    const rows: Row[] = stock.lines
      .filter((l) => l.needed > 0)
      .map((l) => ({
        key: l.part.id,
        length: l.part.length,
        width: l.part.width,
        label: l.part.kind === 'field' && l.part.length !== undefined ? `${l.part.length} cm` : l.part.name,
        needed: l.needed,
        available: l.available,
        missing: l.missing,
      }));
    // Packing items the check does not know (should not happen): show without stock.
    for (const it of sorted) {
      if (!stock.lines.some((l) => l.part.kind === 'field' && l.part.length === it.fieldLength && l.part.width === it.deckWidth)) {
        rows.push({ key: `x${it.fieldLength}-${it.deckWidth}`, length: it.fieldLength, width: it.deckWidth, label: `${it.fieldLength} cm`, needed: it.count, available: null, missing: 0 });
      }
    }
    return rows;
  });
  const totalMissing = $derived(stockRows.reduce((s, r) => s + r.missing, 0));
</script>

{#if items.length === 0}
  <p class="empty">Keine Felder geplant.</p>
{:else if withStock}
  <table class="stock">
    <thead>
      <tr>
        <th scope="col">Feld</th>
        <th scope="col" class="num">benötigt</th>
        <th scope="col" class="num">vorhanden</th>
        <th scope="col" class="num">fehlt</th>
      </tr>
    </thead>
    <tbody>
      {#each stockRows as r (r.key)}
        <tr>
          <td>
            {#if r.length !== undefined}<span class="swatch" style:background={fieldColor(r.length)}></span>{/if}
            <span class="len">{r.label}</span>
            {#if r.width !== undefined}<span class="w">× {r.width}</span>{/if}
          </td>
          <td class="num">{r.needed}</td>
          <td class="num avail">{r.available === null ? '∞' : r.available}</td>
          <td class="num" class:missing={r.missing > 0}>{r.missing}</td>
        </tr>
      {/each}
    </tbody>
    <tfoot>
      <tr>
        <th scope="row">Total</th>
        <td class="num">{total}</td>
        <td></td>
        <td class="num" class:missing={totalMissing > 0}>{totalMissing}</td>
      </tr>
    </tfoot>
  </table>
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
  .stock th, .stock td { padding: 0.6rem 0.3rem; }
  .stock th:first-child, .stock td:first-child { padding-left: 0; }
  thead th { font-size: 0.9rem; color: var(--muted); }
  .stock thead th { font-size: 0.82rem; }
  tfoot th, tfoot td { font-weight: 800; border-bottom: 0; border-top: 2px solid var(--text); }
  .num { text-align: right; }
  td.num { font-weight: 700; }
  td.avail { font-weight: 500; color: var(--muted); }
  td.missing { color: var(--danger); font-weight: 800; }
  .len { white-space: nowrap; }
  .w { color: var(--muted); font-size: 0.85rem; white-space: nowrap; }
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
