// Per-client limits, kept in memory only. A client is an HMAC of its address under a key that
// lives as long as the process, so no address is ever stored or logged.
import { createHmac, randomBytes } from 'node:crypto'
import { pacificDay } from '../server/enrich.ts'

const MINUTE_MS = 60_000
const PRUNE_AT = 10_000

/** IPv4-mapped addresses → IPv4; IPv6 → its /64 (one device can pick any address in it). */
export function normalizeIp(ip: string): string {
  const s = ip.trim().toLowerCase().split('%')[0]
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s)
  if (mapped) return mapped[1]
  if (!s.includes(':')) return s
  const [head, tail] = s.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  const groups = [...left, ...Array<string>(zeros).fill('0'), ...right]
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}

export interface ClientLimits {
  /** Opaque key for a client address. */
  key(ip: string): string
  /** Takes one request token. Returns 0 when allowed, else the seconds to wait. */
  request(key: string): number
  /** Whether the client has a quota unit left today. */
  canSpend(key: string): boolean
  spend(key: string): void
}

export function createClientLimits(opts: {
  ratePerMinute: number
  dailyUnits: number
  now: () => number
}): ClientLimits {
  const secret = randomBytes(32)
  const buckets = new Map<string, { tokens: number; at: number }>()
  // Entries exist only for units actually spent, so the global quota bounds this map.
  const spent = new Map<string, number>()
  let day = ''

  const rollDay = () => {
    const today = pacificDay(opts.now())
    if (today !== day) {
      day = today
      spent.clear()
    }
  }

  return {
    key: (ip) => createHmac('sha256', secret).update(normalizeIp(ip)).digest('base64url'),
    request(key) {
      const now = opts.now()
      // A bucket that has been idle for a minute is full again, the same as no bucket.
      if (buckets.size >= PRUNE_AT) {
        for (const [k, b] of buckets) if (now - b.at >= MINUTE_MS) buckets.delete(k)
      }
      const perMs = opts.ratePerMinute / MINUTE_MS
      const b = buckets.get(key) ?? { tokens: opts.ratePerMinute, at: now }
      b.tokens = Math.min(opts.ratePerMinute, b.tokens + Math.max(0, now - b.at) * perMs)
      b.at = now
      buckets.set(key, b)
      if (b.tokens < 1) return Math.max(1, Math.ceil((1 - b.tokens) / perMs / 1000))
      b.tokens -= 1
      return 0
    },
    canSpend(key) {
      rollDay()
      return (spent.get(key) ?? 0) < opts.dailyUnits
    },
    spend(key) {
      rollDay()
      spent.set(key, (spent.get(key) ?? 0) + 1)
    },
  }
}
