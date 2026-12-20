<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { fade, fly } from 'svelte/transition'
  import type { TransitionConfig } from 'svelte/transition'
  import { CLASSIC } from '../lib/design'
  import { play } from '../lib/motion'
  import { reducedMotion } from './onboarding/motion.svelte'

  let { message, onclear }: { message: string; onclear: () => void } = $props()

  $effect(() => {
    if (!message) return
    const t = setTimeout(onclear, 5000)
    return () => clearTimeout(t)
  })

  /** Comes up from below on the `pop` spring (reduced motion: a plain fade). */
  function arrive(node: Element) {
    play(
      node,
      [
        { opacity: 0, transform: 'translateY(16px) scale(0.96)' },
        { opacity: 1, transform: 'none' },
      ],
      'pop',
    )
  }

  /** Leaves downward, the way it came; reduced motion only fades. */
  function leave(node: Element): TransitionConfig {
    return reducedMotion.current
      ? fade(node, { duration: 120 })
      : fly(node, { y: 8, duration: 150, easing: cubicOut })
  }

  /** Classic: rises in from below and leaves the way it came; reduced motion only fades. */
  function rise(node: Element): TransitionConfig {
    return reducedMotion.current
      ? fade(node, { duration: 120 })
      : fly(node, { y: 12, duration: 220, easing: cubicOut })
  }
</script>

<div class="toast-region" role="status" aria-live="polite">
  {#if message}
    {#if CLASSIC}
      <p class="toast" transition:rise>{message}</p>
    {:else}
      <p class="toast" {@attach arrive} out:leave>{message}</p>
    {/if}
  {/if}
</div>

<style>
  .toast-region {
    position: fixed;
    left: 0;
    right: 0;
    bottom: max(1rem, env(safe-area-inset-bottom));
    display: flex;
    justify-content: center;
    padding: 0 var(--space-4);
    pointer-events: none;
    z-index: 50;
  }
  /* A floating surface: raised, a 2px line, the one blurred shadow (dark: one step lighter). */
  .toast {
    margin: 0;
    max-width: 32rem;
    padding: var(--space-4) var(--space-5);
    border: 2px solid var(--line);
    border-radius: var(--radius-xl);
    background: var(--float);
    color: var(--ink);
    font-size: var(--text-base);
    font-weight: 700;
    line-height: var(--leading-compact);
    box-shadow: var(--shadow-float);
  }

  /* Classic design: a dark pill in the primary colour */
  :global([data-design='classic']) .toast {
    padding: var(--space-3) var(--space-4);
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--primary);
    color: var(--primary-fg);
    font-weight: 500;
    line-height: inherit;
    box-shadow: var(--shadow-lg);
  }
</style>
