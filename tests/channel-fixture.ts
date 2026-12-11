import type { ChannelReport } from '../src/lib/types'

export function ch(id: string): ChannelReport {
  return {
    channelId: id,
    title: id,
    url: `https://www.youtube.com/channel/${id}`,
    stats: {
      totalWatches: 0,
      watches90d: 0,
      watches365d: 0,
      uniqueVideos: 0,
      lastWatchedAt: null,
      firstWatchedAt: null,
      share365d: 0,
      rank365d: 1,
      monthly: new Array<number>(24).fill(0),
      shortsRatio: 0,
      recentVideos: [],
    },
    suggestion: 'never',
  }
}
