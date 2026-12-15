<script lang="ts">
  /**
   * Unsubscribing by hand on YouTube: no OAuth client, or what the bulk run left (quota, errors).
   * One button opens the next channel; opening one marks it "열어 봤어요" on its own (the app
   * cannot see YouTube, so it never claims more). With bulk unsubscribe, the next run checks the
   * opened ones for free: channels no longer subscribed count as done without a delete.
   * Pressing a channel flips it between 구독 취소 and 유지, like the review list.
   */
  import { Button } from '$ui/primitives/button'
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { normalizeUrl } from '../../lib/export'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import Icon from '../Icon.svelte'
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { leave } from '../result/motion'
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

  const move = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
</script>

<div class="flex flex-col gap-3">
  <h2 class="list-head">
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
      href={urlOf(next)}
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

  <ul class="list manual">
    {#each channels as ch (ch.channelId)}
      {@const on = isUnsub(ch.channelId)}
      {@const seen = opened.has(ch.channelId)}
      <li animate:flip={move} out:leave>
        <ChannelRow {ch} {on} {ontoggle} note={seen ? t('manual.opened') : ''}>
          {#snippet after()}
            {#if on}
              <Button
                variant={seen ? 'ghost' : 'secondary'}
                size="icon"
                class="mr-3 {seen ? 'text-muted-foreground' : ''}"
                href={urlOf(ch)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t(seen ? 'manual.reopenLabel' : 'manual.openLabel', {
                  title: ch.title,
                })}
                onclick={() => onopen(ch.channelId)}
              >
                <Icon name="external" size={16} />
              </Button>
            {/if}
          {/snippet}
        </ChannelRow>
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
</style>
