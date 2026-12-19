<script lang="ts">
  /**
   * The YouTube logo, linking to YouTube: shown next to every view of YouTube data (channel
   * pictures, handles, subscriber and upload numbers, video titles and thumbnails), as the
   * YouTube Developer Policies (III.F.2) and Branding Guidelines require. One per screen or
   * group, not per item. The files in public/brand/ are YouTube's own and are never recoloured,
   * redrawn or drawn smaller than 20px tall (docs/DESIGN.md "YouTube 로고").
   *
   * A short caption comes first ("제공" / "Data from"), then the logo as a standalone element: the
   * caption labels the logo and the logo is never a word inside a sentence. Between the two sits
   * the logo's clear space (the play triangle, 8px); on the other sides that space is the caller's.
   *
   * Without `channelId` it links to the YouTube home page; with one, to that channel's page.
   * The 48px touch target is an invisible ::after, so the logo itself stays small.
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
  <span class="yt-caption text-muted-foreground" aria-hidden="true">{t('attribution.from')}</span>
  <!-- YouTube's own light-theme (dark wordmark) and dark-theme (white wordmark) files. -->
  <img
    class="dark:hidden"
    src="/brand/youtube-logo-light.png"
    alt=""
    width="1294"
    height="289"
    draggable="false"
  />
  <img
    class="hidden dark:block"
    src="/brand/youtube-logo-dark.png"
    alt=""
    width="1294"
    height="289"
    draggable="false"
  />
</a>

<style>
  .yt-attribution {
    position: relative;
    display: inline-flex;
    align-items: center;
    /* The logo's clear space: the play triangle of a 20px logo is 8px. */
    gap: var(--space-2);
    flex: none;
    text-decoration: none;
    -webkit-touch-callout: none;
  }
  /* A caption, not a heading: the smallest text, quiet (muted, set in the markup), on one line. */
  .yt-caption {
    font-size: var(--text-xs);
    line-height: var(--leading-compact);
    font-weight: 500;
    white-space: nowrap;
  }
  /* The invisible 48px target; the logo itself stays 20px tall. */
  .yt-attribution::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: max(100%, 3rem);
    height: 3rem;
    transform: translate(-50%, -50%);
  }
  /* No display here: dark:hidden and hidden decide which of the two files shows. */
  img {
    /* The YouTube minimum for Data API screens is 20px; never smaller. */
    height: 20px;
    width: auto;
    aspect-ratio: 1294 / 289;
    user-select: none;
    -webkit-user-select: none;
  }
</style>
