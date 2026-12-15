<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { fade, fly } from 'svelte/transition'
  import type { TransitionConfig } from 'svelte/transition'
  import { reducedMotion } from './onboarding/motion.svelte'

  let { message, onclear }: { message: string; onclear: () => void } = $props()

  $effect(() => {
    if (!message) return
    const t = setTimeout(onclear, 5000)
    return () => clearTimeout(t)
  })

  /** Rises in from below and leaves the way it came; reduced motion only fades. */
  function rise(node: Element): TransitionConfig {
    return reducedMotion.current
      ? fade(node, { duration: 120 })
      : fly(node, { y: 12, duration: 220, easing: cubicOut })
  }
</script>

<div class="toast-region" role="status" aria-live="polite">
  {#if message}<p class="toast" transition:rise>{message}</p>{/if}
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
  .toast {
    margin: 0;
    max-width: 32rem;
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    background: var(--primary);
    color: var(--primary-fg);
    font-size: var(--text-base);
    font-weight: 500;
    box-shadow: var(--shadow-lg);
  }
</style>
