<script lang="ts">
  /**
   * Page header. A root screen shows the app mark and a large title; a child screen adds a
   * back button (top-left, always the way out) in a translucent bar that stays on top.
   */
  import Icon from './Icon.svelte'
  import { t } from '../lib/i18n.svelte'
  let {
    title,
    subtitle = '',
    back,
    backLabel,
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
      <Icon name="chevron-left" />
      {backLabel ?? t('common.back')}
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
    margin: calc(-1 * max(1rem, env(safe-area-inset-top))) calc(50% - 50vw)
      calc(var(--space-3) * -1);
    padding: max(0.25rem, env(safe-area-inset-top)) calc(50vw - 50% + 0.5rem) var(--space-1);
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-half);
    min-height: 48px;
    padding: 0 var(--space-3) 0 var(--space-1);
    border-radius: var(--radius-md);
    color: var(--accent);
    font-size: var(--text-base);
    font-weight: 500;
  }
  .back:active {
    opacity: 0.55;
  }
  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-1) 0;
  }
  header.child {
    padding-top: 0;
  }
  img {
    border-radius: var(--radius-xs);
    flex: none;
  }
  p {
    margin-top: var(--space-half);
    font-size: var(--text-base);
  }
</style>
