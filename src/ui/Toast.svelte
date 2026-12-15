<script lang="ts">
  import { fade } from 'svelte/transition'
  import { play } from '../lib/motion'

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
</script>

<div class="toast-region" role="status" aria-live="polite">
  {#if message}<p class="toast" {@attach arrive} out:fade={{ duration: 120 }}>{message}</p>{/if}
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
</style>
