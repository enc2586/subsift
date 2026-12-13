<script lang="ts">
  import { Input } from '$ui/primitives/input'

  type Props = {
    title: string
    sub: string
    value: number
    min: number
    max: number
    step?: number
    disabled?: boolean
  }

  let { title, sub, value = $bindable(), min, max, step = 1, disabled = false }: Props = $props()

  let editing = $state(false)
  let field = $state<HTMLInputElement | null>(null)

  $effect(() => {
    if (editing) field?.select()
  })

  function done() {
    editing = false
  }
</script>

<div class="field">
  <span class="text">
    <span>{title}</span>
    <span class="text-sm leading-snug text-muted-foreground">{sub}</span>
  </span>
  {#if editing}
    <Input
      bind:ref={field}
      type="number"
      class="w-24 text-right tabular-nums"
      inputmode="numeric"
      {min}
      {max}
      aria-label={sub}
      bind:value
      onblur={done}
      onkeydown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          done()
        } else if (e.key === 'Escape') done()
      }}
    />
  {:else}
    <button
      type="button"
      class="number tabular-nums"
      {disabled}
      aria-label={sub}
      onclick={() => (editing = true)}
    >
      {value}
    </button>
  {/if}
  <input class="slider" type="range" {min} {max} {step} {disabled} aria-label={sub} bind:value />
</div>

<style>
  .field {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-3);
    width: 100%;
  }
  .text {
    display: flex;
    flex: 1 1 9rem;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
    padding-block: var(--space-1);
    line-height: var(--leading-snug);
  }
  /* Tap the value to type it. A 40px box like the other controls, with a 48px hit area. */
  .number {
    position: relative;
    min-width: 4.5rem;
    min-height: 2.5rem;
    padding-inline: var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--fg);
    font-weight: 550;
    text-align: right;
    cursor: text;
  }
  .number::after {
    content: '';
    position: absolute;
    inset: 50% auto auto 50%;
    width: 100%;
    height: 100%;
    min-height: 3rem;
    translate: -50% -50%;
  }
  .number:active {
    background: var(--surface-2);
  }
  .number:disabled {
    opacity: 0.45;
  }
  .slider {
    flex: 1 0 100%;
    height: 2rem;
    margin: 0 0 var(--space-half);
    accent-color: var(--primary);
    cursor: pointer;
  }
</style>
