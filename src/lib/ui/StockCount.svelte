<script lang="ts">
  /** Stock count of one part: integer input (>= 0) plus an "∞ unbegrenzt" toggle (null). */
  interface Props {
    id: string;
    label: string;
    /** Visible label, e.g. "307 cm". */
    title: string;
    swatch?: string;
    /** Small muted second line, e.g. article number. */
    sub?: string;
    count: number | null;
    onchange: (count: number | null) => void;
  }
  let { id, label, title, swatch, sub, count, onchange }: Props = $props();

  let text = $state('');
  let focused = $state(false);
  let input = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (!focused) text = count === null ? '' : String(count);
  });

  function parse(s: string): number | null {
    const t = s.replace(/[^0-9]/g, '');
    if (t === '') return null;
    const n = Number.parseInt(t, 10);
    return Number.isFinite(n) ? Math.min(n, 99999) : null;
  }

  function handleInput() {
    const n = parse(text);
    if (n !== null && n !== count) onchange(n);
  }

  function commit() {
    focused = false;
    const n = parse(text);
    if (n === null) {
      text = count === null ? '' : String(count);
      return;
    }
    if (n !== count) onchange(n);
    text = String(n);
  }

  function toggleUnlimited() {
    if (count === null) {
      onchange(0);
      requestAnimationFrame(() => input?.focus());
    } else {
      onchange(null);
    }
  }
</script>

<div class="row" class:unlimited={count === null}>
  <label class="name" for={id}>
    {#if swatch}<span class="swatch" style:background={swatch}></span>{/if}
    {title}
    {#if sub}<span class="subl">{sub}</span>{/if}
  </label>
  <input
    bind:this={input}
    {id}
    type="text"
    inputmode="numeric"
    pattern="[0-9]*"
    autocomplete="off"
    aria-label={`Bestand ${label}`}
    placeholder={count === null ? '∞' : '0'}
    disabled={count === null}
    bind:value={text}
    onfocus={() => (focused = true)}
    oninput={handleInput}
    onblur={commit}
    onkeydown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
  />
  <button
    type="button"
    class="inf"
    aria-pressed={count === null}
    aria-label={`${label} unbegrenzt`}
    onclick={toggleUnlimited}
  ><span aria-hidden="true">∞</span> unbegrenzt</button>
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: minmax(4.5rem, 1fr) minmax(4.5rem, 6rem) auto;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0;
    border-bottom: 1px solid var(--border);
  }
  .row:last-child { border-bottom: 0; }
  .name {
    min-width: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    overflow-wrap: break-word;
    hyphens: auto;
  }
  .subl {
    display: block;
    font-weight: 400;
    font-size: 0.78rem;
    color: var(--muted);
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .swatch {
    display: inline-block;
    width: 0.9rem;
    height: 0.9rem;
    margin-right: 0.35rem;
    border-radius: 2px;
    vertical-align: -0.1rem;
  }
  input {
    width: 100%;
    min-width: 0;
    min-height: 3rem;
    padding: 0 0.6rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--input-bg);
    color: var(--text);
    font: inherit;
    font-size: 1.25rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  input:focus { border-color: var(--accent); outline: none; }
  input:disabled { opacity: 1; background: var(--bg); color: var(--muted); }
  input:disabled::placeholder { color: var(--muted); font-size: 1.4rem; }
  .inf {
    min-height: 3rem;
    padding: 0 0.6rem;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--muted);
    font: inherit;
    font-size: 0.92rem;
    font-weight: 600;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
  }
  .inf span { font-size: 1.2rem; line-height: 1; vertical-align: -0.05rem; }
  .inf[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-soft); color: var(--text); }
</style>
