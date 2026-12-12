// A made-up YouTube Data API for local previews without a key (YT_FAKE=1). Answers depend only
// on the ids, and pictures are data: URIs, so nothing is requested from anywhere.
import { createHash } from 'node:crypto'
import type { FetchFn } from '../server/youtube.ts'

const DAY_MS = 86400_000

/** A stable number from a string. */
function seed(s: string): number {
  return createHash('sha256').update(s).digest().readUInt32BE(0)
}

function picture(s: string, width: number, height: number): string {
  const hue = seed(s) % 360
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="hsl(${hue},55%,55%)"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const thumbs = (s: string, width: number, height: number) => ({
  medium: { url: picture(s, width, height) },
})

/** About one id in 17 does not exist, like deleted channels and videos. */
const exists = (id: string) => seed(`gone:${id}`) % 17 !== 0

/** The 11 character id of a channel's n-th newest upload (one that exists: it is public). */
function uploadId(channelId: string, n: number): string {
  for (let i = 0; ; i++) {
    const hash = createHash('sha256').update(`${channelId}/${n}/${i}`).digest('base64url')
    const id = hash.slice(0, 11)
    if (exists(id)) return id
  }
}

function channel(id: string) {
  const n = seed(id)
  return {
    id,
    snippet: {
      publishedAt: new Date(Date.UTC(2008 + (n % 15), n % 12, 1 + (n % 28))).toISOString(),
      description: '가짜 데이터로 만든 채널 설명이에요.',
      customUrl: `@fake-${n.toString(36)}`,
      thumbnails: thumbs(id, 240, 240),
    },
    statistics: {
      subscriberCount: String(1000 + (n % 2_000_000)),
      videoCount: String(5 + (n % 900)),
    },
  }
}

function uploads(channelId: string, now: number) {
  const n = seed(channelId)
  const count = n % 13 === 0 ? 0 : 6 + (n % 20)
  const every = 2 + (n % 40)
  // Whole days, so repeated calls on one day agree.
  const today = Math.floor(now / DAY_MS) * DAY_MS
  return Array.from({ length: count }, (_, i) => {
    const id = uploadId(channelId, i)
    return {
      snippet: { title: `가짜 영상 ${count - i}`, thumbnails: thumbs(id, 320, 180) },
      contentDetails: {
        videoId: id,
        videoPublishedAt: new Date(today - (1 + i * every) * DAY_MS).toISOString(),
      },
    }
  })
}

function video(id: string) {
  const n = seed(id)
  const seconds = n % 4 === 0 ? 15 + (n % 45) : 120 + (n % 1500)
  return {
    id,
    contentDetails: { duration: `PT${Math.floor(seconds / 60)}M${seconds % 60}S` },
    statistics: { viewCount: String(100 + (n % 5_000_000)) },
  }
}

export function fakeYouTube(now: () => number = Date.now): FetchFn {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const ids = url.searchParams.get('id')?.split(',') ?? []
    switch (url.pathname.split('/').pop()) {
      case 'channels':
        return Response.json({ items: ids.filter(exists).map(channel) })
      case 'playlistItems': {
        const channelId = `UC${url.searchParams.get('playlistId')!.slice(2)}`
        return Response.json({ items: uploads(channelId, now()) })
      }
      case 'videos':
        return Response.json({ items: ids.filter(exists).map(video) })
      default:
        return new Response(null, { status: 404 })
    }
  }
}
