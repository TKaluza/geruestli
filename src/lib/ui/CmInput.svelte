<script lang="ts">
  /**
   * Compact numeric input for the designer. Commits on blur / Enter only (no re-solve per keystroke).
   * Accepts a decimal comma. Empty input commits null when `allowEmpty`, otherwise reverts.
   */
  interface Props {
    id?: string;
    label: string;
    value: number | null;
    unit?: string;
    placeholder?: string;
    min?: number;
    max?: number;
    allowEmpty?: boolean;
    decimals?: boolean;
    signed?: boolean;
    big?: boolean;
    onchange: (value: number | null) => void;
    onenter?: () => void;
  }
  let {
    id,
    label,
    value,
    unit = 'cm',
    placeholder = '',
    min = 0,
    max = Infinity,
    allowEmpty = false,
    decimals = false,
    signed = false,
    big = false,
    onchange,
    onenter,
  }: Props = $props();

  let text = $state('');
  let focused = $state(false);

  const show = (v: number | null) => (v == null ? '' : String(Math.round(v * 10) / 10));

  $effect(() => {
    if (!focused) text = show(value);
  });

  function parse(s: string): number | null {
    const clean = s.trim().replace(',', '.').replace(/[^0-9.\-]/g, '');
    if (clean === '' || clean === '-') return null;
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  }

  function commit() {
    focused = false;
    const n = parse(text);
    if (n === null) {
      if (allowEmpty && value !== null) onchange(null);
      text = allowEmpty ? '' : show(value);
      return;
    }
    let v = decimals ? Math.round(n * 10) / 10 : Math.round(n);
    v = Math.min(max, Math.max(min, v));
    if (v !== value) onchange(v);
    text = show(v);
  }
</script>

<span class="wrap" class:big>
  <input
    {id}
    type="text"
    inputmode={decimals || signed ? 'decimal' : 'numeric'}
    autocomplete="off"
    aria-label={label}
    {placeholder}
    bind:value={text}
    onfocus={() => (focused = true)}
    onblur={commit}
    onkeydown={(e) => {
      if (e.key === 'Enter') {
        (e.currentTarget as HTMLInputElement).blur();
        onenter?.();
      }
    }}
  />
  {#if unit}<span class="unit">{unit}</span>{/if}
</span>

<style>
  .wrap {
    display: flex;
    align-items: center;
    min-width: 0;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--input-bg);
    overflow: hidden;
  }
  .wrap:focus-within { border-color: var(--accent); }
  input {
    flex: 1;
    min-width: 0;
    width: 100%;
    min-height: 2.75rem;
    padding: 0 0.5rem;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: 1.1rem;
    font-variant-numeric: tabular-nums;
    outline: none;
  }
  .big input { min-height: 3rem; font-size: 1.3rem; }
  input::placeholder { color: var(--muted); opacity: 0.7; }
  .unit { padding: 0 0.5rem 0 0.1rem; color: var(--muted); font-weight: 600; font-size: 0.95rem; }
</style>
