<script lang="ts">
  let { message, onclear }: { message: string; onclear: () => void } = $props()

  $effect(() => {
    if (!message) return
    const t = setTimeout(onclear, 5000)
    return () => clearTimeout(t)
  })
</script>

<div class="toast-region" role="status" aria-live="polite">
  {#if message}<p class="toast">{message}</p>{/if}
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
    font-weight: 550;
    box-shadow: var(--shadow-lg);
    animation: toast-in var(--dur) var(--ease-out);
  }
  @keyframes toast-in {
    from {
      opacity: 0;
      transform: translateY(0.75rem);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast {
      animation-name: toast-fade;
    }
    @keyframes toast-fade {
      from {
        opacity: 0;
      }
    }
  }
</style>
