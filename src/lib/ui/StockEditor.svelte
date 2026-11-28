<script lang="ts">
  import type { Inventory } from '../domain/inventory';
  import { removeSystem, setStockMode } from '../engine/index';
  import { errorMessage } from './format';
  import { addNamedSystem, stockMode } from './stock';
  import StockSystemCard from './StockSystemCard.svelte';

  interface Props {
    inventory: Inventory;
    activeSystemId: string;
    /** Name of the drawing mode the results refer to, e.g. "Vorlage". */
    modeName: string;
    onchange: (next: Inventory) => void;
    onactivate: (systemId: string) => void;
  }
  let { inventory, activeSystemId, modeName, onchange, onactivate }: Props = $props();

  let error = $state<string | null>(null);
  const mode = $derived(stockMode(inventory));

  function setMode(m: 'fields' | 'components') {
    if (m === mode) return;
    edit((inv) => setStockMode(inv, m));
  }

  function edit(fn: (inv: Inventory) => Inventory) {
    try {
      onchange(fn(inventory));
      error = null;
    } catch (e) {
      error = errorMessage(e);
    }
  }

  function add() {
    try {
      const r = addNamedSystem(inventory);
      onchange(r.inventory);
      error = null;
    } catch (e) {
      error = errorMessage(e);
    }
  }

  function remove(id: string) {
    const s = inventory.systems.find((x) => x.id === id);
    if (!s || inventory.systems.length <= 1) return;
    if (!confirm(`System «${s.name}» mit seinem Lagerbestand löschen?`)) return;
    try {
      const next = removeSystem(inventory, id);
      onchange(next);
      if (id === activeSystemId && next.systems[0]) onactivate(next.systems[0].id);
      error = null;
    } catch (e) {
      error = errorMessage(e);
    }
  }
</script>

<div class="lager">
  <div class="segmented stock-mode" role="radiogroup" aria-label="Was wird gezählt">
    <button type="button" role="radio" aria-checked={mode === 'fields'} onclick={() => setMode('fields')}>Felder zählen</button>
    <button type="button" role="radio" aria-checked={mode === 'components'} onclick={() => setMode('components')}>Einzelteile zählen</button>
  </div>
  <p class="explain">
    {mode === 'fields'
      ? 'Schnell: ganze Felder (Länge × Belagbreite) pro Lage zählen.'
      : 'Genau: Rahmen, Beläge, Geländer usw. über alle Lagen zählen.'}
  </p>

  <p class="note">
    {#if mode === 'fields'}
      Der Bestand zählt <strong>ganze Felder</strong> (Feldlänge × Belagbreite) für eine Lage.
    {:else}
      Der Bestand zählt <strong>Einzelteile</strong>; die Berechnung rechnet alle Lagen ein. Leere Teile = unbegrenzt (∞).
    {/if}
    Die Berechnung in «{modeName}» berücksichtigt den Bestand des aktiven Systems.
  </p>

  {#if error}
    <div class="error" role="alert">
      <strong>Lager-Änderung nicht möglich</strong>
      <p>{error}</p>
      <button type="button" class="btn small" onclick={() => (error = null)}>OK</button>
    </div>
  {/if}

  {#each inventory.systems as s (s.id)}
    <StockSystemCard
      system={s}
      {inventory}
      {mode}
      active={s.id === activeSystemId}
      canDelete={inventory.systems.length > 1}
      onedit={edit}
      onactivate={() => onactivate(s.id)}
      ondelete={() => remove(s.id)}
    />
  {/each}

  <button type="button" class="btn add" onclick={add}>+ System hinzufügen</button>
</div>

<style>
  .lager { display: flex; flex-direction: column; gap: 0.75rem; margin-top: 1rem; }
  .stock-mode > button { min-height: 3rem; }
  .explain { margin: -0.35rem 0 0; font-size: 0.88rem; color: var(--muted); }
  .note {
    margin: 0;
    padding: 0.6rem 0.9rem;
    border: 1px solid var(--border);
    border-left: 6px solid var(--accent);
    border-radius: var(--radius);
    background: var(--surface);
    font-size: 0.92rem;
    color: var(--muted);
  }
  .note strong { color: var(--text); }
  .add { min-height: 3rem; border-style: dashed; }
  .error {
    padding: 0.75rem 1rem;
    border: 2px solid var(--danger);
    border-radius: var(--radius);
    background: var(--danger-soft);
  }
  .error strong { color: var(--danger); }
  .error p { margin: 0.3rem 0; overflow-wrap: anywhere; }
</style>
