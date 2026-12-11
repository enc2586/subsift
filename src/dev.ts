// Dev-only page: dumps per-channel stats as a table and to the console.
import { parseInWorker } from './lib/parse-client'
import { sortChannels } from './lib/stats'

const filesEl = document.querySelector<HTMLInputElement>('#files')!
const musicEl = document.querySelector<HTMLInputElement>('#music')!
const statusEl = document.querySelector<HTMLElement>('#status')!
const countsEl = document.querySelector<HTMLElement>('#counts')!
const outEl = document.querySelector<HTMLElement>('#out')!

const BARS = '▁▂▃▄▅▆▇█'

function spark(values: number[]): string {
  const max = Math.max(...values, 0)
  if (max === 0) return BARS[0].repeat(values.length)
  return values
    .map((v) => (v === 0 ? BARS[0] : BARS[Math.min(7, Math.ceil((v / max) * 7))]))
    .join('')
}

function ymd(ms: number | null): string {
  return ms == null ? '' : new Date(ms).toISOString().slice(0, 10)
}

const COLUMNS = [
  'title',
  'suggestion',
  'totalWatches',
  'watches90d',
  'watches365d',
  'uniqueVideos',
  'lastWatchedAt',
  'share365d',
  'rank365d',
  'shortsRatio',
  'monthly',
] as const

async function run() {
  const files = Array.from(filesEl.files ?? [])
  if (files.length === 0) return
  statusEl.className = ''
  statusEl.textContent = '읽는 중…'
  countsEl.textContent = ''
  outEl.replaceChildren()
  const t0 = performance.now()
  try {
    const done = await parseInWorker(files, { includeMusic: musicEl.checked }, (p) => {
      const secs = ((performance.now() - t0) / 1000).toFixed(1)
      const pct = p.percent != null ? ` ${p.percent.toFixed(1)}%` : ''
      const mb =
        p.bytesRead != null && p.totalBytes != null
          ? ` (${(p.bytesRead / 1e6).toFixed(0)} / ${(p.totalBytes / 1e6).toFixed(0)} MB)`
          : ''
      statusEl.textContent = `${p.stage}${pct}${mb} · ${secs}s${p.detail ? ' · ' + p.detail : ''}`
    })
    const elapsed = Math.round(performance.now() - t0)
    statusEl.textContent = `완료 (${elapsed} ms)`
    const { counts, sources, historyFormat, notes, subscriptionCount, eventCount } = done.parsed
    countsEl.textContent =
      JSON.stringify(
        { ...counts, subscriptionCount, eventCount, historyFormat, sources, notes },
        null,
        2,
      ) + `\nparse+stats: ${elapsed} ms`
    const rows = sortChannels(done.stats.channels, 'suggestion').map((c) => ({
      title: c.title,
      suggestion: c.suggestion,
      totalWatches: c.stats.totalWatches,
      watches90d: c.stats.watches90d,
      watches365d: c.stats.watches365d,
      uniqueVideos: c.stats.uniqueVideos,
      lastWatchedAt: ymd(c.stats.lastWatchedAt),
      share365d: (c.stats.share365d * 100).toFixed(1) + '%',
      rank365d: c.stats.rank365d,
      shortsRatio: (c.stats.shortsRatio * 100).toFixed(0) + '%',
      monthly: spark(c.stats.monthly),
    }))
    console.table(rows)
    console.log(`parse elapsed: ${elapsed} ms`)

    const table = document.createElement('table')
    const head = table.createTHead().insertRow()
    for (const col of COLUMNS) {
      const th = document.createElement('th')
      th.textContent = col
      head.appendChild(th)
    }
    const body = table.createTBody()
    for (const r of rows) {
      const tr = body.insertRow()
      for (const col of COLUMNS) {
        const td = tr.insertCell()
        td.textContent = String(r[col])
        if (col === 'monthly') td.className = 'spark'
      }
    }
    outEl.appendChild(table)
  } catch (e) {
    statusEl.className = 'err'
    statusEl.textContent = e instanceof Error ? e.message : String(e)
  }
}

filesEl.addEventListener('change', run)
musicEl.addEventListener('change', run)
