import type { ParseCounts, StatsResult, WatchEvent } from '../lib/types'
import type { HistoryFormat, Progress } from '../lib/parse-files'
import type { Msg } from '../lib/i18n/msg'

export interface ParseRequest {
  type: 'parse'
  /** Takeout archives (.zip/.tgz/.tar, split parts allowed) and/or loose JSON/HTML/CSV files. */
  files: File[]
  includeMusic: boolean
  tzOffsetMinutes: number
}

export interface ProgressMessage {
  type: 'progress'
  progress: Progress
}

export interface DoneMessage {
  type: 'done'
  parsed: {
    counts: ParseCounts
    sources: { history: string | null; subscriptions: string | null }
    historyFormat: HistoryFormat
    notes: Msg[]
    subscriptionCount: number
    eventCount: number
  }
  stats: StatsResult
  events: WatchEvent[]
}

export interface ErrorMessage {
  type: 'error'
  message: string
  /** Set when the error is a catalog message, so the page shows it in its own language. */
  msg?: Msg
}

export type WorkerResponse = ProgressMessage | DoneMessage | ErrorMessage
