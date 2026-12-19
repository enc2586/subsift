/**
 * Keeps tabs of the app (the installed app and browser tabs) on one IndexedDB in step. Each write
 * that changes what other tabs show posts a message once it is stored; a tab that hears it re-reads
 * IndexedDB. Without BroadcastChannel nothing is sent, and each tab still refuses writes that would
 * break what is stored (db.ts: locked channels, the delete guard).
 *
 * Web Locks tell which tabs are open, so undo can leave another open tab's decisions to that tab
 * and still take back those of a tab that is gone (ownsEntry).
 */

/** What changed in IndexedDB. */
export type TabMessageType = 'decisions-changed' | 'unsubscribed' | 'imported' | 'cleared'

export interface TabMessage {
  type: TabMessageType
  /** TAB_ID of the sender. */
  from: string
}

/**
 * What a tab does when it hears a message: re-read decisions, the undo count and unsubscribed
 * channels (DeckState.reload); load the new import; or drop everything (the data is gone).
 */
export type TabAction = 'reload-deck' | 'reload-import' | 'cleared'

const ACTIONS: Record<TabMessageType, TabAction> = {
  'decisions-changed': 'reload-deck',
  unsubscribed: 'reload-deck',
  imported: 'reload-import',
  cleared: 'cleared',
}

/** The action for a received message; null for this tab's own messages and anything else. */
export function actionFor(data: unknown, self: string): TabAction | null {
  if (typeof data !== 'object' || data === null) return null
  const { type, from } = data as Partial<Record<keyof TabMessage, unknown>>
  if (typeof from !== 'string' || from === self || typeof type !== 'string') return null
  return Object.hasOwn(ACTIONS, type) ? ACTIONS[type as TabMessageType] : null
}

/**
 * Whether this tab may undo a history entry written by tab `tab`: its own, one written before tabs
 * were recorded, or one of a tab that is no longer open. `live` is the open tabs, or null when the
 * browser cannot tell (then any tab may undo any entry, as before tabs were recorded).
 */
export function ownsEntry(
  tab: string | undefined,
  self: string,
  live: ReadonlySet<string> | null,
): boolean {
  return tab === undefined || tab === self || live === null || !live.has(tab)
}

function newId(): string {
  // getRandomValues works outside secure contexts too (randomUUID does not).
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** This page's id, new on every load. */
export const TAB_ID = newId()

const CHANNEL = 'subsift'
const LOCK_PREFIX = 'subsift-tab:'

let channel: BroadcastChannel | null | undefined
const handlers = new Set<(action: TabAction) => void>()

function open(): BroadcastChannel | null {
  if (channel !== undefined) return channel
  channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null
  if (channel) {
    channel.onmessage = (e: MessageEvent) => {
      const action = actionFor(e.data, TAB_ID)
      if (action) for (const h of handlers) h(action)
    }
    // Node (tests) only: an open channel would keep the process alive.
    ;(channel as { unref?: () => void }).unref?.()
  }
  return channel
}

/** Tells the other tabs that `type` happened. Call once the write is stored. */
export function announce(type: TabMessageType): void {
  try {
    open()?.postMessage({ type, from: TAB_ID } satisfies TabMessage)
  } catch {
    // Another tab only misses a refresh; its own writes are still checked against what is stored.
  }
}

/** Calls `handler` for each message from another tab. Returns the unsubscribe function. */
export function onTabMessage(handler: (action: TabAction) => void): () => void {
  open()
  handlers.add(handler)
  return () => handlers.delete(handler)
}

let holding = false

/**
 * The ids of the tabs open now (each holds a Web Lock named after its id for as long as it lives),
 * or null without Web Locks.
 */
export async function liveTabs(): Promise<ReadonlySet<string> | null> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks
  if (!locks) return null
  try {
    if (!holding) {
      holding = true
      // Held until the page goes away; the callback's promise never settles.
      void locks.request(LOCK_PREFIX + TAB_ID, () => new Promise<never>(() => {}))
    }
    const { held = [] } = await locks.query()
    const ids = held
      .map((l) => l.name ?? '')
      .filter((n) => n.startsWith(LOCK_PREFIX))
      .map((n) => n.slice(LOCK_PREFIX.length))
    return new Set([...ids, TAB_ID])
  } catch {
    return null
  }
}
