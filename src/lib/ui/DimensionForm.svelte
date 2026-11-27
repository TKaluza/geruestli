<script lang="ts">
  import type { Cm, ShapeTemplate } from '../domain/types';
  import NumberField from './NumberField.svelte';

  interface Props {
    template: ShapeTemplate;
    values: Record<string, Cm>;
    onchange: (key: string, value: Cm) => void;
  }
  let { template, values, onchange }: Props = $props();
</script>

<div class="grid">
  {#each template.params as p (template.id + p.key)}
    <NumberField
      id={`dim-${p.key}`}
      label={p.label}
      value={values[p.key] ?? p.default}
      min={p.min}
      onchange={(v) => onchange(p.key, v)}
    />
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
  }
</style>
