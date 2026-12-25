<script lang="ts">
  import { tick } from 'svelte'
  import { ease, reduced } from '$lib/motion'
  import { buildRollCells, createRoller, ROLL_REPEAT } from '$lib/roll'
  import type { RollCell } from '$lib/roll'
  import type { SpringName } from '$lib/spring'

  /**
   * A number whose digits roll vertically (docs/DESIGN.md "숫자"). Each digit is a column of 0–9
   * repeated three times that slides on the `count` spring (or `pop` for a tally change). Going up
   * rolls up, going down rolls down. Commas, dots and units stay still. With `from`, the number
   * counts up from there when it first appears. Under reduced motion the new number just fades in.
   */
  let {
    value,
    from,
    format = (n: number) => String(n),
    spring = 'count',
    class: className = '',
  }: {
    value: number
    /** Start here on mount and count up to `value` (usually 0). */
    from?: number
    format?: (n: number) => string
    spring?: SpringName
    class?: string
  } = $props()

  const DIGITS = Array.from({ length: ROLL_REPEAT * 10 }, (_, n) => n % 10)

  // svelte-ignore state_referenced_locally
  let cells = $state<RollCell[]>(buildRollCells(format(from ?? value)))
  // svelte-ignore state_referenced_locally
  let text = $state(format(value))
  let root = $state<HTMLElement>()
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

  const roller = createRoller({
    // svelte-ignore state_referenced_locally
    initial: from ?? value,
    format: (n) => format(n),
    reduced,
    getCells: () => cells,
    setCells: (next) => (cells = next),
    setText: (next) => (text = next),
    onReducedChange: () => root?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 150 }),
    waitTick: tick,
    waitFrame: frame,
  })

  let first = true
  $effect(() => {
    const v = value
    if (first) {
      first = false
      if (from !== undefined && from !== v) void roller.roll(v, true)
    } else {
      void roller.roll(v, false)
    }
    return () => roller.cancel()
  })

  const easing = $derived(ease(spring))
</script>

<span bind:this={root} class={['roll', className]}>
  <span class="vis" aria-hidden="true">
    {#each cells as c, i (i)}
      {#if c.digit}
        <span class="col">
          <span
            class="strip"
            style:transform="translateY(calc({-c.idx} * 1.15em))"
            style:transition={c.animate
              ? `transform ${easing.duration}ms ${easing.easing}`
              : 'none'}
          >
            {#each DIGITS as d, n (n)}<span>{d}</span>{/each}
          </span>
        </span>
      {:else}
        <span>{c.ch}</span>
      {/if}
    {/each}
  </span>
  <span class="sr-only">{text}</span>
</span>

<style>
  .roll {
    display: inline-flex;
    vertical-align: baseline;
    font-variant-numeric: tabular-nums;
  }
  .vis {
    display: inline-flex;
    height: 1.15em;
    line-height: var(--leading-tight);
    overflow: hidden;
    vertical-align: -0.075em;
  }
  .col {
    display: inline-block;
    height: 1.15em;
  }
  .strip {
    display: flex;
    flex-direction: column;
    will-change: transform;
  }
  .strip > span {
    display: block;
    height: 1.15em;
    text-align: center;
  }
</style>
