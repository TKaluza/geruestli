<script lang="ts">
  import CmInput from './CmInput.svelte';

  interface Props {
    wallCount: number;
    closed: boolean;
    onappend: (length: number, turn: number, mode: 'assumed' | 'measured' | 'free') => void;
    onclose: () => void;
    onremovelast: () => void;
    onreset: () => void;
  }
  let { wallCount, closed, onappend, onclose, onremovelast, onreset }: Props = $props();

  let length = $state<number | null>(null);
  let angleOpen = $state(false);
  let angleValue = $state<number | null>(90);
  let angleDir = $state<1 | -1>(1);
  let angleMode = $state<'measured' | 'free'>('measured');
  let collapsed = $state(false);
  let lengthMissing = $state(false);

  const first = $derived(wallCount === 0);

  function append(turn: number, mode: 'assumed' | 'measured' | 'free') {
    if (length == null || !(length > 0)) {
      lengthMissing = true;
      return;
    }
    lengthMissing = false;
    onappend(length, turn, mode);
    length = null;
    angleOpen = false;
  }

  function appendAngle() {
    if (angleValue == null) return;
    append(angleDir * angleValue, angleMode);
  }
</script>

<div class="panel" class:collapsed>
  <div class="head">
    <strong>{closed ? 'Grundriss geschlossen' : 'Wand anhängen'}</strong>
    <span class="count">{wallCount} {wallCount === 1 ? 'Wand' : 'Wände'}</span>
    <button type="button" class="btn small toggle" aria-expanded={!collapsed} onclick={() => (collapsed = !collapsed)}>
      {collapsed ? '▴ Öffnen' : '▾ Einklappen'}
    </button>
  </div>

  {#if !collapsed}
    {#if !closed}
      <div class="row len">
        <label class="lab" for="append-len">{first ? 'Länge erste Wand' : 'Länge'}</label>
        <CmInput
          id="append-len"
          label="Länge der neuen Wand"
          value={length}
          allowEmpty
          min={1}
          big
          placeholder="z.B. 1000"
          onchange={(v) => { length = v; if (v) lengthMissing = false; }}
          onenter={() => { if (first) append(0, 'assumed'); }}
        />
      </div>
      {#if lengthMissing}<p class="err">Bitte zuerst die Länge eingeben.</p>{/if}

      {#if first}
        <div class="row">
          <button type="button" class="btn primary wide" onclick={() => append(0, 'assumed')}>Erste Wand anlegen</button>
        </div>
      {:else}
        <div class="dirs">
          <button type="button" class="btn accent" onclick={() => append(-90, 'assumed')}>↰ Links 90°</button>
          <button type="button" class="btn accent" onclick={() => append(0, 'assumed')}>↑ Gerade</button>
          <button type="button" class="btn accent" onclick={() => append(90, 'assumed')}>↱ Rechts 90°</button>
          <button type="button" class="btn" aria-expanded={angleOpen} onclick={() => (angleOpen = !angleOpen)}>Winkel …</button>
        </div>
        {#if angleOpen}
          <div class="angle">
            <div class="row">
              <div class="segmented dir" role="radiogroup" aria-label="Richtung">
                <button type="button" role="radio" aria-checked={angleDir === -1} onclick={() => (angleDir = -1)}>↰ Links</button>
                <button type="button" role="radio" aria-checked={angleDir === 1} onclick={() => (angleDir = 1)}>↱ Rechts</button>
              </div>
              <CmInput label="Abknickwinkel in Grad" value={angleValue} unit="°" decimals min={0} max={180}
                onchange={(v) => (angleValue = v)} />
            </div>
            <p class="hint">Abknickwinkel: 0° = gerade weiter, 90° = rechter Winkel.</p>
            <div class="segmented modes" role="radiogroup" aria-label="Winkel">
              <button type="button" role="radio" aria-checked={angleMode === 'measured'} onclick={() => (angleMode = 'measured')}>gemessen</button>
              <button type="button" role="radio" aria-checked={angleMode === 'free'} onclick={() => (angleMode = 'free')}>nur Schätzung – wird durch Diagonalmass bestimmt</button>
            </div>
            <button type="button" class="btn primary wide" onclick={appendAngle}>Wand mit {angleDir === 1 ? 'Rechts' : 'Links'} {angleValue ?? '?'}° anhängen</button>
          </div>
        {/if}
      {/if}
    {/if}

    {#if wallCount > 0}
      <div class="tools">
        {#if !closed && wallCount >= 3}
          <button type="button" class="btn" onclick={onclose}>Schliessen</button>
        {/if}
        <button type="button" class="btn" onclick={onremovelast}>Letzte Wand entfernen</button>
        <button
          type="button"
          class="btn danger"
          onclick={() => { if (confirm('Alle Wände und Masse löschen und neu beginnen?')) onreset(); }}
        >Neu beginnen</button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }
  .head { display: flex; align-items: center; gap: 0.5rem; }
  .head strong { font-size: 1rem; }
  .count { color: var(--muted); font-size: 0.9rem; flex: 1; }
  .toggle { min-height: 2.4rem; }
  .row { display: flex; align-items: center; gap: 0.5rem; }
  .row > :global(.wrap) { flex: 1; }
  .len .lab { font-weight: 600; flex: none; max-width: 7.5rem; line-height: 1.15; }
  .wide { flex: 1; width: 100%; }
  .dirs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }
  .dirs .btn { padding: 0.25rem 0.2rem; font-size: 0.95rem; min-height: 3rem; }
  .angle {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.5rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius);
  }
  .dir { flex: 1.3; }
  .modes > button { font-size: 0.85rem; font-weight: 600; }
  .tools { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .tools .btn { flex: 1 1 auto; font-size: 0.9rem; min-height: 2.6rem; }
  .hint { margin: 0; font-size: 0.82rem; color: var(--muted); }
  .err { margin: 0; color: var(--danger); font-size: 0.9rem; font-weight: 600; }
</style>
