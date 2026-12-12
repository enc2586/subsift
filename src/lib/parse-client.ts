import type { Progress } from './parse-files'
import { LocalizedError } from './i18n/msg'
import type { DoneMessage, ParseRequest, WorkerResponse } from '../workers/messages'

export function parseInWorker(
  files: File[],
  opts: { includeMusic: boolean; tzOffsetMinutes?: number },
  onProgress?: (p: Progress) => void,
): Promise<DoneMessage> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/parse.worker.ts', import.meta.url), {
      type: 'module',
    })
    const finish = () => worker.terminate()
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const m = ev.data
      if (m.type === 'progress') onProgress?.(m.progress)
      else if (m.type === 'done') {
        finish()
        resolve(m)
      } else {
        finish()
        reject(m.msg ? new LocalizedError(m.msg) : new Error(m.message))
      }
    }
    worker.onerror = (ev) => {
      finish()
      reject(new Error(ev.message || 'worker error'))
    }
    const req: ParseRequest = {
      type: 'parse',
      files,
      includeMusic: opts.includeMusic,
      tzOffsetMinutes: opts.tzOffsetMinutes ?? -new Date().getTimezoneOffset(),
    }
    worker.postMessage(req)
  })
}
