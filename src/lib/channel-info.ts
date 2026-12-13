import type { ChannelEnrichment } from './analysis'
import type { ChannelInfo } from './db'

/** Hosted channel enrichment → the card's ChannelInfo cache entry. */
export function enrichmentToInfo(channelId: string, e: ChannelEnrichment): ChannelInfo {
  return {
    channelId,
    found: e.found,
    fetchedAt: e.fetchedAt,
    ...(e.thumbnailUrl ? { thumbnailUrl: e.thumbnailUrl } : {}),
    ...(e.subscriberCount !== undefined ? { subscriberCount: e.subscriberCount } : {}),
    ...(e.handle ? { handle: e.handle } : {}),
    ...(e.description ? { description: e.description } : {}),
    ...(e.recentUploads ? { recentUploads: e.recentUploads } : {}),
  }
}
