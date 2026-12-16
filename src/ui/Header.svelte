<script lang="ts">
  /**
   * Page header. A root screen shows the app mark and a Jua title; a child screen adds a back
   * button (top-left, always the way out): a small white button with a 3px lip, in a translucent
   * bar that stays on top. Classic: a plain blue text button and a smaller mark and title.
   */
  import Icon from './Icon.svelte'
  import { CLASSIC } from '../lib/design'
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
    <button class="back" type="button" data-press={CLASSIC ? undefined : 'sm'} onclick={back}>
      <Icon name="chevron-left" />
      {backLabel ?? t('common.back')}
    </button>
  </div>
{/if}
<header class:child={!!back}>
  {#if !back}<img
      src="/favicon.svg"
      alt=""
      width={CLASSIC ? 28 : 32}
      height={CLASSIC ? 28 : 32}
    />{/if}
  <div>
    <h1 class={CLASSIC ? undefined : 'font-display text-30 leading-snug'}>{title}</h1>
    {#if subtitle}<p class="muted">{subtitle}</p>{/if}
  </div>
</header>

<style>
  .bar {
    position: sticky;
    top: 0;
    z-index: 10;
    /* Full-bleed: the material spans the viewport while the button stays on the content edge */
    margin: calc(-1 * max(1.25rem, env(safe-area-inset-top))) calc(50% - 50vw)
      calc(var(--space-2) * -1);
    padding: max(var(--space-2), env(safe-area-inset-top)) calc(50vw - 50% + 1.25rem) var(--space-2);
  }
  .back {
    --lip-c: var(--lip);
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 48px;
    padding: 0 var(--space-4) 0 var(--space-3);
    border: 2px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--ink);
    font-size: var(--text-md);
    font-weight: 700;
    line-height: var(--leading-compact);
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
    border-radius: var(--radius-md);
    flex: none;
  }
  p {
    margin-top: var(--space-1);
    font-size: var(--text-sm);
    line-height: var(--leading-compact);
  }

  /* Classic design */
  :global([data-design='classic']) .bar {
    margin: calc(-1 * max(1rem, env(safe-area-inset-top))) calc(50% - 50vw)
      calc(var(--space-3) * -1);
    padding: max(0.25rem, env(safe-area-inset-top)) calc(50vw - 50% + 0.5rem) var(--space-1);
  }
  :global([data-design='classic']) .back {
    gap: var(--space-half);
    padding: 0 var(--space-3) 0 var(--space-1);
    border: 0;
    background: none;
    color: var(--accent);
    font-size: var(--text-base);
    font-weight: 500;
    line-height: inherit;
  }
  :global([data-design='classic']) .back:active {
    opacity: 0.55;
  }
  :global([data-design='classic']) img {
    border-radius: var(--radius-xs);
  }
  :global([data-design='classic']) p {
    margin-top: var(--space-half);
    font-size: var(--text-base);
    line-height: inherit;
  }
</style>
