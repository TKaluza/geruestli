<script lang="ts">
  import type { Inventory, PartType } from '../domain/inventory';
  import type { Cm, ScaffoldSystem } from '../domain/types';
  import { fieldPartId, setStock, updateSystem } from '../engine/index';
  import { fieldColor } from './colors';
  import {
    KIND_LABEL,
    LENGTH_BOUNDS,
    WIDTH_BOUNDS,
    componentGroups,
    parseDimension,
    partSize,
    setAllStock,
    stockOf,
    withDimension,
    withoutDimension,
  } from './stock';
  import StockCount from './StockCount.svelte';

  type Key = 'fieldLengths' | 'deckWidths';

  interface Props {
    system: ScaffoldSystem;
    inventory: Inventory;
    /** Stock mode: whole fields or components. */
    mode?: 'fields' | 'components';
    active: boolean;
    canDelete: boolean;
    /** Applies an inventory edit (the parent catches engine errors). */
    onedit: (edit: (inv: Inventory) => Inventory) => void;
    onactivate: () => void;
    ondelete: () => void;
  }
  let { system, inventory, mode = 'fields', active, canDelete, onedit, onactivate, ondelete }: Props = $props();

  // ---- Rename ----
  let renaming = $state(false);
  let nameText = $state('');
  function startRename() {
    nameText = system.name;
    renaming = true;
  }
  function commitRename() {
    const name = nameText.trim();
    renaming = false;
    if (name && name !== system.name) onedit((inv) => updateSystem(inv, { ...system, name }));
  }

  // ---- Lengths / widths ----
  let adding = $state<Key | null>(null);
  let addText = $state('');
  let addError = $state<string | null>(null);
  const bounds = (k: Key) => (k === 'fieldLengths' ? LENGTH_BOUNDS : WIDTH_BOUNDS);

  function startAdd(k: Key) {
    adding = k;
    addText = '';
    addError = null;
  }
  function commitAdd() {
    if (!adding) return;
    const k = adding;
    const r = parseDimension(addText, system[k], bounds(k));
    if (!r.ok) {
      addError = r.error;
      return;
    }
    adding = null;
    addError = null;
    onedit((inv) => updateSystem(inv, withDimension(system, k, r.value)));
  }
  function removeDim(k: Key, v: Cm) {
    if (system[k].length <= 1) return;
    onedit((inv) => updateSystem(inv, withoutDimension(system, k, v)));
  }

  // ---- Stock ----
  let chosenWidth = $state<Cm | null>(null);
  const width = $derived(chosenWidth !== null && system.deckWidths.includes(chosenWidth) ? chosenWidth : system.deckWidths[0]);
  const lengthsDesc = $derived([...system.fieldLengths].sort((a, b) => b - a));
  const groups = $derived(mode === 'components' ? componentGroups(inventory, system.id) : []);
  const partIds = $derived(new Set(inventory.parts.map((p) => p.id)));
  /** Long lists start collapsed except small groups and groups with limited stock. */
  const longList = $derived(groups.reduce((s, g) => s + g.parts.length, 0) > 12);
  const limitedIn = (ids: string[]) => ids.filter((id) => stockOf(inventory, id) !== null).length;

  /** Compact size for the narrow name column: "307 × 32", "307 cm", "73 cm". */
  function shortSize(p: PartType): string {
    if (p.kind === 'cornerDeck') return ''; // length is only a working id, see partSize
    if (p.length !== undefined && p.width !== undefined) return `${p.length} × ${p.width}`;
    if (p.length !== undefined) return `${p.length} cm`;
    if (p.width !== undefined) return `${p.width} cm`;
    return '';
  }

  function setAll(count: number | null) {
    onedit((inv) => setAllStock(inv, system.id, count, mode === 'components' ? 'components' : 'fields'));
  }
</script>

