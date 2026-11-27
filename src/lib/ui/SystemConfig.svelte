<script lang="ts">
  import type { ScaffoldConfig, ScaffoldSystem } from '../domain/types';
  import NumberField from './NumberField.svelte';

  interface Props {
    systems: ScaffoldSystem[];
    config: ScaffoldConfig;
    onchange: (config: ScaffoldConfig) => void;
  }
  let { systems, config, onchange }: Props = $props();

  const system = $derived(systems.find((s) => s.id === config.systemId));

  function update(patch: Partial<ScaffoldConfig>) {
    onchange({ ...config, ...patch });
  }

  function selectSystem(id: string) {
    const s = systems.find((x) => x.id === id);
    if (!s) return;
    const deckWidth = s.deckWidths.includes(config.deckWidth) ? config.deckWidth : s.deckWidths[0];
    update({ systemId: id, deckWidth });
  }
</script>

<div class="config">
  <label class="field">
    <span class="label">Gerüstsystem</span>
    <select
      value={config.systemId}
      onchange={(e) => selectSystem((e.currentTarget as HTMLSelectElement).value)}
      disabled={systems.length === 0}
    >
      {#if systems.length === 0}
        <option value={config.systemId}>Kein System verfügbar</option>
      {/if}
      {#each systems as s (s.id)}
        <option value={s.id}>{s.name}</option>
      {/each}
    </select>
  </label>

  {#if system}
    <div class="field">
      <span class="label" id="deck-label">Belagbreite</span>
      <div class="segmented" role="radiogroup" aria-labelledby="deck-label">
        {#each system.deckWidths as w (w)}
          <button
            type="button"
            role="radio"
            aria-checked={config.deckWidth === w}
            class:active={config.deckWidth === w}
            onclick={() => update({ deckWidth: w })}
          >{w} cm</button>
        {/each}
      </div>
    </div>
  {/if}

  <div class="grid">
    <NumberField
      id="cfg-wallgap"
      label="Wandabstand"
      value={config.wallGap}
      min={0}
      max={30}
      onchange={(v) => update({ wallGap: v })}
    />
    <NumberField
      id="cfg-overhang"
      label="Max. Überstand"
      value={config.maxOverhang}
      min={0}
      onchange={(v) => update({ maxOverhang: v })}
    />
  </div>
</div>

<style>
  .config { display: flex; flex-direction: column; gap: 0.75rem; }
  .field { display: flex; flex-direction: column; gap: 0.25rem; }
  .label { font-weight: 600; }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
  select {
    min-height: 3rem;
    padding: 0 0.75rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--input-bg);
    color: var(--text);
    font: inherit;
    font-size: 1.1rem;
  }
  .segmented { display: flex; gap: 0.5rem; }
  .segmented button {
    flex: 1;
    min-height: 3rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 1.1rem;
    font-weight: 600;
    cursor: pointer;
  }
  .segmented button.active {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
</style>
