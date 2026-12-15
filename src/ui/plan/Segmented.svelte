<script lang="ts" generics="T extends string">
  /**
   * A segmented control (radio group). The selected thumb slides on a spring and keeps its
   * velocity when the choice changes again mid-flight; reduced motion moves it at once.
   * Arrow keys move the selection, like native radios.
   */
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { SHEET } from '../../lib/spring'
  import { reducedMotion } from '../onboarding/motion.svelte'

  let {
    options,
    value,
    onchange,
    label,
    small = false,
  }: {
    options: { value: T; label: string; tone?: 'unsub' | 'keep' }[]
    value: T
    onchange: (v: T) => void
    /** Accessible name of the group. */
    label: string
    small?: boolean
  } = $props()

  const index = $derived(
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  )
  // Thumb position in % of its own width (index * 100).
  const thumb = new SpringValue(0, SHEET)
  let first = true
  $effect(() => {
    thumb.set(index * 100, first || reducedMotion.current)
    first = false
  })
  $effect(() => () => thumb.stop())

  let buttons: HTMLButtonElement[] = $state([])

  function onkeydown(e: KeyboardEvent) {
    const step =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? -1
          : 0
    if (!step) return
    e.preventDefault()
    const next = (index + step + options.length) % options.length
    onchange(options[next]!.value)
    buttons[next]?.focus()
  }
</script>

<div
  class="seg"
  class:small
  role="radiogroup"
  aria-label={label}
  style:--n={options.length}
  tabindex="-1"
  {onkeydown}
>
  <span class="thumb" aria-hidden="true" style:transform="translate3d({thumb.current}%, 0, 0)"
  ></span>
  {#each options as o, i (o.value)}
    <button
      bind:this={buttons[i]}
      type="button"
      role="radio"
      aria-checked={o.value === value}
      tabindex={o.value === value ? 0 : -1}
      class={['opt', o.tone, o.value === value && 'on']}
      onclick={() => onchange(o.value)}
    >
      {o.label}
    </button>
  {/each}
</div>

<style>
  .seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    padding: var(--space-1);
    border-radius: var(--radius-lg);
    background: var(--surface-2);
    isolation: isolate;
  }
  .seg:focus {
    outline: none;
  }
  .thumb {
    position: absolute;
    z-index: -1;
    top: 0.25rem;
    bottom: 0.25rem;
    left: 0.25rem;
    width: calc((100% - 0.5rem) / var(--n));
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow:
      var(--shadow),
      0 0 0 1px var(--border);
    will-change: transform;
  }
  .opt {
    min-height: 40px;
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: var(--text-base);
    font-weight: 500;
    letter-spacing: var(--tracking-snug);
    overflow-wrap: anywhere;
    line-height: var(--leading-tight);
    cursor: pointer;
    user-select: none;
    transition: color var(--dur-fast) var(--ease-out);
  }
  .opt.on {
    color: var(--fg);
  }
  .opt.on.unsub {
    color: var(--unsub);
  }
  .opt.on.keep {
    color: var(--keep);
  }
  .opt:active {
    opacity: 0.6;
    transition: none;
  }
  .opt:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
  }
  .small .opt {
    font-size: var(--text-md);
  }
</style>
