/**
 * Messages to translate later, without any catalog: what pure modules return or throw instead of
 * finished text. Kept apart from `core.ts` so the parse worker (which only throws these and posts
 * them to the page) doesn't bundle the Korean catalog.
 */
import type { MessageKey, ParamArgs, ParamValue } from './core'

/**
 * A message to translate later, so the UI renders it in whatever language is current (and
 * re-renders when the language changes).
 */
export interface Msg {
  key: MessageKey
  params?: Record<string, ParamValue>
}

/** Builds a `Msg`, type-checking the params against the Korean template. */
export function msg<K extends MessageKey>(key: K, ...args: ParamArgs<K>): Msg {
  const params = args[0]
  return params && Object.keys(params).length ? { key, params } : { key }
}

export function isMsg(v: unknown): v is Msg {
  return typeof v === 'object' && v !== null && typeof (v as Msg).key === 'string'
}

/** Set by `core.ts` when it loads: Korean text for `LocalizedError.message`. */
let errorText: (m: Msg) => string = (m) => m.key

export function setErrorText(f: (m: Msg) => string): void {
  errorText = f
}

/**
 * An error whose text is a catalog message. Show it with `errorText()` / `I18n.error`.
 * `message` is the Korean text (logs, tests) wherever the catalog is loaded, else the key.
 */
export class LocalizedError extends Error {
  readonly msg: Msg
  constructor(m: Msg, options?: ErrorOptions) {
    super(undefined, options)
    this.name = 'LocalizedError'
    this.msg = m
    Object.defineProperty(this, 'message', {
      get: () => errorText(m),
      configurable: true,
      enumerable: false,
    })
  }
}
