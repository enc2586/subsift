<script lang="ts">
  /**
   * Unsubscribing by hand on YouTube: no OAuth client, or what the bulk run left (quota, errors).
   * One button opens the next channel; opening one marks it "열어 봤어요" on its own (the app
   * cannot see YouTube, so it never claims more). With bulk unsubscribe, the next run checks the
   * opened ones for free: channels no longer subscribed count as done without a delete.
   * Pressing a channel flips it between 구독 취소 and 유지, like the review list. Classic draws
   * its own row (name over a crossfading mark) instead of ChannelRow.
   */
  import { Button } from '$ui/primitives/button'
  import { onMount } from 'svelte'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { getSettings } from '../../lib/db'
  import { CLASSIC } from '../../lib/design'
  import { buzz } from '../../lib/haptics'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import { safeChannelUrl } from '../../lib/youtube-links'
  import Icon from '../Icon.svelte'
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { leave } from '../result/motion'
  import Avatar from './Avatar.svelte'
  import ChannelRow from './ChannelRow.svelte'

  let {
    channels,
    isUnsub,
    opened,
    onopen,
    ontoggle,
    autoCount = 0,
    bulk = false,
  }: {
    /** Unsub decisions left to do, plus those flipped to 유지 here (deck order). */
    channels: ChannelReport[]
    isUnsub: (id: string) => boolean
    opened: ReadonlySet<string>
    onopen: (id: string) => void
    ontoggle: (id: string) => void
    /** Put in by the sift plan rather than swiped. */
    autoCount?: number
    /** Bulk unsubscribe exists: the next run verifies the opened ones. */
    bulk?: boolean
  } = $props()

  const todo = $derived(channels.filter((c) => isUnsub(c.channelId)))
  const openedCount = $derived(todo.filter((c) => opened.has(c.channelId)).length)
  const next = $derived(todo.find((c) => !opened.has(c.channelId)) ?? null)

  // Classic's own row buzzes here; ChannelRow does it for arcade.
  let haptics = false
  onMount(() => {
    if (CLASSIC) void getSettings().then((s) => (haptics = s.haptics))
  })
  function toggle(id: string) {
    if (haptics) buzz()
    ontoggle(id)
  }
  const move = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
</script>

{#snippet open(ch: ChannelReport, seen: boolean, cls: string)}
  <Button
    variant={seen ? 'ghost' : 'secondary'}
    size="icon"
    class="{cls} {seen ? 'text-muted-foreground' : ''}"
    href={safeChannelUrl(ch.channelId, ch.url)}
    target="_blank"
    rel="noopener noreferrer"
    aria-label={t(seen ? 'manual.reopenLabel' : 'manual.openLabel', { title: ch.title })}
    onclick={() => onopen(ch.channelId)}
  >
    <Icon name="external" size={16} />
  </Button>
{/snippet}

<div class="flex flex-col gap-3">
  <h2 class={CLASSIC ? 'section-title list-head' : 'list-head'}>
    <span>{t('result.listTitle', { n: todo.length })}</span>
    {#if openedCount > 0}
      <span class="tnum">{t('manual.progress', { done: openedCount, total: todo.length })}</span>
    {/if}
  </h2>

  {#if next}
    <Button
      block
      size="lg"
      class="gap-2"
      href={safeChannelUrl(next.channelId, next.url)}
      target="_blank"
      rel="noopener noreferrer"
      onclick={() => onopen(next.channelId)}
    >
      {t('manual.next')}
      <Icon name="external" size={16} />
    </Button>
  {:else if todo.length > 0}
    <p class="note small px-1">
      <Icon name="check" size={16} />
      <span>{bulk ? t('manual.allOpenedBulk') : t('manual.allOpened')}</span>
    </p>
  {/if}

  <p class="muted small px-1">
    {t('picks.hint')}
    {#if autoCount > 0}{t('result.autoNote', { n: autoCount })}{/if}
  </p>

  <ul class={CLASSIC ? 'list' : 'list manual'}>
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      {@const seen = opened.has(ch.channelId)}
      <li
        class={CLASSIC ? 'm-row' : undefined}
        class:kept={CLASSIC && !on}
        animate:flip={move}
        out:leave
      >
        {#if CLASSIC}
          <button
            type="button"
            class="m-pick"
            aria-pressed={on}
            onclick={() => toggle(ch.channelId)}
          >
            <Avatar
              id={ch.channelId}
              title={ch.title}
              src={channelInfo.get(ch.channelId)?.thumbnailUrl}
              class="m-avatar"
            />
            <span class="m-info">
              <span class="m-title">{ch.title}</span>
              <span class="m-state">
                {#key !on ? 'keep' : seen ? 'seen' : 'unsub'}
                  <span class="m-mark" class:keep={!on} transition:fade={{ duration: 120 }}>
                    {#if !on}
                      <Icon name="check" size={16} />{t('verdict.keep')}
                    {:else if seen}
                      <Icon name="circle-check" size={16} />{t('manual.opened')}
                    {:else}
                      <Icon name="x" size={16} />{t('verdict.unsub')}
                    {/if}
                  </span>
                {/key}
              </span>
            </span>
          </button>
          {#if on}{@render open(ch, seen, '')}{/if}
        {:else}
          <ChannelRow {ch} {on} {ontoggle} note={seen ? t('manual.opened') : ''}>
            {#snippet after()}
              {#if on}{@render open(ch, seen, 'mr-3')}{/if}
            {/snippet}
          </ChannelRow>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .list-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-3);
    font-family: var(--font-display);
    font-size: var(--text-22);
    font-weight: 400;
    line-height: var(--leading-snug);
  }
  .list-head span + span {
    color: var(--ink-3);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    font-weight: 500;
  }
  p {
    margin: 0;
  }
  .note {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    line-height: var(--leading-normal);
  }
  .note :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }
  .manual > li {
    padding: 0;
  }

  /* Classic design: its own row, and the head is a plain section title. */
  :global([data-design='classic']) .list-head {
    align-items: normal;
    font-family: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: var(--leading-snug);
  }
  :global([data-design='classic']) .list-head span + span {
    color: inherit;
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
  }
  :global([data-design='classic']) .list > .m-row {
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3) var(--space-1) var(--space-1);
  }
  :global([data-design='classic']) .m-pick {
    flex: 1;
    min-width: 0;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-md);
    color: inherit;
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  :global([data-design='classic']) .m-pick:active {
    background: var(--surface-2);
    transition: none;
  }
  :global([data-design='classic']) :global(.m-avatar) {
    --avatar-font: var(--text-lg);
    transition: opacity var(--dur) var(--ease-out);
  }
  :global([data-design='classic']) .kept :global(.m-avatar) {
    opacity: 0.4;
  }
  :global([data-design='classic']) .m-info {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
  }
  :global([data-design='classic']) .m-title {
    font-weight: 500;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  /* 구독 취소 is the default here, so it stays neutral; only 유지 is marked. Old and new mark
     crossfade in one cell. */
  :global([data-design='classic']) .m-state {
    display: grid;
    justify-items: start;
    color: var(--muted);
    font-size: var(--text-sm);
    font-weight: 500;
  }
  :global([data-design='classic']) .m-mark {
    grid-area: 1 / 1;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  :global([data-design='classic']) .m-mark.keep {
    color: var(--keep);
  }
  @media (prefers-reduced-motion: reduce) {
    :global([data-design='classic']) :global(.m-avatar) {
      transition: none;
    }
  }
</style>
