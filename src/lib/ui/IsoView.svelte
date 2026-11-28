<script lang="ts">
  /**
   * Isometric SVG view of a Model3D (building + scaffold). Pure renderer: takes only the model
   * and a rotation, so a real 3D renderer can replace it later.
   */
  import type { Model3D } from '../domain/model3d';
  import { CORNER_DECK_COLOR, fieldColor } from './colors';
  import { buildScene, darken, isoCornerDecks, isoLegend, maxLevel, mergePaths, normRotation, type Rotation } from './isoGeometry';
  import { levelsText } from './levels';

  interface Props {
    model: Model3D;
    rotation: Rotation;
    onrotate: (r: Rotation) => void;
  }
  let { model, rotation, onrotate }: Props = $props();

  const scene = $derived(buildScene(model, rotation));
  const paths = $derived(mergePaths(scene.items));
  const legend = $derived(isoLegend(model));
  const cornerDecks = $derived(isoCornerDecks(model));
  const levels = $derived(maxLevel(model));
  const top = $derived(Math.round(model.max.z));
  const hasOpenings = $derived(model.lines.some((l) => l.kind === 'opening'));

  function fill(kind: string, fieldLength?: number, corner?: boolean): string | undefined {
    if (corner && kind === 'deck') return CORNER_DECK_COLOR;
    if (corner && kind === 'toeboard') return darken(CORNER_DECK_COLOR, 0.3);
    if (kind === 'deck' && fieldLength !== undefined) return fieldColor(fieldLength);
    if (kind === 'toeboard' && fieldLength !== undefined) return darken(fieldColor(fieldLength), 0.3);
    return undefined;
  }
  function stroke(kind: string, fieldLength?: number, corner?: boolean): string | undefined {
    if (corner && (kind === 'deck' || kind === 'toeboard')) return darken(CORNER_DECK_COLOR, 0.45);
    if ((kind === 'deck' || kind === 'toeboard') && fieldLength !== undefined) return darken(fieldColor(fieldLength), 0.45);
    return undefined;
  }
</script>

<figure class="iso">
  <div class="bar">
    <span class="dir">Ansicht {rotation + 1}/4</span>
    <div class="rot">
      <button type="button" class="btn" aria-label="Ansicht nach links drehen" onclick={() => onrotate(normRotation(rotation - 1))}>⟲</button>
      <button type="button" class="btn" aria-label="Ansicht nach rechts drehen" onclick={() => onrotate(normRotation(rotation + 1))}>⟳</button>
    </div>
  </div>
  <div class="stage">
    <svg viewBox={scene.viewBox} role="img" aria-label={`Isometrische Ansicht ${rotation + 1} von 4: Gebäude mit Gerüst`}>
      {#each paths as p (p.key)}
        <path
          class={`k-${p.kind}${p.shade !== undefined ? ` s${p.shade}` : ''}`}
          d={p.d}
          fill={fill(p.kind, p.fieldLength, p.corner)}
          stroke={stroke(p.kind, p.fieldLength, p.corner)}
        />
      {/each}
    </svg>
  </div>
  <figcaption>
    {#if legend.length > 0 || cornerDecks > 0}
      <ul class="legend">
        {#each legend as l (l.length)}
          <li>
            <span class="swatch" style:background={fieldColor(l.length)}></span>
            <span>{l.length} cm</span>
            <span class="count">×{l.count}</span>
          </li>
        {/each}
        {#if cornerDecks > 0}
          <li>
            <span class="swatch" style:background={CORNER_DECK_COLOR}></span>
            <span>Eckboden</span>
            <span class="count">×{cornerDecks}</span>
          </li>
        {/if}
      </ul>
    {/if}
    <p class="note">
      {levels > 0 ? `${levelsText(levels)} · ` : ''}bis {top} cm · Farben = Feldlänge, Anzahl pro Lage
      {#if hasOpenings}<span class="op"><span class="sw-op"></span> Fenster/Türen</span>{/if}
    </p>
  </figcaption>
</figure>

<style>
  .iso { margin: 0; }
  svg {
    display: block;
    width: 100%;
    height: auto;
    max-height: 75vh;
    background: var(--sketch-bg);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  path { vector-effect: non-scaling-stroke; }
  .k-ground { fill: var(--iso-ground); stroke: var(--border); stroke-width: 1px; stroke-dasharray: 4 3; }
  .k-buildingWall { stroke: var(--iso-edge); stroke-width: 0.8px; }
  .k-buildingWall.s0 { fill: var(--iso-wall-0); }
  .k-buildingWall.s1 { fill: var(--iso-wall-1); }
  .k-buildingWall.s2 { fill: var(--iso-wall-2); }
  .k-buildingWall.s3 { fill: var(--iso-wall-3); }
  .k-buildingRoof { fill: var(--iso-roof); stroke: var(--iso-roof); stroke-width: 1px; }
  .k-deck { stroke-width: 0.8px; }
  .k-toeboard { stroke-width: 0.6px; }
  .k-frame { fill: none; stroke: var(--iso-steel); stroke-width: 1.4px; }
  .k-guardrail, .k-endGuardrail { fill: none; stroke: var(--iso-steel); stroke-width: 1px; }
  .k-diagonal { fill: none; stroke: var(--iso-thin); stroke-width: 0.9px; }
  .k-baseJack { fill: none; stroke: var(--iso-thin); stroke-width: 1.6px; }
  .k-anchor { fill: none; stroke: var(--iso-thin); stroke-width: 1px; stroke-dasharray: 2 2; }
  .k-opening { fill: none; stroke: var(--window); stroke-width: 1.2px; }
  .bar { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.4rem; }
  .dir { color: var(--muted); font-weight: 600; font-size: 0.9rem; }
  .rot { display: flex; gap: 0.4rem; }
  .rot .btn { width: 3.25rem; min-height: 2.75rem; padding: 0; font-size: 1.5rem; }
  figcaption { margin-top: 0.5rem; }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .legend li { display: flex; align-items: center; gap: 0.4rem; font-weight: 600; }
  .swatch { width: 1.1rem; height: 1.1rem; border-radius: 3px; flex: none; }
  .count { color: var(--muted); font-weight: 400; }
  .note { margin: 0.4rem 0 0; font-size: 0.85rem; color: var(--muted); }
  .op { display: inline-flex; align-items: center; gap: 0.3rem; margin-left: 0.4rem; }
  .sw-op { display: inline-block; width: 0.9rem; height: 0.7rem; border: 2px solid var(--window); border-radius: 1px; }
</style>
