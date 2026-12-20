<script lang="ts" generics="T extends string">
  /**
   * A three-way choice (radio group). Large: a grey groove with a white pill seated in it; the
   * pill slides on the `press` spring and keeps its velocity if the choice changes mid-flight.
   * Small (inside a group card): the chosen option fills with its decision colour, gets a lip and
   * pops. Arrow keys move the selection, like native radios. Reduced motion moves at once.
   * Classic: both sizes have a white thumb that slides on the `SHEET` spring, and the chosen
   * label takes its decision colour.
   */
  import { CLASSIC } from '../../lib/design'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import { SHEET } from '../../lib/spring'
  import { kick, springFor } from '../../lib/motion'
  import { reducedMotion } from '../onboarding/motion.svelte'

  let {
    options,
    value,
    onchange,
    label,
    small = false,
  }: {
    options: { value: T; label: string; tone?: 'unsub' | 'sift' | 'keep' }[]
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
  // Pill position in % of its own width (index * 100).
  const thumb = new SpringValue(0, CLASSIC ? SHEET : springFor('press'))
  let first = true
  $effect(() => {
    thumb.set(index * 100, first || reducedMotion.current)
    first = false
  })
  $effect(() => () => thumb.stop())

  let buttons: HTMLButtonElement[] = $state([])

  function choose(i: number) {
    const next = options[i]!.value
    if (next === value) return
    onchange(next)
    // The chosen colour fill pops (small control only; the large one has its sliding pill).
    const el = buttons[i]
    if (small && el && !CLASSIC) kick('pop', 0.08, (v) => (el.style.transform = `scale(${1 + v})`))
  }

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
    choose(next)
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
  {#if !small || CLASSIC}
    <span class="pill" aria-hidden="true" style:transform="translate3d({thumb.current}%, 0, 0)"
    ></span>
  {/if}
  {#each options as o, i (o.value)}
    <button
      bind:this={buttons[i]}
      type="button"
      role="radio"
      aria-checked={o.value === value}
      tabindex={o.value === value ? 0 : -1}
      class={['opt', o.tone ?? 'sift', o.value === value && 'on']}
      onclick={() => choose(i)}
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
    padding: var(--space-1) var(--space-1) var(--space-1);
    border-radius: var(--radius-lg);
    background: var(--tint);
    isolation: isolate;
  }
  .seg:focus {
    outline: none;
  }
  /* The pill's bottom edge leaves room for its 3px lip. */
  .pill {
    position: absolute;
    z-index: -1;
    top: var(--space-1);
    bottom: calc(var(--space-1) + 3px);
    left: var(--space-1);
    width: calc((100% - var(--space-2)) / var(--n));
    border-radius: var(--radius-md);
    background: var(--raised);
    box-shadow: 0 3px 0 var(--lip);
    will-change: transform;
  }
  .opt {
    min-height: 3rem;
    padding: 0 var(--space-2) var(--space-1);
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
    overflow-wrap: anywhere;
    cursor: pointer;
    user-select: none;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition:
      color var(--dur-fast) var(--ease-out),
      opacity 160ms var(--ease-out),
      scale 160ms var(--ease-out);
  }
  /* `scale`, not `transform`: the small control's pop writes an inline transform. */
  .opt:active {
    scale: 0.97;
    opacity: 0.7;
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .opt:active {
      scale: none;
    }
  }
  .opt.on {
    color: var(--link);
  }
  .opt:focus-visible {
    outline: 3px solid var(--blue);
    outline-offset: -3px;
  }

  /* Small: the chosen option is a colour tile with a 3px lip. */
  .small {
    width: 100%;
    padding: var(--space-1) var(--space-1) calc(var(--space-1) + 3px);
    border-radius: var(--radius-lg);
  }
  .small .opt {
    min-width: 3rem;
    min-height: 2.8125rem;
    padding: 0 var(--space-2) 0;
    font-size: var(--text-sm);
    font-weight: 800;
    will-change: transform;
  }
  .small .opt.on {
    color: var(--on-color);
    background: var(--c);
    box-shadow: 0 3px 0 var(--c-lip);
  }
  .small .opt.unsub {
    --c: var(--red);
    --c-lip: var(--red-lip);
  }
  .small .opt.sift {
    --c: var(--blue);
    --c-lip: var(--blue-lip);
  }
  .small .opt.keep {
    --c: var(--green);
    --c-lip: var(--green-lip);
  }

  /* Classic design */
  :global([data-design='classic']) .pill {
    bottom: var(--space-1);
    border-radius: var(--radius-sm);
    box-shadow:
      var(--shadow),
      0 0 0 1px var(--border);
  }
  :global([data-design='classic']) .opt {
    min-height: 40px;
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    font-size: var(--text-base);
    font-weight: 500;
    letter-spacing: var(--tracking-snug);
    line-height: var(--leading-tight);
  }
  :global([data-design='classic']) .opt:active {
    opacity: 0.6;
  }
  :global([data-design='classic']) .opt:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
  }
  :global([data-design='classic']) .small {
    width: auto;
    padding: var(--space-1);
  }
  :global([data-design='classic']) .small .opt {
    min-width: auto;
    min-height: 40px;
    padding: 0 var(--space-2);
    font-size: var(--text-md);
    font-weight: 500;
    will-change: auto;
  }
  :global([data-design='classic']) .opt.on,
  :global([data-design='classic']) .small .opt.on {
    color: var(--fg);
    background: transparent;
    box-shadow: none;
  }
  :global([data-design='classic']) .seg .opt.on.unsub {
    color: var(--unsub);
  }
  :global([data-design='classic']) .seg .opt.on.keep {
    color: var(--keep);
  }
</style>
