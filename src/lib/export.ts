import type { Decision, DecisionRecord } from './db'
import type { ChannelReport } from './types'

const CHANNEL_ID_RE = /^UC[\w-]{22}$/
const DECISIONS: readonly string[] = ['keep', 'unsub', 'skip']

/** Channels whose decision is 'unsub', oldest decision first. */
export function unsubChannels(
  channels: ChannelReport[],
  decisions: Map<string, DecisionRecord>,
): ChannelReport[] {
  const picked: { c: ChannelReport; at: number; i: number }[] = []
  channels.forEach((c, i) => {
    const d = decisions.get(c.channelId)
    if (d?.decision === 'unsub') picked.push({ c, at: d.at, i })
  })
  picked.sort((a, b) => a.at - b.at || a.i - b.i)
  return picked.map((p) => p.c)
}

/** Takeout gives `http://`; always export the canonical https URL. */
export function normalizeUrl(url: string): string {
  return url.replace(/^http:\/\//i, 'https://')
}

export function unsubLinksText(
  channels: ChannelReport[],
  decisions: Map<string, DecisionRecord>,
): string {
  return unsubChannels(channels, decisions)
    .map((c) => normalizeUrl(c.url) + '\n')
    .join('')
}

function csvField(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function unsubCsv(
  channels: ChannelReport[],
  decisions: Map<string, DecisionRecord>,
): string {
  const rows = [['channel_id', 'channel_url', 'channel_title', 'decided_at']]
  for (const c of unsubChannels(channels, decisions)) {
    const at = decisions.get(c.channelId)?.at ?? 0
    rows.push([c.channelId, normalizeUrl(c.url), c.title, new Date(at).toISOString()])
  }
  return '﻿' + rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n'
}

export interface DecisionsFile {
  app: 'subsift'
  version: 1
  exportedAt: string
  decisions: DecisionRecord[]
  channels: { channelId: string; title: string; url: string }[]
}

export function decisionsToJson(
  channels: ChannelReport[],
  decisions: Map<string, DecisionRecord>,
  now: number = Date.now(),
): string {
  const file: DecisionsFile = {
    app: 'subsift',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    decisions: [],
    channels: [],
  }
  for (const c of channels) {
    const d = decisions.get(c.channelId)
    if (!d) continue
    file.decisions.push({ channelId: d.channelId, decision: d.decision, at: d.at })
    file.channels.push({ channelId: c.channelId, title: c.title, url: normalizeUrl(c.url) })
  }
  return JSON.stringify(file, null, 2) + '\n'
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function parseDecisionsJson(text: string): DecisionRecord[] {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('JSON 형식이 아닙니다.')
  }
  if (!isObject(data) || data.app !== 'subsift') {
    throw new Error('Subsift에서 내보낸 결정 파일이 아닙니다.')
  }
  if (data.version !== 1) {
    throw new Error('지원하지 않는 파일 버전입니다.')
  }
  if (!Array.isArray(data.decisions)) {
    throw new Error('결정 목록이 없습니다.')
  }
  const latest = new Map<string, DecisionRecord>()
  data.decisions.forEach((r: unknown, i) => {
    const n = i + 1
    if (!isObject(r)) throw new Error(`${n}번째 결정의 형식이 올바르지 않습니다.`)
    const { channelId, decision, at } = r
    if (typeof channelId !== 'string' || !CHANNEL_ID_RE.test(channelId)) {
      throw new Error(`${n}번째 결정의 채널 ID가 올바르지 않습니다.`)
    }
    if (typeof decision !== 'string' || !DECISIONS.includes(decision)) {
      throw new Error(`${n}번째 결정의 값이 올바르지 않습니다.`)
    }
    if (typeof at !== 'number' || !Number.isFinite(at)) {
      throw new Error(`${n}번째 결정의 시각이 올바르지 않습니다.`)
    }
    const prev = latest.get(channelId)
    if (!prev || at >= prev.at)
      latest.set(channelId, { channelId, decision: decision as Decision, at })
  })
  return [...latest.values()]
}

export function exportFileName(
  kind: 'links' | 'csv' | 'decisions',
  now: number = Date.now(),
): string {
  const d = new Date(now)
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  if (kind === 'decisions') return `subsift-decisions-${ymd}.json`
  return `subsift-unsub-${ymd}.${kind === 'links' ? 'txt' : 'csv'}`
}
