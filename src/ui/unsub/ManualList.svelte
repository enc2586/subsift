<script lang="ts">
  /**
   * Unsubscribing by hand on YouTube: no OAuth client, or what the bulk run left (quota, errors).
   * One button opens the next channel; opening one marks it "열어 봤어요" on its own (the app
   * cannot see YouTube, so it never claims more). With bulk unsubscribe, the next run checks the
   * opened ones for free: channels no longer subscribed count as done without a delete.
   * Tapping a channel flips it between 구독 취소 and 유지, like the review grid.
   */
  import { Button } from '$ui/primitives/button'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { normalizeUrl } from '../../lib/export'
  import { count } from '../../lib/format'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import Icon from '../Icon.svelte'
  import Avatar from './Avatar.svelte'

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

  /** Only plain https links from untrusted file data become hrefs. */
  const urlOf = (ch: ChannelReport) => {
    const n = normalizeUrl(ch.url)
    return /^https:\/\//i.test(n)
      ? n
      : `https://www.youtube.com/channel/${encodeURIComponent(ch.channelId)}`
  }

  const todo = $derived(channels.filter((c) => isUnsub(c.channelId)))
  const openedCount = $derived(todo.filter((c) => opened.has(c.channelId)).length)
  const next = $derived(todo.find((c) => !opened.has(c.channelId)) ?? null)
</script>

<div class="flex flex-col gap-3">
  <h2 class="section-title list-head">
    <span>{t('result.listTitle', { n: count(todo.length) })}</span>
    {#if openedCount > 0}
      <span class="tnum">{t('manual.progress', { done: openedCount, total: todo.length })}</span>
    {/if}
  </h2>

  {#if next}
    <Button
      block
      size="lg"
      class="gap-2"
      href={urlOf(next)}
      target="_blank"
      rel="noopener noreferrer"
      onclick={() => onopen(next.channelId)}
    >
      {t('manual.next', { n: todo.length - openedCount })}
      <Icon name="external" size={16} />
    </Button>
  {:else if todo.length > 0}
    <p class="note small">
      <Icon name="check" size={16} />
      <span>{bulk ? t('manual.allOpenedBulk') : t('manual.allOpened')}</span>
    </p>
  {/if}

  <p class="muted small pad">
    {t('picks.hint')}
    {#if autoCount > 0}{t('result.autoNote', { n: autoCount })}{/if}
  </p>

  <ul class="list">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      {@const seen = opened.has(ch.channelId)}
      <li class="m-row" class:kept={!on}>
        <button
          type="button"
          class="m-pick"
          aria-pressed={on}
          onclick={() => ontoggle(ch.channelId)}
        >
          <Avatar
            id={ch.channelId}
            title={ch.title}
            src={channelInfo.get(ch.channelId)?.thumbnailUrl}
            class="m-avatar"
          />
          <span class="m-info">
            <span class="m-title">{ch.title}</span>
            {#if !on}
              <span class="m-state keep"><Icon name="check" size={14} />{t('verdict.keep')}</span>
            {:else if seen}
              <span class="m-state seen">
                <Icon name="circle-check" size={14} />{t('manual.opened')}
              </span>
            {:else}
              <span class="m-state unsub"><Icon name="minus" size={14} />{t('verdict.unsub')}</span>
            {/if}
          </span>
        </button>
        {#if on}
          <Button
            variant={seen ? 'ghost' : 'secondary'}
            size="icon"
            class={seen ? 'text-muted-foreground' : ''}
            href={urlOf(ch)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t(seen ? 'manual.reopenLabel' : 'manual.openLabel', { title: ch.title })}
            onclick={() => onopen(ch.channelId)}
          >
            <Icon name="external" size={18} />
          </Button>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  .list-head {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3);
  }
  .small {
    font-size: var(--text-sm);
  }
  .pad {
    padding: 0 var(--space-1);
  }
  p {
    margin: 0;
  }
  .note {
    display: flex;
    gap: var(--space-2);
    align-items: flex-start;
    color: var(--keep);
    line-height: var(--leading-normal);
    padding: 0 var(--space-1);
  }
  .note :global(svg) {
    flex: none;
    margin-top: var(--space-half);
  }
  .list > .m-row {
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3) var(--space-1) var(--space-1);
  }
  .m-pick {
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
    transition: background-color var(--dur-fast) ease-out;
  }
  .m-pick:active {
    background: var(--surface-2);
    transition: none;
  }
  :global(.m-avatar) {
    --avatar-font: var(--text-lg);
    transition: opacity var(--dur) var(--ease-out);
  }
  .kept :global(.m-avatar) {
    opacity: 0.4;
  }
  .m-info {
    display: flex;
    flex-direction: column;
    gap: var(--space-half);
    min-width: 0;
  }
  .m-title {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .kept .m-title {
    color: var(--muted);
  }
  .m-state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .m-state.unsub {
    color: var(--unsub);
  }
  .m-state.keep {
    color: var(--keep);
  }
  .m-state.seen {
    color: var(--muted);
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.m-avatar) {
      transition: none;
    }
  }
</style>
