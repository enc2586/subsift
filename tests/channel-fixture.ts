import type { DecisionRecord, ImportMeta } from '../src/lib/db'
import type { ChannelReport } from '../src/lib/types'

/** Fake channel ID built by repeating one character: 'UC' + 22 chars. */
export const cid = (c: string): string => 'UC' + c.repeat(22)

/** Fake channel ID built from an integer: 'UC' + 22 zero-padded digits. */
export const uc = (n: number): string => 'UC' + String(n).padStart(22, '0')

export function rec(
  channelId: string,
  decision: DecisionRecord['decision'],
  at = 1,
  extra?: Partial<DecisionRecord>,
): DecisionRecord {
  return { channelId, decision, at, ...extra }
}

export function makeMeta(
  subscriptionCount: number,
  eventCount = 0,
  over?: Partial<ImportMeta>,
): ImportMeta {
  return {
    importedAt: 1,
    counts: {
      total: eventCount,
      kept: eventCount,
      ads: 0,
      music: 0,
      nonWatch: 0,
      unknownChannel: 0,
      badDate: 0,
    },
    historyFormat: 'json',
    sources: { history: 'h.json', subscriptions: 's.csv' },
    now: 100,
    firstAt: 1,
    totalWatches365d: eventCount,
    subscriptionCount,
    eventCount,
    ...over,
  }
}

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
