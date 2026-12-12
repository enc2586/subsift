<script lang="ts">
  /**
   * Page header. A root screen shows the app mark and a large title; a child screen adds a
   * back button (top-left, always the way out) in a translucent bar that stays on top.
   */
  let {
    title,
    subtitle = '',
    back,
    backLabel = '뒤로',
  }: {
    title: string
    subtitle?: string
    back?: () => void
    backLabel?: string
  } = $props()
</script>

{#if back}
  <div class="bar material">
    <button class="back" type="button" onclick={back}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path
          d="M12.5 4.5 7 10l5.5 5.5"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      {backLabel}
    </button>
  </div>
{/if}
<header class:child={!!back}>
  {#if !back}<img src="/favicon.svg" alt="" width="28" height="28" />{/if}
  <div>
    <h1>{title}</h1>
    {#if subtitle}<p class="muted">{subtitle}</p>{/if}
  </div>
</header>

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 10;
    /* Full-bleed: the material spans the viewport while the button stays on the content edge */
    margin: calc(-1 * max(1rem, env(safe-area-inset-top))) calc(50% - 50vw) -0.75rem;
    padding: max(0.25rem, env(safe-area-inset-top)) calc(50vw - 50% + 0.5rem) 0.25rem;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
    min-height: 48px;
    padding: 0 0.75rem 0 0.25rem;
    border-radius: 10px;
    color: var(--accent);
    font-size: 1rem;
    font-weight: 500;
  }
  .back:active {
    opacity: 0.55;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0.25rem 0;
  }
  header.child {
    padding-top: 0;
  }
  img {
    border-radius: 7px;
    flex: none;
  }
  p {
    margin-top: 0.125rem;
    font-size: 0.9375rem;
  }
</style>
