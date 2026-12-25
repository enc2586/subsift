/** Pure YouTube URL and upload metadata helpers shared across card and list views. */
import type { UploadedVideo } from './analysis'
import { normalizeUrl } from './export'
import type { I18n } from './i18n/core'

export function ytThumbUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`
}

export function ytWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
}

export function ytChannelUrl(channelId: string): string {
  return `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`
}

/** Canonical https channel URL; falls back to the channel ID link when rawUrl is missing or unsafe. */
export function safeChannelUrl(channelId: string, rawUrl?: string): string {
  const normalized = rawUrl ? normalizeUrl(rawUrl) : ''
  return /^https:\/\//i.test(normalized) ? normalized : ytChannelUrl(channelId)
}

/** Formats a recent upload's view count and relative publish time. */
export function formatUploadMeta(
  video: Pick<UploadedVideo, 'publishedAt' | 'viewCount'>,
  i18n: I18n,
  now: number,
): string {
  const ago = i18n.relative(video.publishedAt, now)
  return video.viewCount === undefined
    ? ago
    : i18n.t('card.uploadMeta', { views: i18n.compact(video.viewCount), ago })
}
