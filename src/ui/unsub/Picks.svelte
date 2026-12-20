<script lang="ts">
  /**
   * Review before the bulk run: every channel picked for unsubscribing, as a white list. Pressing
   * a row flips it between 구독 취소 and 유지 (a real decision change); flipped ones stay in place
   * so they can be flipped back. Rows the sift plan put in say so (`isAuto`).
   */
  import { flip } from 'svelte/animate'
  import { cubicOut } from 'svelte/easing'
  import { t } from '../../lib/i18n.svelte'
  import type { ChannelReport } from '../../lib/types'
  import { reducedMotion } from '../onboarding/motion.svelte'
  import { leave } from '../result/motion'
  import ChannelRow from './ChannelRow.svelte'

  let {
    channels,
    isUnsub,
    isAuto = () => false,
    ontoggle,
    disabled = false,
  }: {
    channels: ChannelReport[]
    isUnsub: (id: string) => boolean
    /** The decision came from the sift plan (`auto: true`), not a swipe. */
    isAuto?: (id: string) => boolean
    ontoggle: (id: string) => void
    disabled?: boolean
  } = $props()

  const move = $derived({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut })
</script>

<ul class="list picks">
  {#each channels as ch (ch.channelId)}
    <li animate:flip={move} out:leave>
      <ChannelRow
        {ch}
        on={isUnsub(ch.channelId)}
        {ontoggle}
        {disabled}
        note={isAuto(ch.channelId) ? t('picks.auto') : ''}
      />
    </li>
  {/each}
</ul>

<style>
  /* The rows carry their own padding so the whole row is the press target. */
  .picks > li {
    padding: 0;
  }
</style>
