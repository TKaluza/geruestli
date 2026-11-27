<script lang="ts">
  import type { SketchWall, WallOpeningCheck } from '../domain/sketch';
  import CmInput from './CmInput.svelte';
  import { fmtNum, openingRest } from './sketchEdit';

  interface Props {
    wall: SketchWall;
    fromLabel: string;
    toLabel: string;
    length: number | null;
    check: WallOpeningCheck | null;
    warnCm: number;
    onadd: (kind: 'window' | 'door') => void;
    onupdate: (openingId: string, patch: { gapBefore?: number; width?: number }) => void;
    onremove: (openingId: string) => void;
    onclosinggap: (gap: number | null) => void;
  }
  let p: Props = $props();

  const rest = $derived(p.length != null ? openingRest(p.wall, p.length) : null);
  const dev = $derived(p.check?.deviation ?? null);
  const devWarn = $derived(dev != null && Math.abs(dev) >= p.warnCm);
</script>

<div class="ops">
  <div class="title">Fenster &amp; Türen</div>
  {#if p.wall.openings.length > 0}
    <div class="grid head" aria-hidden="true">
      <span></span><span>Abstand</span><span>Breite</span><span></span>
    </div>
    {#each p.wall.openings as o, i (o.id)}
      <div class="grid">
        <span class={`kind ${o.kind}`}>{o.kind === 'door' ? 'Tür' : 'Fenster'} {i + 1}</span>
        <CmInput label={`Abstand vor ${o.kind === 'door' ? 'Tür' : 'Fenster'} ${i + 1}`} value={o.gapBefore} min={0}
          onchange={(v) => { if (v != null) p.onupdate(o.id, { gapBefore: v }); }} />
        <CmInput label={`Breite ${o.kind === 'door' ? 'Tür' : 'Fenster'} ${i + 1}`} value={o.width} min={1}
          onchange={(v) => { if (v != null) p.onupdate(o.id, { width: v }); }} />
        <button type="button" class="btn small danger x" aria-label={`${o.kind === 'door' ? 'Tür' : 'Fenster'} ${i + 1} entfernen`}
          onclick={() => p.onremove(o.id)}>✕</button>
      </div>
    {/each}
    <p class="hint">Abstand jeweils ab Ende der vorherigen Öffnung (die erste ab Ecke {p.fromLabel}).</p>
  {:else}
    <p class="hint">Keine Öffnungen auf dieser Wand.</p>
  {/if}

  <div class="adds">
    <button type="button" class="btn" onclick={() => p.onadd('window')}>+ Fenster</button>
    <button type="button" class="btn" onclick={() => p.onadd('door')}>+ Tür</button>
  </div>

  {#if p.wall.openings.length > 0}
    <div class="closing">
      <label class="check">
        <input type="checkbox" checked={p.wall.closingGap != null}
          onchange={(e) => p.onclosinggap((e.currentTarget as HTMLInputElement).checked ? Math.max(0, Math.round(rest ?? 0)) : null)} />
        <span>Restmass bis Ecke {p.toLabel} gemessen</span>
      </label>
      {#if p.wall.closingGap != null}
        <CmInput label="Restmass bis Ecke" value={p.wall.closingGap} min={0} onchange={(v) => p.onclosinggap(v)} />
      {/if}
    </div>
    <p class="calc">Rest laut Kette: <strong>{rest != null ? fmtNum(rest) : '–'} cm</strong></p>
    {#if dev != null}
      <p class="calc" class:warn={devWarn}>
        Abweichung Kette ↔ Wandlänge: <strong>{dev > 0 ? '+' : ''}{fmtNum(dev)} cm</strong>
        {#if devWarn}– bitte nachmessen{/if}
      </p>
    {/if}
    {#if p.check?.overflow}
      <p class="calc warn" role="alert">Fehler: Die Öffnungen reichen über das Wandende hinaus.</p>
    {/if}
  {/if}
</div>

<style>
  .ops { display: flex; flex-direction: column; gap: 0.4rem; }
  .title { font-weight: 700; }
  .grid {
    display: grid;
    grid-template-columns: 5.3rem minmax(0, 1fr) minmax(0, 1fr) 2.75rem;
    gap: 0.35rem;
    align-items: center;
  }
  .grid.head { font-size: 0.8rem; color: var(--muted); margin-bottom: -0.2rem; }
  .kind { white-space: nowrap; font-weight: 700; font-size: 0.85rem; line-height: 1.1; padding-left: 0.4rem; border-left: 5px solid; }
  .kind.window { border-color: var(--window); }
  .kind.door { border-color: var(--door); }
  .x { padding: 0; }
  .adds { display: flex; gap: 0.4rem; }
  .adds .btn { flex: 1; }
  .closing { display: flex; flex-direction: column; gap: 0.35rem; }
  .check { display: flex; align-items: center; gap: 0.5rem; min-height: 2.75rem; font-weight: 600; }
  .check input { width: 1.4rem; height: 1.4rem; flex: none; }
  .hint, .calc { margin: 0; font-size: 0.88rem; color: var(--muted); }
  .calc { color: var(--text); }
  .warn { color: var(--danger); font-weight: 600; }
</style>
