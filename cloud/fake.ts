// A made-up YouTube Data API and Google sign-in for local previews without a key (YT_FAKE=1).
// Answers depend only on the ids, and pictures are data: URIs, so nothing is requested from
// anywhere. The signed-in account subscribes to the channels of the sample Takeout
// (tests/fixtures/ko/subscriptions.csv), so a preview of bulk unsubscribe finds them.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { FetchFn } from './youtube.ts'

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

/** Channel ids of the sample Takeout's subscription list; empty when the file is not there. */
function sampleSubscriptions(): string[] {
  try {
    const csv = readFileSync(
      new URL('../tests/fixtures/ko/subscriptions.csv', import.meta.url),
      'utf8',
    )
    return csv
      .split('\n')
      .map((line) => line.split(',')[0].trim())
      .filter((id) => /^UC[A-Za-z0-9_-]{22}$/.test(id))
  } catch {
    return []
  }
}

const FAKE_ACCOUNT = {
  id: 'UCfakeaccount00000000000',
  snippet: { title: '가짜 계정', thumbnails: { default: { url: '' } } },
}

export function fakeYouTube(now: () => number = Date.now): FetchFn {
  // Unsubscribing removes from this list for the life of the process.
  let subscribed: string[] | null = null
  const subs = () => (subscribed ??= sampleSubscriptions())

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.host === 'oauth2.googleapis.com') {
      if (url.pathname === '/token') {
        return Response.json({
          access_token: 'fake-token',
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/youtube',
        })
      }
      return new Response(null, { status: 200 }) // revoke
    }
    const ids = url.searchParams.get('id')?.split(',') ?? []
    switch (url.pathname.split('/').pop()) {
      case 'subscriptions': {
        if (init?.method === 'DELETE') {
          const ch = ids[0]?.replace(/^sub-/, '')
          if (!subs().includes(ch)) return new Response(null, { status: 404 })
          subscribed = subs().filter((x) => x !== ch)
          return new Response(null, { status: 204 })
        }
        // One page: the fake account has fewer than a few hundred.
        return Response.json({
          items: subs().map((ch) => ({
            id: `sub-${ch}`,
            snippet: { resourceId: { channelId: ch } },
          })),
        })
      }
      case 'channels':
        if (url.searchParams.get('mine') === 'true') return Response.json({ items: [FAKE_ACCOUNT] })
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