<article class="card" class:active>
  <div class="head">
    {#if renaming}
      <form class="rename" onsubmit={(e) => { e.preventDefault(); commitRename(); }}>
        <input
          type="text"
          aria-label="Systemname"
          bind:value={nameText}
          maxlength="60"
          onkeydown={(e) => { if (e.key === 'Escape') renaming = false; }}
        />
        <button type="submit" class="btn small primary">OK</button>
      </form>
    {:else}
      <h3>{system.name || 'Ohne Namen'}</h3>
      {#if active}<span class="badge">aktiv</span>{/if}
    {/if}
  </div>

  <div class="actions">
    {#if !active}
      <button type="button" class="btn small accent" onclick={onactivate}>Als aktiv wählen</button>
    {/if}
    {#if !renaming}
      <button type="button" class="btn small" onclick={startRename}>Umbenennen</button>
    {/if}
    <button
      type="button"
      class="btn small danger"
      disabled={!canDelete}
      title={canDelete ? undefined : 'Das letzte System kann nicht gelöscht werden'}
      onclick={ondelete}
    >Löschen</button>
  </div>

  {#each [['fieldLengths', 'Feldlängen', '+ Länge'], ['deckWidths', 'Belagbreiten', '+ Breite']] as [k, title, addLabel] (k)}
    {@const key = k as Key}
    <div class="dims">
      <h4>{title}</h4>
      <ul class="chips">
        {#each system[key] as v (v)}
          <li class="chip">
            {#if key === 'fieldLengths'}<span class="swatch" style:background={fieldColor(v)}></span>{/if}
            <span>{v}</span>
            <button
              type="button"
              aria-label={`${v} cm entfernen`}
              disabled={system[key].length <= 1}
              onclick={() => removeDim(key, v)}
            >×</button>
          </li>
        {/each}
        {#if adding !== key}
          <li><button type="button" class="btn small add" onclick={() => startAdd(key)}>{addLabel}</button></li>
        {/if}
      </ul>
      {#if adding === key}
        <form class="add-form" onsubmit={(e) => { e.preventDefault(); commitAdd(); }}>
          <span class="input-wrap">
            <!-- svelte-ignore a11y_autofocus -->
            <input
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              autocomplete="off"
              autofocus
              aria-label={key === 'fieldLengths' ? 'Neue Feldlänge' : 'Neue Belagbreite'}
              placeholder={`${bounds(key).min}–${bounds(key).max}`}
              bind:value={addText}
              oninput={() => (addError = null)}
              onkeydown={(e) => { if (e.key === 'Escape') adding = null; }}
            />
            <span class="unit">cm</span>
          </span>
          <button type="submit" class="btn small primary">Hinzufügen</button>
          <button type="button" class="btn small" onclick={() => (adding = null)}>Abbrechen</button>
          {#if addError}<p class="add-error" role="alert">{addError}</p>{/if}
        </form>
      {/if}
    </div>
  {/each}

  <div class="stock">
    {#if mode === 'fields'}
      <h4>Bestand Felder</h4>
      {#if system.deckWidths.length > 1}
        <div class="segmented widths" role="radiogroup" aria-label="Belagbreite für Bestand">
          {#each system.deckWidths as w (w)}
            <button type="button" role="radio" aria-checked={w === width} onclick={() => (chosenWidth = w)}>{w} cm</button>
          {/each}
        </div>
      {:else}
        <p class="sub">Belagbreite {width} cm</p>
      {/if}
      <div class="rows">
        {#each lengthsDesc as len (len)}
          {@const pid = fieldPartId(system.id, len, width)}
          {#if partIds.has(pid)}
            <StockCount
              id={`stk-${system.id}-${len}-${width}`}
              label={`Feld ${len} × ${width} cm`}
              title={`${len} cm`}
              swatch={fieldColor(len)}
              count={stockOf(inventory, pid)}
              onchange={(c) => onedit((inv) => setStock(inv, pid, c))}
            />
          {/if}
        {/each}
      </div>
    {:else}
      <h4>Bestand Einzelteile</h4>
      {#if groups.length === 0}
        <p class="sub">Keine Einzelteile vorhanden.</p>
      {/if}
      {#each groups as g (g.kind)}
        {@const limited = limitedIn(g.parts.map((x) => x.id))}
        <details class="group" open={!longList || g.parts.length <= 3 || limited > 0}>
          <summary>
            <span class="gname">{KIND_LABEL[g.kind]}</span>
            <span class="gcount">{g.parts.length} {g.parts.length === 1 ? 'Sorte' : 'Sorten'}{limited > 0 ? ` · ${limited} begrenzt` : ''}</span>
          </summary>
          <div class="rows">
            {#each g.parts as p (p.id)}
              <StockCount
                id={`stk-${p.id}`}
                label={p.name}
                title={shortSize(p) || p.name}
                sub={[partSize(p) ? p.name : '', p.articleNo ? `Art.-Nr. ${p.articleNo}` : ''].filter(Boolean).join(' · ')}
                swatch={g.kind === 'deck' || g.kind === 'guardrail' || g.kind === 'toeboard' || g.kind === 'diagonal'
                  ? (p.length !== undefined ? fieldColor(p.length) : undefined)
                  : undefined}
                count={stockOf(inventory, p.id)}
                onchange={(c) => onedit((inv) => setStock(inv, p.id, c))}
              />
            {/each}
          </div>
        </details>
      {/each}
    {/if}

    <div class="quick">
      <button type="button" class="btn small" onclick={() => setAll(null)}>Alle unbegrenzt</button>
      <button type="button" class="btn small" onclick={() => setAll(0)}>Alle auf 0</button>
    </div>
  </div>
</article>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .card.active { border-color: var(--accent); }
  .head { display: flex; align-items: center; gap: 0.5rem; min-height: 2.75rem; }
  h3 { margin: 0; font-size: 1.2rem; overflow-wrap: anywhere; }
  .badge {
    flex: none;
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--accent);
    color: var(--surface);
    font-size: 0.8rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .rename { display: flex; gap: 0.5rem; flex: 1; min-width: 0; }
  .rename input, .input-wrap {
    flex: 1;
    min-width: 0;
    min-height: 2.75rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--input-bg);
    color: var(--text);
    font: inherit;
    font-size: 1.1rem;
  }
  .rename input { padding: 0 0.6rem; }
  .rename input:focus, .input-wrap:focus-within { border-color: var(--accent); outline: none; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  h4 {
    margin: 0 0 0.4rem;
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }
  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0; padding: 0; list-style: none; }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 2.75rem;
    padding-left: 0.6rem;
    border: 2px solid var(--border);
    border-radius: 999px;
    background: var(--bg);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .chip button {
    width: 2.6rem;
    height: 2.6rem;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 1.35rem;
    line-height: 1;
    cursor: pointer;
    touch-action: manipulation;
  }
  .chip button:disabled { opacity: 0.3; cursor: default; }
  .chip button:not(:disabled):hover { color: var(--danger); }
  .add { border-radius: 999px; border-style: dashed; }
  .add-form { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.5rem; }
  .input-wrap { display: flex; align-items: center; flex: 1 1 7rem; overflow: hidden; }
  .input-wrap input {
    flex: 1;
    min-width: 0;
    min-height: 2.6rem;
    padding: 0 0.6rem;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 1.15rem;
    outline: none;
  }
  .unit { padding: 0 0.6rem; color: var(--muted); font-weight: 600; }
  .add-error { flex-basis: 100%; margin: 0; color: var(--danger); font-weight: 600; }
  .swatch { display: inline-block; width: 0.8rem; height: 0.8rem; border-radius: 2px; }
  .stock { display: flex; flex-direction: column; }
  .stock h4:not(:first-child) { margin-top: 0.75rem; }
  .widths { margin-bottom: 0.35rem; }
  .sub { margin: 0 0 0.2rem; color: var(--muted); font-size: 0.9rem; }
  .rows { display: flex; flex-direction: column; }
  .group { border-top: 1px solid var(--border); }
  .group:last-of-type { border-bottom: 1px solid var(--border); }
  summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    min-height: 3rem;
    cursor: pointer;
    list-style: none;
    touch-action: manipulation;
  }
  summary::-webkit-details-marker { display: none; }
  summary::before {
    content: '▸';
    flex: none;
    width: 1rem;
    color: var(--muted);
    transition: transform 0.15s;
  }
  details[open] > summary::before { transform: rotate(90deg); }
  .gname { flex: 1; font-weight: 700; }
  .gcount { color: var(--muted); font-size: 0.85rem; }
  .quick { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-top: 0.6rem; }
</style>
