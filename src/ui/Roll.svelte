<script lang="ts">
  import { tick } from 'svelte'
  import { ease, reduced } from '$lib/motion'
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

  const REPEAT = 3
  const DIGITS = Array.from({ length: REPEAT * 10 }, (_, n) => n % 10)
  type Cell = { ch: string; digit: boolean; idx: number; animate: boolean }

  const initial = (n: number): Cell[] => build(format(n))
  function build(text: string): Cell[] {
    return [...text].map((ch) => ({
      ch,
      digit: ch >= '0' && ch <= '9',
      idx: ch >= '0' && ch <= '9' ? Number(ch) : 0,
      animate: false,
    }))
  }

  // svelte-ignore state_referenced_locally
  let cells = $state<Cell[]>(initial(from ?? value))
  // svelte-ignore state_referenced_locally
  let shown = from ?? value
  // svelte-ignore state_referenced_locally
  let text = $state(format(value))
  let root = $state<HTMLElement>()
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

  const shape = (t: string) => t.replace(/[0-9]/g, '0')

  async function roll(next: number, counting: boolean) {
    const label = format(next)
    text = label
    if (reduced()) {
      const changed = next !== shown
      shown = next
      cells = build(label)
      if (changed) root?.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 150 })
      return
    }
    const up = next >= shown
    const startText = format(shown)
    if (counting || shape(startText) !== shape(label)) {
      cells = build(startText.length === label.length ? startText : shape(label))
      await tick()
      await frame()
    }
    shown = next
    const targets = [...label].filter((ch) => ch >= '0' && ch <= '9').map(Number)
    const digits = cells.filter((c) => c.digit)
    // Normalise the start position first (no animation) so there is room to roll the right way.
    let wrapped = false
    digits.forEach((c) => {
      if (up && c.idx >= 10) {
        c.idx %= 10
        c.animate = false
        wrapped = true
      } else if (!up && c.idx < 10) {
        c.idx += 10 * (REPEAT - 1)
        c.animate = false
        wrapped = true
      }
    })
    if (wrapped) {
      await tick()
      await frame()
    }
    digits.forEach((c, i) => {
      const d = targets[i]
      if (d === undefined) return
      // The leftmost digit moves least; each place to the right spins one more turn (at most two).
      const extra = counting ? Math.min(2, i) : 0
      let to = up ? c.idx + ((d - c.idx + 10) % 10) + extra * 10 : c.idx - ((c.idx - d + 10) % 10)
      to = Math.max(0, Math.min(REPEAT * 10 - 1, to))
      if (to !== c.idx) {
        c.idx = to
        c.animate = true
      }
    })
  }

  let first = true
  $effect(() => {
    const v = value
    if (first) {
      first = false
      if (from !== undefined && from !== v) roll(v, true)
      return
    }
    roll(v, false)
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
