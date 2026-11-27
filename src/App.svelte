<script lang="ts">
  import type { Cm, Outline, PackingItem, Plan, ScaffoldConfig, ShapeTemplate } from './lib/domain/types';
  import { DEFAULT_CONFIG, SYSTEMS, buildPlan, packingList, templates } from './lib/engine/index';
  import { errorMessage } from './lib/ui/format';
  import ShapePicker from './lib/ui/ShapePicker.svelte';
  import DimensionForm from './lib/ui/DimensionForm.svelte';
  import SystemConfig from './lib/ui/SystemConfig.svelte';
  import Sketch from './lib/ui/Sketch.svelte';
  import WallResults from './lib/ui/WallResults.svelte';
  import PackingList from './lib/ui/PackingList.svelte';

  function defaults(t: ShapeTemplate): Record<string, Cm> {
    return Object.fromEntries(t.params.map((p) => [p.key, p.default]));
  }

  // ---- State ----
  let templateId = $state(templates[0]?.id ?? '');
  /** Entered values per template id, so switching shapes keeps earlier input. */
  let valuesByTemplate = $state<Record<string, Record<string, Cm>>>(
    Object.fromEntries(templates.map((t) => [t.id, defaults(t)])),
  );
  let config = $state<ScaffoldConfig>({ ...DEFAULT_CONFIG });
  /** User-selected solution index per wall id. */
  let selections = $state<Record<string, number>>({});

  // ---- Derived ----
  const template = $derived(templates.find((t) => t.id === templateId));
  const values = $derived(template ? (valuesByTemplate[template.id] ?? defaults(template)) : {});
  const system = $derived(SYSTEMS.find((s) => s.id === config.systemId) ?? SYSTEMS[0]);

  type Result =
    | { ok: true; outline: Outline; plan: Plan; packing: PackingItem[] }
    | { ok: false; error: string };

  /** Plan from (template, values, config); engine errors become a message instead of a blank page. */
  const basePlan = $derived.by((): { ok: true; outline: Outline; plan: Plan } | { ok: false; error: string } => {
    if (!template) return { ok: false, error: 'Keine Grundformen verfügbar.' };
    if (!system) return { ok: false, error: 'Kein Gerüstsystem verfügbar.' };
    try {
      const outline = template.build({ ...values });
      const plan = buildPlan(outline, system, { ...config });
      return { ok: true, outline, plan };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  /** Applies the user's selections (where still valid) and computes the packing list. */
  const result = $derived.by((): Result => {
    if (!basePlan.ok) return basePlan;
    const plan: Plan = {
      walls: basePlan.plan.walls.map((wp) => {
        const sel = selections[wp.wall.id];
        const valid = sel !== undefined && sel >= 0 && sel < wp.solutions.length;
        return { ...wp, selected: valid ? sel : sel === undefined ? wp.selected : 0 };
      }),
    };
    try {
      return { ok: true, outline: basePlan.outline, plan, packing: packingList(plan, { ...config }) };
    } catch (e) {
      return { ok: false, error: errorMessage(e) };
    }
  });

  // ---- Actions ----
  function selectTemplate(id: string) {
    if (id === templateId) return;
    templateId = id;
    selections = {}; // walls of another shape are different walls
  }

  function setValue(key: string, v: Cm) {
    if (!template) return;
    valuesByTemplate[template.id] = { ...values, [key]: v };
  }

  function selectSolution(wallId: string, index: number) {
    selections[wallId] = index;
  }
</script>

<header>
  <h1>Rüstli-Rechner</h1>
  <p>Gerüstfelder für einfache Grundrisse</p>
</header>

<main>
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
    <SystemConfig systems={SYSTEMS} {config} onchange={(c) => (config = c)} />
  </section>

  {#if result.ok}
    <section>
      <h2>Skizze</h2>
      <Sketch outline={result.outline} plan={result.plan} {config} />
    </section>

    <section>
      <h2>Wände</h2>
      <WallResults plan={result.plan} onselect={selectSolution} />
    </section>

    <section>
      <h2>Packliste</h2>
      <PackingList items={result.packing} />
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
