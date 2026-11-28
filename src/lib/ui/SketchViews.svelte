<script lang="ts">
  /**
   * Sketch area with the view switch "Draufsicht | Isometrie". The top view is passed as a
   * snippet; the iso view gets a Model3D (or the engine error).
   */
  import type { Snippet } from 'svelte';
  import type { Model3D } from '../domain/model3d';
  import IsoView from './IsoView.svelte';
  import type { ViewState } from './storage';

  interface Props {
    view: ViewState;
    onview: (v: ViewState) => void;
    /** Model for the iso view; computed lazily by the parent only while iso is shown. */
    model: { ok: true; model: Model3D } | { ok: false; error: string } | null;
    /** Extra note under the iso view (e.g. editing only in the top view). */
    isoHint?: string;
    top: Snippet;
  }
  let { view, onview, model, isoHint, top }: Props = $props();
</script>

<div class="views">
  <div class="segmented switch" role="radiogroup" aria-label="Ansicht">
    <button type="button" role="radio" aria-checked={view.kind === 'top'} onclick={() => onview({ ...view, kind: 'top' })}>Draufsicht</button>
    <button type="button" role="radio" aria-checked={view.kind === 'iso'} onclick={() => onview({ ...view, kind: 'iso' })}>Isometrie</button>
  </div>

  {#if view.kind === 'top'}
    {@render top()}
  {:else if model && model.ok}
    <IsoView model={model.model} rotation={view.rotation} onrotate={(r) => onview({ ...view, rotation: r })} />
    {#if isoHint}<p class="hint">{isoHint}</p>{/if}
  {:else}
    <div class="error" role="alert">
      <strong>Isometrie nicht möglich</strong>
      <p>{model ? model.error : 'Kein Modell vorhanden.'}</p>
      <button type="button" class="btn small" onclick={() => onview({ ...view, kind: 'top' })}>Zur Draufsicht</button>
    </div>
  {/if}
</div>

<style>
  .views { display: flex; flex-direction: column; gap: 0.5rem; }
  .hint { margin: 0; font-size: 0.86rem; color: var(--muted); }
  .error {
    padding: 0.75rem 1rem;
    border: 2px solid var(--danger);
    border-radius: var(--radius);
    background: var(--danger-soft);
  }
  .error strong { color: var(--danger); }
  .error p { margin: 0.3rem 0 0.5rem; overflow-wrap: anywhere; }
</style>
