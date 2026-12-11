// Turns user-supplied inputs (Takeout .zip/.tgz/.tar archives and/or loose JSON/HTML/CSV files)
// into ParsedTakeout. Inputs are streamed: only the files we need are buffered.
// No DOM APIs: runs in a Worker and in Node.
import { MSG_TRUNCATED, MSG_UNKNOWN_FORMAT, sniffFormat, walkArchive } from './archive'
import type { ArchiveEntry } from './archive'
import {
  kindFromName,
  looksLikeSubscriptions,
  looksLikeWatchHistory,
  looksLikeWatchHistoryHtml,
  parseHistoryHtml,
  parseSubscriptions,
  parseWatchHistory,
} from './takeout'
import type { ParseCounts, ParsedTakeout, Subscription, WatchEvent } from './types'

/** Anything with a name, a size and a way to stream its bytes. A `File` fits via `file.stream()`. */
export interface InputSource {
  name: string
  size: number
  stream: () => ReadableStream<Uint8Array>
}

export interface ParseInputsOptions {
  includeMusic?: boolean
  /** Used for HTML history timestamps that carry no usable time zone. */
  fallbackTzOffsetMinutes?: number
}

export type Progress = {
  stage: 'read' | 'history' | 'subscriptions' | 'done'
  detail?: string
  /** 0..100 over all inputs (read stage). */
  percent?: number
  bytesRead?: number
  totalBytes?: number
}

export type HistoryFormat = 'json' | 'html'

export interface ParseResult extends ParsedTakeout {
  historyFormat: HistoryFormat
  /** Things worth telling the user (e.g. "HTML history ignored because JSON exists"). */
  notes: string[]
}

const MSG_NO_HISTORY =
  '시청 기록 파일(watch-history.json 또는 시청 기록.html)을 찾지 못했습니다. Takeout에서 "YouTube 및 YouTube Music"의 "기록"을 포함해 내보냈는지 확인하세요.'
const MSG_NO_SUBS =
  '구독 정보 파일(subscriptions.csv 또는 구독정보.csv)을 찾지 못했습니다. Takeout에서 "구독정보"를 포함해 내보냈는지 확인하세요.'
const NOTE_BOTH_FORMATS =
  '시청 기록이 JSON과 HTML 두 형식으로 들어 있어 JSON만 사용했습니다. (중복 집계 방지)'

const TEXT_EXT_RE = /\.(json|csv|html?)$/i
const SEARCH_RE = /search|검색/i
/** Files with an unknown name are read for sniffing only below this size. */
export const SNIFF_MAX_BYTES = 50 * 1024 * 1024
const HTML_SNIFF_BYTES = 1024 * 1024

const basename = (p: string) => p.split('/').pop() ?? p

/** Which archive entries / loose files are worth buffering. */
export function shouldKeep(path: string, size: number | undefined): boolean {
  const name = basename(path).normalize('NFC')
  if (!TEXT_EXT_RE.test(name)) return false
  if (SEARCH_RE.test(name)) return false
  const kind = kindFromName(path)
  if (kind === 'history' || kind === 'subscriptions') return true
  if (kind === 'other') return false
  return size === undefined || size < SNIFF_MAX_BYTES
}

async function readAll(
  stream: ReadableStream<Uint8Array>,
  size: number,
  onBytes: (n: number) => void,
): Promise<Uint8Array> {
  const reader = stream.getReader()
  let out = new Uint8Array(size)
  let o = 0
  for (;;) {
    const r = await reader.read()
    if (r.done) break
    const c = r.value
    if (o + c.length > out.length) {
      const grown = new Uint8Array(Math.max(out.length * 2, o + c.length))
      grown.set(out.subarray(0, o))
      out = grown
    }
    out.set(c, o)
    o += c.length
    onBytes(o)
  }
  return o === out.length ? out : out.subarray(0, o)
}

const OWN_ERRORS = new Set([MSG_TRUNCATED, MSG_UNKNOWN_FORMAT])

function inputError(input: InputSource, e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e)
  return new Error(
    OWN_ERRORS.has(msg) ? `${input.name}: ${msg}` : `${input.name}: ${MSG_TRUNCATED} (${msg})`,
  )
}

/** Read one input into its kept entries. Retries gzip with fflate if the native decoder fails. */
async function collect(
  input: InputSource,
  onBytes: (n: number) => void,
  notes: string[],
): Promise<ArchiveEntry[]> {
  const format = await sniffFormat(input.stream())
  if (!format) {
    const path = input.name.normalize('NFC')
    if (!shouldKeep(path, input.size)) return []
    return [{ path, bytes: await readAll(input.stream(), input.size, onBytes) }]
  }
  const run = async (gunzip: 'native' | 'fflate') => {
    const out: ArchiveEntry[] = []
    for await (const e of walkArchive(input.stream(), shouldKeep, { onProgress: onBytes, gunzip }))
      out.push(e)
    return out
  }
  try {
    return await run('native')
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    // Native decoders (Chrome, Node) reject concatenated gzip members as "trailing junk".
    // fflate handles them; other errors are real corruption, so don't read the file twice.
    if (format !== 'gzip' || OWN_ERRORS.has(msg) || !/junk|trailing/i.test(msg))
      throw inputError(input, e)
    notes.push(`${input.name}: 기본 gzip 해제에 실패해 다른 방식으로 다시 읽었습니다.`)
    try {
      return await run('fflate')
    } catch (e2) {
      throw inputError(input, e2)
    }
  }
}

