<script lang="ts">
  /**
   * The YouTube icon, linking to YouTube: shown next to every view of YouTube data (channel
   * pictures, handles, subscriber numbers, video titles and thumbnails), as the YouTube Developer
   * Policies (III.F.2) and Branding Guidelines require. One per screen or group, not per item.
   *
   * It is the icon, not the wordmark: Subsift mixes YouTube's data with its own numbers on the
   * same card, so attribution sits next to individual groups and there is no room for the logo,
   * which is when the guidelines allow the icon. The files in public/brand/ are YouTube's own
   * "small-use" icons for Data API screens (Grey on light, Light Grey on dark), unchanged, drawn
   * at 12px tall, the Data API minimum (docs/DESIGN.md "YouTube 로고").
   *
   * Without `channelId` it links to the YouTube home page; with one, to that channel's page.
   * The 48px touch target is an invisible ::after, so the icon itself stays small. The clear
   * space around it (the play triangle, about 4px at this size) is kept by its own margin.
   */
  import { t } from '../lib/i18n.svelte'

  let { channelId, class: cls = '' }: { channelId?: string; class?: string } = $props()

  const href = $derived(
    channelId
      ? `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`
      : 'https://www.youtube.com/',
  )

  // This sits inside swipeable cards and rows: a tap here follows the link, never the card.
  const keep = (e: Event) => e.stopPropagation()
</script>

<a
  class="yt-attribution {cls}"
  {href}
  target="_blank"
  rel="noopener noreferrer"
  aria-label={t('attribution.label')}
  title={t('attribution.label')}
  onclick={keep}
  onpointerdown={keep}
>
  <img
    class="dark:hidden"
    src="/brand/youtube-icon-grey.svg"
    alt=""
    width="17"
    height="12"
    draggable="false"
  />
  <img
    class="hidden dark:block"
    src="/brand/youtube-icon-light-grey.svg"
    alt=""
    width="17"
    height="12"
    draggable="false"
  />
</a>

<style>
  .yt-attribution {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex: none;
    /* The icon's clear space: the play triangle of a 12px icon is about 4px. */
    padding: var(--space-1);
    vertical-align: middle;
    -webkit-touch-callout: none;
  }
  /* The invisible 48px target; the icon itself stays 12px tall. */
  .yt-attribution::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 3rem;
    height: 3rem;
    transform: translate(-50%, -50%);
  }
  /* No display here: dark:hidden and hidden decide which of the two files shows. */
  img {
    /* The YouTube Data API minimum for the icon is 12px; never smaller. */
    height: 12px;
    width: auto;
    aspect-ratio: 17.13 / 12;
    user-select: none;
    -webkit-user-select: none;
  }
</style>
