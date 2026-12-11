import type { ParseCounts, StatsResult, WatchEvent } from '../lib/types'
import type { HistoryFormat, Progress } from '../lib/parse-files'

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
    notes: string[]
    subscriptionCount: number
    eventCount: number
  }
  stats: StatsResult
  events: WatchEvent[]
}

export interface ErrorMessage {
  type: 'error'
  message: string
}

export type WorkerResponse = ProgressMessage | DoneMessage | ErrorMessage