type Counts = Record<string, number>

function addCounts(into: Counts, from: object) {
  for (const [k, v] of Object.entries(from)) if (typeof v === 'number') into[k] = (into[k] ?? 0) + v
}

export async function parseInputs(
  inputs: InputSource[],
  opts: ParseInputsOptions = {},
  onProgress?: (p: Progress) => void,
): Promise<ParseResult> {
  const report = (p: Progress) => onProgress?.(p)
  const decoder = new TextDecoder('utf-8')
  const notes: string[] = []

  const jsonHistory: { path: string; data: unknown }[] = []
  const htmlHistory: { path: string; bytes: Uint8Array | null }[] = []
  const namedSubs: { path: string; text: string }[] = []
  const sniffedSubs: { path: string; text: string }[] = []

  const totalBytes = inputs.reduce((s, i) => s + i.size, 0)
  let base = 0
  for (const input of inputs) {
    const onBytes = (n: number) => {
      const bytesRead = base + Math.min(n, input.size)
      report({
        stage: 'read',
        detail: input.name,
        bytesRead,
        totalBytes,
        percent: totalBytes ? (bytesRead / totalBytes) * 100 : 100,
      })
    }
    onBytes(0)
    const entries: (ArchiveEntry | null)[] = await collect(input, onBytes, notes)
    base += input.size
    onBytes(0)

    for (let i = 0; i < entries.length; i++) {
      const { path, bytes } = entries[i]!
      entries[i] = null
      const kind = kindFromName(path)
      if (kind === 'other') continue
      const name = basename(path)
      if (/\.json$/i.test(name)) {
        if (kind === 'subscriptions') continue
        let data: unknown
        try {
          data = JSON.parse(decoder.decode(bytes))
        } catch {
          if (kind === 'history') throw new Error(`${path} 파일이 올바른 JSON이 아닙니다.`)
          continue
        }
        if (kind === 'history' || looksLikeWatchHistory(data)) jsonHistory.push({ path, data })
      } else if (/\.html?$/i.test(name)) {
        if (kind === 'subscriptions') continue
        const head = decoder.decode(bytes.subarray(0, HTML_SNIFF_BYTES))
        if (kind === 'history' || looksLikeWatchHistoryHtml(head)) htmlHistory.push({ path, bytes })
      } else {
        if (kind === 'history') continue
        const text = decoder.decode(bytes)
        if (kind === 'subscriptions') namedSubs.push({ path, text })
        else if (looksLikeSubscriptions(text)) sniffedSubs.push({ path, text })
      }
    }
  }

  const historyFormat: HistoryFormat | null = jsonHistory.length
    ? 'json'
    : htmlHistory.length
      ? 'html'
      : null
  if (!historyFormat) throw new Error(MSG_NO_HISTORY)
  const subs = namedSubs[0] ?? sniffedSubs[0]
  if (!subs) throw new Error(MSG_NO_SUBS)

  const events: WatchEvent[] = []
  const counts: Counts = { total: 0, kept: 0, ads: 0, music: 0, nonWatch: 0, unknownChannel: 0 }
  const historyPaths: string[] = []
  const take = (r: ReturnType<typeof parseWatchHistory>) => {
    for (const e of r.events) events.push(e)
    addCounts(counts, r.counts)
  }

  if (historyFormat === 'json') {
    if (htmlHistory.length) notes.push(NOTE_BOTH_FORMATS)
    htmlHistory.length = 0
    for (const h of jsonHistory) {
      report({ stage: 'history', detail: h.path })
      take(parseWatchHistory(h.data, { includeMusic: opts.includeMusic }))
      h.data = null
      historyPaths.push(h.path)
    }
  } else {
    for (const h of htmlHistory) {
      report({ stage: 'history', detail: h.path })
      const html = decoder.decode(h.bytes!)
      h.bytes = null
      const raw = parseHistoryHtml(html, { fallbackTzOffsetMinutes: opts.fallbackTzOffsetMinutes })
      take(parseWatchHistory(raw, { includeMusic: opts.includeMusic }))
      historyPaths.push(h.path)
    }
  }
  jsonHistory.length = 0
  htmlHistory.length = 0

  report({ stage: 'subscriptions', detail: subs.path })
  const subscriptions: Subscription[] = parseSubscriptions(subs.text)

  const result: ParseResult = {
    events,
    subscriptions,
    counts: counts as unknown as ParseCounts,
    sources: { history: historyPaths.join(', '), subscriptions: subs.path },
    historyFormat,
    notes,
  }
  report({ stage: 'done' })
  return result
}
