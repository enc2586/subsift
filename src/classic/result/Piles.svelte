<script lang="ts">
  /**
   * The top of the result screen: the deck sorted into two piles. Each pile has the deck's
   * decision mark and its size, one bar shows the split (unsubscribe on the left, keep on the
   * right, as the cards were swiped), and the unsubscribe pile shows its faces in a still,
   * overlapping strip. Numbers and the bar follow changes on springs; the scene rises in once when
   * the screen opens. Decision colours are only on the marks and the bar.
   */
  import { Button } from '$ui/primitives/button'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { t } from '../../lib/i18n.svelte'
  import { SpringValue } from '../../lib/spring-value.svelte'
  import type { ChannelReport } from '../../lib/types'
  import Icon from '../../ui/Icon.svelte'
  import { reducedMotion } from '../../ui/onboarding/motion.svelte'
  import Avatar from '../../ui/unsub/Avatar.svelte'
  import YouTubeAttribution from '../../ui/YouTubeAttribution.svelte'

  let {
    keep,
    unsub,
    remaining,
    channels,
    oncontinue,
  }: {
    keep: number
    unsub: number
    /** Cards still in the deck (skipped ones included). */
    remaining: number
    /** The unsubscribe pile, in deck order. */
    channels: ChannelReport[]
    oncontinue: () => void
  } = $props()

  // The bar starts empty and draws in once; the numbers start at their values and follow changes.
  const unsubW = new SpringValue(0)
  const keepW = new SpringValue(0)
  const keepN = new SpringValue(0)
  const unsubN = new SpringValue(0)
  let first = true
  $effect(() => {
    const instant = reducedMotion.current
    const n = Math.max(1, keep + unsub)
    unsubW.set((unsub / n) * 100, instant)
    keepW.set((keep / n) * 100, instant)
    keepN.set(keep, first || instant)
    unsubN.set(unsub, first || instant)
    first = false
  })
  $effect(() => () => [unsubW, keepW, keepN, unsubN].forEach((s) => s.stop()))

  /** px: avatar size and the advance per avatar (the rest overlaps the previous one). */
  const SIZE = 36
  const STEP = 24
  let width = $state(0)
  /** As many faces as fit on one line; the last place says how many more when they do not. */
  const fit = $derived(Math.max(1, Math.floor((width - SIZE) / STEP) + 1))
  const overflow = $derived(width > 0 && channels.length > fit)
  const shown = $derived(channels.slice(0, overflow ? fit - 1 : fit))
  const more = $derived(channels.length - shown.length)
  const fromYouTube = $derived(channelInfo.hasPicture(channels.map((c) => c.channelId)))
</script>

<section class="piles" aria-label={t('result.pilesLabel', { unsub, keep })}>
  <div class="pile-row" aria-hidden="true">
    <p class="pile">
      <span class="pile-name">
        <Icon name="x" size={16} class="mark-unsub" />{t('verdict.unsub')}
      </span>
      <span class="pile-n tnum">
        {t('classic.result.pileCount', { n: Math.round(unsubN.current) })}
      </span>
    </p>
    <p class="pile pile-end">
      <span class="pile-name">
        <Icon name="check" size={16} class="mark-keep" />{t('verdict.keep')}
      </span>
      <span class="pile-n tnum">
        {t('classic.result.pileCount', { n: Math.round(keepN.current) })}
      </span>
    </p>
  </div>
  <div class="pile-bar" aria-hidden="true">
    <span class="pile-seg unsub" style:width="{unsubW.current}%"></span>
    <span class="pile-seg keep" style:width="{keepW.current}%"></span>
  </div>
  {#if channels.length > 0}
    <div class="strip" bind:clientWidth={width} aria-hidden="true">
      {#each shown as ch (ch.channelId)}
        <Avatar
          id={ch.channelId}
          title={ch.title}
          src={channelInfo.get(ch.channelId)?.thumbnailUrl}
          size="2.25rem"
          class="strip-av"
        />
      {/each}
      {#if more > 0}
        <span class="strip-more tnum">+{more}</span>
      {/if}
    </div>
    {#if fromYouTube}<div class="source"><YouTubeAttribution /></div>{/if}
  {/if}
  {#if remaining > 0}
    <p class="pile-left">
      <Icon name="clock" size={16} class="mark-skip" />{t('result.remaining', { n: remaining })}
    </p>
    <Button block onclick={oncontinue}>{t('result.continue')}</Button>
  {/if}
</section>

<style>
  .piles {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    animation: piles-in 300ms var(--ease-out) both;
  }
  @keyframes piles-in {
    from {
      opacity: 0;
      translate: 0 var(--space-2);
    }
  }
  .pile-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .pile {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .pile-end {
    align-items: flex-end;
    text-align: right;
  }
  .pile-name {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--muted);
    font-size: var(--text-md);
    font-weight: 500;
  }
  .pile-n {
    font-size: var(--text-3xl);
    font-weight: 700;
    line-height: var(--leading-tight);
    letter-spacing: var(--tracking-tight);
  }
  .piles :global(.mark-unsub) {
    color: var(--unsub);
  }
  .piles :global(.mark-keep) {
    color: var(--keep);
  }
  .piles :global(.mark-skip) {
    color: var(--skip);
    flex: none;
  }
  /* Plan's split bar: decision colours, muted so they do not shout. */
  .pile-bar {
    display: flex;
    height: 12px;
    border-radius: var(--radius-xs);
    overflow: hidden;
    background: var(--surface-2);
  }
  .pile-seg {
    flex: none;
    height: 100%;
  }
  .pile-seg + .pile-seg {
    box-shadow: inset 2px 0 0 var(--bg);
  }
  .pile-seg.unsub {
    background: color-mix(in srgb, var(--unsub) 80%, var(--surface));
  }
  .pile-seg.keep {
    margin-left: auto;
    background: color-mix(in srgb, var(--keep) 80%, var(--surface));
  }
  .source {
    display: flex;
    margin-top: calc(var(--space-1) * -1);
  }
  .strip {
    display: flex;
    /* Room for the 2px ring so it is not clipped. */
    padding-block: var(--space-half);
    overflow: hidden;
  }
  .strip > :global(.strip-av),
  .strip-more {
    box-shadow: 0 0 0 2px var(--bg);
  }
  .strip > :global(:not(:first-child)) {
    margin-left: calc(var(--space-3) * -1);
  }
  .strip > :global(.strip-av) {
    --avatar-font: var(--text-sm);
  }
  .strip-more {
    flex: none;
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: 500;
  }
  .pile-left {
    margin: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-1);
    color: var(--muted);
  }
  @media (prefers-reduced-motion: reduce) {
    .piles {
      animation: none;
    }
  }
</style>
