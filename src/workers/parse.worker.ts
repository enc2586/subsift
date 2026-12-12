import { parseInputs } from '../lib/parse-files'
import type { InputSource, Progress } from '../lib/parse-files'
import { computeStats } from '../lib/stats'
import { LocalizedError } from '../lib/i18n/msg'
import type { ParseRequest, WorkerResponse } from './messages'

const PROGRESS_INTERVAL_MS = 100

function post(msg: WorkerResponse) {
  self.postMessage(msg)
}

/** Forward progress at most ~10/s, but always pass stage changes through. */
function throttled(): (p: Progress) => void {
  let last = 0
  let lastKey = ''
  return (p) => {
    const now = performance.now()
    const key = `${p.stage}|${p.detail ?? ''}`
    if (key === lastKey && now - last < PROGRESS_INTERVAL_MS) return
    last = now
    lastKey = key
    post({ type: 'progress', progress: p })
  }
}

self.onmessage = async (ev: MessageEvent<ParseRequest>) => {
  const req = ev.data
  if (req.type !== 'parse') return
  try {
    const inputs: InputSource[] = req.files.map((f) => ({
      name: f.name,
      size: f.size,
      stream: () => f.stream(),
    }))
    const parsed = await parseInputs(
      inputs,
      { includeMusic: req.includeMusic, fallbackTzOffsetMinutes: req.tzOffsetMinutes },
      throttled(),
    )
    const stats = computeStats(parsed.events, parsed.subscriptions, {
      tzOffsetMinutes: req.tzOffsetMinutes,
    })
    post({
      type: 'done',
      parsed: {
        counts: parsed.counts,
        sources: parsed.sources,
        historyFormat: parsed.historyFormat,
        notes: parsed.notes,
        subscriptionCount: parsed.subscriptions.length,
        eventCount: parsed.events.length,
      },
      stats,
      events: parsed.events,
    })
  } catch (e) {
    post({
      type: 'error',
      message: e instanceof Error ? e.message : String(e),
      ...(e instanceof LocalizedError ? { msg: e.msg } : {}),
    })
  }
}
