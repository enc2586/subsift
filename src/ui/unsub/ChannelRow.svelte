<script lang="ts">
  /**
   * One channel of the result list: profile, name, "지난 1년 N회" and the decision mark. Pressing
   * the row flips it between 구독 취소 and 유지 (a real decision change, made by `ontoggle`). When
   * it turns to 유지 the row flashes `--green-soft` once. `after` is for a button beside the row
   * (opening the channel on YouTube).
   */
  import type { Snippet } from 'svelte'
  import { onMount } from 'svelte'
  import { channelInfo } from '../../lib/channel-info.svelte'
  import { getSettings } from '../../lib/db'
  import { buzz } from '../../lib/haptics'
  import { t } from '../../lib/i18n.svelte'
  import { reduced } from '../../lib/motion'
  import type { ChannelReport } from '../../lib/types'
  import Avatar from './Avatar.svelte'
  import Mark from './Mark.svelte'

  let {
    ch,
    on,
    ontoggle,
    disabled = false,
    note = '',
    after,
  }: {
    ch: ChannelReport
    /** Still on the 구독 취소 pile (false: flipped to 유지). */
    on: boolean
    ontoggle: (id: string) => void
    disabled?: boolean
    /** Said after the watch count while the channel stays on the 구독 취소 pile. */
    note?: string
    after?: Snippet
  } = $props()

  let haptics = false
  onMount(() => {
    void getSettings().then((s) => (haptics = s.haptics))
  })

  let flash = $state<HTMLElement>()
  let first = true
  $effect(() => {
    const kept = !on
    if (first) {
      first = false
      return
    }
    if (kept) {
      flash?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], {
        duration: reduced() ? 300 : 700,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      })
    }
  })

  function toggle() {
    if (haptics) buzz()
    ontoggle(ch.channelId)
  }
</script>

<div class="crow">
  <span class="flash" bind:this={flash} aria-hidden="true"></span>
  <button type="button" class="pick" aria-pressed={on} {disabled} onclick={toggle}>
    <Avatar
      id={ch.channelId}
      title={ch.title}
      src={channelInfo.get(ch.channelId)?.thumbnailUrl}
      size="2.5rem"
    />
    <span class="txt">
      <span class="name">{ch.title}</span>
      <span class="sub">
        {t('picks.rowSub', { n: ch.stats.watches365d })}{#if !on}<span class="keep">
            · {t('verdict.keep')}
          </span>{:else if note}<span class="note"> · {note}</span>{/if}
      </span>
    </span>
    <Mark kept={!on} />
    <span class="sr-only">{on ? t('verdict.unsub') : t('verdict.keep')}</span>
  </button>
  {#if after}{@render after()}{/if}
</div>

<style>
  .crow {
    position: relative;
    display: flex;
    align-items: center;
    width: 100%;
  }
  .flash {
    position: absolute;
    inset: 0;
    background: var(--green-soft);
    opacity: 0;
    pointer-events: none;
  }
  .pick {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 64px;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    color: inherit;
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  .pick:active:not(:disabled) {
    background: var(--tint);
    transition: none;
  }
  .pick:disabled {
    cursor: default;
  }
  .txt {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .name {
    font-size: var(--text-base);
    font-weight: 600;
    line-height: var(--leading-snug);
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  .sub {
    color: var(--ink-3);
    font-size: var(--text-sm);
    font-weight: 500;
    line-height: var(--leading-compact);
  }
  .keep {
    color: var(--green-ink);
    font-weight: 700;
  }
  .note {
    color: var(--ink-2);
    font-weight: 700;
  }
  @media (prefers-reduced-motion: reduce) {
    .pick {
      transition: none;
    }
  }
</style>
