<script lang="ts">
  /**
   * A single burst of confetti for the run that clears every pick. Pieces shoot up from the
   * illustration, spread, and fall out of the dialog with a tumble; nothing repeats. Only
   * transform and opacity move (CSS keyframes: each piece's horizontal drift and its rise-then-fall
   * run on two nested elements so the path curves). Colours are the A palette (blue, yellow, grape, orange, green); classic uses its own tokens.
   * Decorative (aria-hidden, no pointer events); reduced motion shows nothing.
   */
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { CLASSIC } from '../../lib/design'

  const COUNT = 44
  const COLORS = CLASSIC
    ? ['var(--keep)', 'var(--accent)', 'var(--short)', 'var(--fg)']
    : ['var(--blue)', 'var(--yellow)', 'var(--grape)', 'var(--orange)', 'var(--green)']

  /** Made once per mount: the burst is never the same twice, and never changes mid-flight. */
  const pieces = Array.from({ length: COUNT }, (_, i) => {
    const r = Math.random
    const side = i % 2 === 0 ? -1 : 1
    return {
      dx: `${(side * (2 + r() * 12)).toFixed(2)}rem`,
      rise: `${(-(3 + r() * 4)).toFixed(2)}rem`,
      fall: `${(10 + r() * 8).toFixed(2)}rem`,
      spin: `${Math.round((r() < 0.5 ? -1 : 1) * (360 + r() * 540))}deg`,
      delay: `${200 + Math.round(r() * 150)}ms`,
      dur: `${Math.round(1700 + r() * 800)}ms`,
      color: COLORS[Math.floor(i / 2) % COLORS.length],
      shape: i % 3 === 0 ? 'dot' : 'strip',
    }
  })
</script>

{#if !reducedMotion.current}
  <div class="confetti" aria-hidden="true">
    {#each pieces as p, i (i)}
      <span class="drift" style:--dx={p.dx} style:--delay={p.delay} style:--dur={p.dur}>
        <span
          class="piece {p.shape}"
          style:--rise={p.rise}
          style:--fall={p.fall}
          style:--spin={p.spin}
          style:background={p.color}
        ></span>
      </span>
    {/each}
  </div>
{/if}

<style>
  .confetti {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 1;
  }
  /* Every piece starts at the illustration's head. */
  .drift {
    position: absolute;
    top: 5rem;
    left: 50%;
    animation: drift var(--dur) cubic-bezier(0.2, 0.7, 0.3, 1) var(--delay) both;
  }
  .piece {
    display: block;
    width: 0.5rem;
    height: 0.25rem;
    border-radius: var(--radius-2xs);
    opacity: 0;
    animation: arc var(--dur) linear var(--delay) both;
  }
  .piece.dot {
    width: 0.375rem;
    height: 0.375rem;
    border-radius: 50%;
  }
  @keyframes drift {
    from {
      transform: translateX(0);
    }
    to {
      transform: translateX(var(--dx));
    }
  }
  /* Up fast and slowing (ease-out), then falling faster (ease-in), fading out at the end. */
  @keyframes arc {
    0% {
      opacity: 1;
      transform: translateY(0) rotate(0);
      animation-timing-function: cubic-bezier(0.2, 0.6, 0.4, 1);
    }
    28% {
      transform: translateY(var(--rise)) rotate(calc(var(--spin) * 0.3));
      animation-timing-function: cubic-bezier(0.5, 0, 0.9, 0.6);
    }
    80% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translateY(var(--fall)) rotate(var(--spin));
    }
  }
</style>
