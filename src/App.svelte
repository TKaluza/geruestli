<script lang="ts">
  import type { Cm, CornerInfo, Outline, PackingItem, Plan, ScaffoldConfig, ShapeTemplate } from './lib/domain/types';
  import type { Sketch as SketchData } from './lib/domain/sketch';
  import type { Inventory } from './lib/domain/inventory';
  import type { Model3D } from './lib/domain/model3d';
  import { DEFAULT_CONFIG, buildModel3D, buildPlanWithStock, defaultInventory, emptySketch, packingList, planCorners, planWarnings, sketchFromOutline, templates } from './lib/engine/index';
  import { cornerDeckItems, cornerNumbers, flipCorner, isMitreCorner, warningItems, type CornerOverrides, type WarningItem } from './lib/ui/corners';
  import CornerPanel from './lib/ui/CornerPanel.svelte';
  import CornerWarnings from './lib/ui/CornerWarnings.svelte';
  import { errorMessage } from './lib/ui/format';
  import { normalizeConfig, stockInfo, stockMode, syncInventory, type StockInfo } from './lib/ui/stock';
  import { levelsNote } from './lib/ui/levels';
  import SketchViews from './lib/ui/SketchViews.svelte';
  import StockBanner from './lib/ui/StockBanner.svelte';
  import StockEditor from './lib/ui/StockEditor.svelte';
  import { applySelections, defaultSelections, dropSelections } from './lib/ui/planUtil';
  import { DEFAULT_VIEW, flushSave, loadState, scheduleSave, type AppState, type Mode, type ViewState } from './lib/ui/storage';
  import ShapePicker from './lib/ui/ShapePicker.svelte';
  import DimensionForm from './lib/ui/DimensionForm.svelte';
  import SystemConfig from './lib/ui/SystemConfig.svelte';
  import Sketch from './lib/ui/Sketch.svelte';
  import WallResults from './lib/ui/WallResults.svelte';
  import PackingList from './lib/ui/PackingList.svelte';
  import Designer from './lib/ui/Designer.svelte';

  function defaults(t: ShapeTemplate): Record<string, Cm> {
    return Object.fromEntries(t.params.map((p) => [p.key, p.default]));
  }

  /** Default inventory; engine errors must not leave a blank page. */
  function initialInventory(): { inventory: Inventory; error: string | null } {
    try {
      return { inventory: defaultInventory(), error: null };
    } catch (e) {
      return { inventory: { systems: [], parts: [], stock: [] }, error: errorMessage(e) };
    }
  }
  const inv0 = initialInventory();

  // ---- State (restored from storage, defaults on missing/bad data) ----
  const initial = loadState({
    mode: 'template',
    templateId: templates[0]?.id ?? '',
    valuesByTemplate: Object.fromEntries(templates.map((t) => [t.id, defaults(t)])),
    config: { ...DEFAULT_CONFIG },
    sketch: emptySketch(),
    selections: { template: {}, designer: {} },
    inventory: inv0.inventory,
    lager: false,
    view: { ...DEFAULT_VIEW },
    corners: { template: {}, designer: {} },
  });

  /** Stored inventories are re-synced (field parts ↔ lengths × widths); on error keep as loaded. */
  function loadedInventory(inv: Inventory): Inventory {
    try {
      return inv.systems.length > 0 ? syncInventory(inv) : inv;
    } catch {
      return inv;
    }
  }

  let mode = $state<Mode>(initial.mode);
  let templateId = $state(initial.templateId);
  /** Entered values per template id, so switching shapes keeps earlier input. */
  let valuesByTemplate = $state<Record<string, Record<string, Cm>>>(initial.valuesByTemplate);
  let config = $state<ScaffoldConfig>(initial.config);
  /** User-selected solution index per wall id (template mode). */
  let selections = $state<Record<string, number>>(initial.selections.template);
  let sketch = $state.raw<SketchData>(initial.sketch);
  let designerSelections = $state<Record<string, number>>(initial.selections.designer);
  let convertError = $state<string | null>(null);
  let inventory = $state.raw<Inventory>(loadedInventory(initial.inventory));
  /** Lager tab shown; `mode` stays the drawing mode the results refer to. */
  let lager = $state(initial.lager);
  /** Sketch view (top / iso + rotation), shared by both modes. */
  let view = $state<ViewState>(initial.view);
  /** Corner through-run overrides per mode (keys refer to that mode's walls). */
  let cornersTemplate = $state.raw<CornerOverrides>(initial.corners.template);
  let cornersDesigner = $state.raw<CornerOverrides>(initial.corners.designer);

  $effect(() => {
    const snapshot: AppState = $state.snapshot({
      mode,
      templateId,
      valuesByTemplate,
      config,
      sketch,
      selections: { template: selections, designer: designerSelections },
      inventory,
      lager,
      view,
      corners: { template: cornersTemplate, designer: cornersDesigner },
    }) as AppState;
    scheduleSave(snapshot);
  });

  $effect(() => {
    const flush = () => flushSave();
    const onVis = () => { if (document.visibilityState === 'hidden') flushSave(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  });

  // ---- Derived ----
  const template = $derived(templates.find((t) => t.id === templateId));
  const values = $derived(template ? (valuesByTemplate[template.id] ?? defaults(template)) : {});
  const systems = $derived(inventory.systems);
  /** Config with a valid system id / deck width of the inventory (fallback to the first). */
  const cfg = $derived(normalizeConfig(config, systems));
  const system = $derived(systems.find((s) => s.id === cfg.systemId));

  type Result =
    | { ok: true; outline: Outline; plan: Plan; packing: PackingItem[] }
    | { ok: false; error: string };

  /** Plan from (template, values, config); engine errors become a message instead of a blank page. */
  const basePlan = $derived.by((): { ok: true; outline: Outline; plan: Plan } | { ok: false; error: string } => {
    if (!template) return { ok: false, error: 'Keine Grundformen verfügbar.' };
    if (!system) return { ok: false, error: inv0.error ? `Lager nicht verfügbar: ${inv0.error}` : 'Kein Gerüstsystem verfügbar.' };
    try {
      const outline: Outline = { ...template.build({ ...values }), cornerThrough: { ...cornersTemplate } };
      const plan = buildPlanWithStock(outline, system, { ...cfg }, inventory);
      return { ok: true, outline, plan };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  /** Applies the user's selections (where still valid) and computes the packing list. */
  const result = $derived.by((): Result => {
    if (!basePlan.ok) return basePlan;
    const plan = applySelections(basePlan.plan, selections);
    try {
      return { ok: true, outline: basePlan.outline, plan, packing: packingList(plan, { ...cfg }) };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  /** Corners with two runs (for the flip markers / list); empty on engine errors. */
  const corners = $derived.by((): CornerInfo[] => {
    if (!basePlan.ok) return [];
    try {
      return planCorners(basePlan.plan, { ...cfg });
    } catch {
      return [];
    }
  });
  /**
   * Corners of the plan with the user's selections applied (wedges follow the selected solutions). Roles and classes
   * are the same as in `corners`, which the flip actions use.
   */
  const shownCorners = $derived.by((): CornerInfo[] => {
    if (!result.ok) return [];
    try {
      return planCorners(result.plan, { ...cfg });
    } catch {
      return [];
    }
  });
  const numbers = $derived(cornerNumbers(shownCorners));
  const warnings = $derived.by((): WarningItem[] => {
    if (!result.ok) return [];
    try {
      return warningItems(planWarnings(result.plan, { ...cfg }), numbers);
    } catch {
      return [];
    }
  });

  const stock = $derived.by((): { info: StockInfo | null; error: string | null } => {
    if (!result.ok) return { info: null, error: null };
    try {
      return { info: stockInfo(result.plan, { ...cfg }, inventory), error: null };
    } catch (e) {
      return { info: null, error: errorMessage(e) };
    }
  });

  /** 3D model, only computed while the iso view is shown. */
  const model3d = $derived.by((): { ok: true; model: Model3D } | { ok: false; error: string } | null => {
    if (view.kind !== 'iso') return null;
    if (!result.ok) return { ok: false, error: result.error };
    try {
      return { ok: true, model: buildModel3D(result.outline, result.plan, { ...cfg }) };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  // ---- Actions ----
  function setMode(m: Mode) {
    mode = m;
    lager = false;
  }

  function openLager() {
    lager = true;
    window.scrollTo({ top: 0 });
  }

  function activateSystem(id: string) {
    config = normalizeConfig({ ...cfg, systemId: id }, systems);
  }

  function selectTemplate(id: string) {
    if (id === templateId) return;
    templateId = id;
    selections = {}; // walls of another shape are different walls
    cornersTemplate = {};
  }

  function setValue(key: string, v: Cm) {
    if (!template) return;
    valuesByTemplate[template.id] = { ...values, [key]: v };
  }

  /** Swaps which run passes through the corner; the two walls get new solutions, so their choices are reset. */
  function flipTemplateCorner(c: CornerInfo) {
    if (isMitreCorner(c)) return; // both runs end at skew corners: nothing to flip
    cornersTemplate = flipCorner(cornersTemplate, c, corners.map((k) => k.key));
    selections = dropSelections(selections, c.walls);
  }

  function flipTemplateKey(key: string) {
    const c = corners.find((k) => k.key === key);
    if (c) flipTemplateCorner(c);
  }

  function resetTemplateCorners() {
    const changed = corners.filter((c) => c.through !== c.defaultThrough).flatMap((c) => c.walls);
    cornersTemplate = {};
    selections = dropSelections(selections, changed);
  }

  function selectSolution(wallId: string, index: number) {
    selections[wallId] = index;
  }

  /** Converts the current template outline into a designer sketch. */
  function editInDesigner() {
    if (!basePlan.ok) return;
    if (sketch.walls.length > 0 && !confirm('Die bestehende Skizze im Designer wird ersetzt. Fortfahren?')) return;
    try {
      sketch = sketchFromOutline(basePlan.outline);
      designerSelections = {};
      // The designer outline keeps the wall order (w0, w1, …), so the corner choices carry over.
      cornersDesigner = { ...cornersTemplate };
      convertError = null;
      mode = 'designer';
      lager = false;
      window.scrollTo({ top: 0 });
    } catch (e) {
      convertError = errorMessage(e);
    }
  }
</script>

<header>
  <h1>Rüstli-Rechner</h1>
  <p>{lager ? 'Lager und Gerüstsysteme' : mode === 'designer' ? 'Wand-Designer' : 'Gerüstfelder für einfache Grundrisse'}</p>
</header>

<main>
  <div class="modes segmented" role="radiogroup" aria-label="Modus">
    <button type="button" role="radio" aria-checked={!lager && mode === 'template'} onclick={() => setMode('template')}>Vorlage</button>
    <button type="button" role="radio" aria-checked={!lager && mode === 'designer'} onclick={() => setMode('designer')}>Designer</button>
    <button type="button" role="radio" aria-checked={lager} class="lager-tab" onclick={openLager}>Lager</button>
  </div>

  {#if lager}
    {#if inv0.error && systems.length === 0}
      <div class="error" role="alert">
        <strong>Lager nicht verfügbar</strong>
        <p>{inv0.error}</p>
      </div>
    {:else}
      <StockEditor
        {inventory}
        activeSystemId={cfg.systemId}
        modeName={mode === 'designer' ? 'Designer' : 'Vorlage'}
        onchange={(next) => (inventory = next)}
        onactivate={activateSystem}
      />
    {/if}
  {:else if mode === 'designer'}
    <Designer
      {sketch}
      config={cfg}
      {system}
      {systems}
      {inventory}
      onlager={openLager}
      selections={designerSelections}
      onsketch={(next) => (sketch = next)}
      onconfig={(c) => (config = c)}
      onselections={(next) => (designerSelections = next)}
      cornerOverrides={cornersDesigner}
      oncorners={(next) => (cornersDesigner = next)}
      {view}
      onview={(v) => (view = v)}
    />
  {:else}
  <section>
    <h2>Grundform</h2>
    <ShapePicker {templates} selectedId={templateId} onselect={selectTemplate} />
  </section>

  {#if template}
    <section>
      <h2>Masse</h2>
      <DimensionForm {template} {values} onchange={setValue} />
    </section>
  {/if}

  <section>
    <h2>Gerüst</h2>
    <SystemConfig {systems} config={cfg} onchange={(c) => (config = c)} />
  </section>

  {#if result.ok}
    <section>
      <h2>Skizze</h2>
      <SketchViews {view} onview={(v) => (view = v)} model={model3d}>
        {#snippet top()}
          {#if result.ok}<Sketch outline={result.outline} plan={result.plan} config={cfg} corners={shownCorners} {numbers} onflip={flipTemplateKey} />{/if}
        {/snippet}
      </SketchViews>
      <CornerPanel corners={shownCorners} {numbers} onflip={flipTemplateCorner} onreset={resetTemplateCorners} />
      <button type="button" class="btn accent to-designer" onclick={editInDesigner}>✎ Im Designer bearbeiten</button>
      {#if convertError}
        <div class="error" role="alert"><strong>Umwandlung nicht möglich</strong><p>{convertError}</p></div>
      {/if}
    </section>

    <StockBanner info={stock.info} error={stock.error} onlager={openLager} />
    <CornerWarnings items={warnings} />

    <section>
      <h2>Wände</h2>
      <WallResults
        plan={result.plan}
        defaults={basePlan.ok ? defaultSelections(basePlan.plan) : undefined}
        onselect={selectSolution}
        overStock={stock.info?.over}
        onredistribute={stock.info?.limited ? () => (selections = {}) : undefined}
      />
    </section>

    <section>
      <h2>Packliste</h2>
      <PackingList
        items={result.packing}
        stock={stock.info?.check}
        mode={stockMode(inventory)}
        levelsNote={levelsNote(result.plan)}
        cornerDecks={cornerDeckItems(shownCorners)}
      />
    </section>
  {:else}
    <section>
      <div class="error" role="alert">
        <strong>Berechnung nicht möglich</strong>
        <p>{result.error}</p>
        <p class="hint">Bitte Masse oder Einstellungen prüfen.</p>
      </div>
    </section>
  {/if}
  {/if}
</main>

<style>
  header {
    padding: 1rem var(--gutter) 0.75rem;
    border-bottom: 3px solid var(--accent);
    background: var(--surface);
  }
  header h1 { margin: 0; font-size: 1.6rem; letter-spacing: -0.01em; }
  header p { margin: 0.1rem 0 0; color: var(--muted); }
  main {
    max-width: 52rem;
    margin: 0 auto;
    padding: 0 var(--gutter) 3rem;
  }
  section { margin-top: 1.5rem; }
  .modes { margin-top: 0.75rem; }
  .modes > button { min-height: 3rem; font-size: 1.05rem; }
  .to-designer { width: 100%; margin-top: 0.6rem; min-height: 3rem; }
  h2 {
    margin: 0 0 0.6rem;
    font-size: 0.95rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .error {
    padding: 1rem;
    border: 2px solid var(--danger);
    border-radius: var(--radius);
    background: var(--danger-soft);
  }
  .error strong { color: var(--danger); font-size: 1.1rem; }
  .error p { margin: 0.4rem 0 0; overflow-wrap: anywhere; }
  .error .hint { color: var(--muted); font-size: 0.9rem; }
</style>
