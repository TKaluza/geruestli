<script lang="ts">
  import type { ScaffoldConfig, ScaffoldSystem } from '../domain/types';
  import NumberField from './NumberField.svelte';
  import { HEIGHT_BOUNDS, LEVELS_BOUNDS, configHeight, levelsText, safeLevelInfo } from './levels';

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

  const height = $derived(configHeight(config));
  const fixed = $derived(config.levelsOverride != null);
  const levelInfo = $derived(safeLevelInfo(height, config.levelsOverride));

  function toggleFixed() {
    if (fixed) {
      update({ levelsOverride: null });
    } else {
      update({ levelsOverride: levelInfo.ok ? levelInfo.info.levels : 3 });
    }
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

  <div class="height">
    <NumberField
      id="cfg-height"
      label="Gebäudehöhe (oberste Absturzkante)"
      value={height}
      min={HEIGHT_BOUNDS.min}
      max={HEIGHT_BOUNDS.max}
      onchange={(v) => update({ height: v })}
    />
    <div class="levels">
      <button
        type="button"
        class="toggle"
        role="switch"
        aria-checked={fixed}
        onclick={toggleFixed}
      ><span class="knob" aria-hidden="true"></span>Anzahl Lagen fest vorgeben</button>
      {#if fixed}
        <div class="lv-input">
          <NumberField
            id="cfg-levels"
            label="Lagen"
            unit="Lagen"
            value={config.levelsOverride ?? 1}
            min={LEVELS_BOUNDS.min}
            max={LEVELS_BOUNDS.max}
            onchange={(v) => update({ levelsOverride: v })}
          />
        </div>
      {/if}
    </div>
    {#if levelInfo.ok}
      <p class="info">
        {levelInfo.info.text}{fixed ? '' : ' (automatisch)'}
      </p>
      {#if levelInfo.info.tooLow}
        <p class="info warn">
          Achtung: Das Geländer liegt weniger als 80 cm über der Absturzkante ({height} cm) –
          mit {levelsText(levelInfo.info.levels)} zu niedrig.
        </p>
      {/if}
    {:else}
      <p class="info muted">Lagen können noch nicht berechnet werden: {levelInfo.error}</p>
    {/if}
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
  .height { display: flex; flex-direction: column; gap: 0.5rem; padding-top: 0.5rem; border-top: 1px solid var(--border); }
  .levels { display: flex; flex-direction: column; gap: 0.5rem; }
  .lv-input { max-width: 12rem; }
  .toggle {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 3rem;
    padding: 0.25rem 0.5rem 0.25rem 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
  }
  .knob {
    position: relative;
    flex: none;
    width: 3rem;
    height: 1.75rem;
    border: 2px solid var(--border);
    border-radius: 999px;
    background: var(--bg);
    transition: background 0.15s;
  }
  .knob::after {
    content: '';
    position: absolute;
    top: 0.15rem;
    left: 0.15rem;
    width: 1.2rem;
    height: 1.2rem;
    border-radius: 50%;
    background: var(--muted);
    transition: transform 0.15s;
  }
  .toggle[aria-checked='true'] .knob { border-color: var(--accent); background: var(--accent-soft); }
  .toggle[aria-checked='true'] .knob::after { transform: translateX(1.25rem); background: var(--accent); }
  .info {
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-left: 4px solid var(--accent);
    border-radius: 4px;
    background: var(--accent-soft);
    font-weight: 600;
    font-size: 0.95rem;
    font-variant-numeric: tabular-nums;
  }
  .info.warn { border-left-color: var(--warn); background: var(--warn-soft); color: var(--warn); }
  .info.muted { border-left-color: var(--border); background: var(--bg); color: var(--muted); font-weight: 400; }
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
