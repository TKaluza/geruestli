<script lang="ts">
  import type { Measurement } from '../domain/sketch';
  import CmInput from './CmInput.svelte';
  import { fmtNum, residualText } from './sketchEdit';

  /** Add / edit / remove one distance-like measurement (cm). */
  interface Props {
    title: string;
    measurement: Measurement | undefined;
    /** Current solved value, shown as placeholder / info. */
    current: number | null;
    residual: number | undefined;
    warn: boolean;
    addLabel: string;
    onadd: (v: number) => void;
    onupdate: (v: number) => void;
    onfixed: (fixed: boolean) => void;
    onremove: () => void;
  }
  let p: Props = $props();
  let draft = $state<number | null>(null);
  let missing = $state(false);

  function add() {
    if (draft == null) {
      missing = true;
      return;
    }
    missing = false;
    p.onadd(draft);
    draft = null;
  }
</script>

<div class="me">
  <div class="title">{p.title}</div>
  {#if p.measurement}
    <div class="row">
      <CmInput label={p.title} value={p.measurement.value} onchange={(v) => { if (v != null) p.onupdate(v); }} />
      <button type="button" class="btn small" class:accent={p.measurement.fixed} aria-pressed={!!p.measurement.fixed}
        onclick={() => p.onfixed(!p.measurement?.fixed)}>{p.measurement.fixed ? '✓ fest' : 'fest'}</button>
      <button type="button" class="btn small danger" onclick={p.onremove}>Entfernen</button>
    </div>
    <p class="info" class:warn={p.warn}>
      Berechnet {p.current != null ? fmtNum(p.current) : '–'} cm · Abweichung {residualText(p.residual, 'cm')}
      {#if p.measurement.assumed}· angenommen{/if}
    </p>
  {:else}
    <div class="row">
      <CmInput label={p.title} value={draft} allowEmpty
        placeholder={p.current != null ? `≈ ${fmtNum(p.current, 0)}` : ''}
        onchange={(v) => { draft = v; if (v != null) missing = false; }}
        onenter={add} />
      <button type="button" class="btn primary" onclick={add}>{p.addLabel}</button>
    </div>
    {#if missing}<p class="info warn">Bitte zuerst den gemessenen Wert eingeben.</p>{/if}
    {#if p.current != null}<p class="info">Aktuell in der Skizze: {fmtNum(p.current)} cm</p>{/if}
  {/if}
</div>

<style>
  .me { display: flex; flex-direction: column; gap: 0.35rem; }
  .title { font-weight: 700; }
  .row { display: flex; gap: 0.4rem; align-items: stretch; }
  .row > :global(.wrap) { flex: 1; }
  .info { margin: 0; font-size: 0.88rem; color: var(--muted); }
  .info.warn { color: var(--danger); font-weight: 600; }
</style>
