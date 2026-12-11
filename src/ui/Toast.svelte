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
    padding: 0 1rem;
    pointer-events: none;
    z-index: 50;
  }
  .toast {
    margin: 0;
    max-width: 32rem;
    padding: 0.8rem 1.25rem;
    border-radius: 14px;
    background: var(--fg);
    color: var(--bg);
    font-weight: 600;
    box-shadow: var(--shadow);
  }
</style>
