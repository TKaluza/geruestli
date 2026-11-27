<script lang="ts">
  /**
   * Integer cm input. Commits values >= min while typing; on blur/change it clamps to [min, max]
   * and rewrites the field so it always shows the committed value.
   */
  interface Props {
    id: string;
    label: string;
    value: number;
    min?: number;
    max?: number;
    unit?: string;
    onchange: (value: number) => void;
  }
  let { id, label, value, min = 0, max = Infinity, unit = 'cm', onchange }: Props = $props();

  let text = $state('');
  let focused = $state(false);

  // Mirror the committed value into the field whenever it is not being edited.
  $effect(() => {
    if (!focused) text = String(value);
  });

  function parse(s: string): number | null {
    const n = Number.parseInt(s.replace(/[^0-9-]/g, ''), 10);
    return Number.isFinite(n) ? n : null;
  }

  function handleInput() {
    const n = parse(text);
    if (n !== null && n >= min && n <= max && n !== value) onchange(n);
  }

  function commit() {
    focused = false;
    const n = parse(text);
    const clamped = n === null ? value : Math.min(max, Math.max(min, n));
    if (clamped !== value) onchange(clamped);
    text = String(clamped);
  }
</script>

<label class="field" for={id}>
  <span class="label">{label}</span>
  <span class="input-wrap">
    <input
      {id}
      type="text"
      inputmode="numeric"
      pattern="[0-9]*"
      autocomplete="off"
      bind:value={text}
      onfocus={() => (focused = true)}
      oninput={handleInput}
      onblur={commit}
      onkeydown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
    />
    <span class="unit">{unit}</span>
  </span>
  <span class="hint">
    min. {min}{max !== Infinity ? ` · max. ${max}` : ''}
  </span>
</label>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .label { font-weight: 600; }
  .input-wrap {
    display: flex;
    align-items: center;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--input-bg);
    overflow: hidden;
  }
  .input-wrap:focus-within { border-color: var(--accent); }
  input {
    flex: 1;
    min-width: 0;
    min-height: 3rem;
    padding: 0 0.75rem;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 1.25rem;
    font-variant-numeric: tabular-nums;
    outline: none;
  }
  .unit {
    padding: 0 0.75rem;
    color: var(--muted);
    font-weight: 600;
  }
  .hint { font-size: 0.8rem; color: var(--muted); }
</style>
