/**
 * Which build of the web app is running, and whether the server holds a different one.
 * The record comes from build/version.ts: compiled in as `__BUILD__`, and served as version.json.
 */

export interface BuildInfo {
  /** Changes on every build. */
  id: string
  /** Short git hash; a trailing "+" means uncommitted changes were included. */
  commit: string
  /** Build time, ms since epoch. */
  builtAt: number
}

declare const __BUILD__: BuildInfo

/** The build this page is running. */
export const BUILD: BuildInfo = __BUILD__

export type UpdateStatus =
  | { kind: 'current' }
  | { kind: 'available'; latest: BuildInfo }
  /** version.json could not be read: offline, server down, or no such file (dev server). */
  | { kind: 'unknown' }

export function parseBuildInfo(x: unknown): BuildInfo | null {
  if (typeof x !== 'object' || x === null) return null
  const { id, commit, builtAt } = x as Record<string, unknown>
  if (typeof id !== 'string' || !id || id.length > 80) return null
  if (typeof commit !== 'string' || commit.length > 20) return null
  if (typeof builtAt !== 'number' || !Number.isFinite(builtAt)) return null
  return { id, commit, builtAt }
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** "fe458f9 · 2026-12-12 20:31" (local time) */
export function buildLabel(b: BuildInfo): string {
  const d = new Date(b.builtAt)
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${b.commit} · ${day} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Asks the server for version.json, bypassing every cache (HTTP cache and service worker). */
export async function checkForUpdate(
  doFetch: typeof fetch = fetch,
  current: BuildInfo = BUILD,
): Promise<UpdateStatus> {
  try {
    const res = await doFetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return { kind: 'unknown' }
    const latest = parseBuildInfo(await res.json())
    if (!latest) return { kind: 'unknown' }
    return latest.id === current.id ? { kind: 'current' } : { kind: 'available', latest }
  } catch {
    return { kind: 'unknown' }
  }
}

/**
 * Drops the service worker and its shell cache, then reloads so the page and its service worker
 * are fetched from the server again (main.ts registers the new one). Decisions and settings live
 * in IndexedDB and are not touched. Call only after a check found a newer build: without a
 * network the reload would have nothing to show.
 */
export async function installUpdate(): Promise<void> {
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations()
    await Promise.all(regs.map((r) => r.unregister()))
  }
  if ('caches' in globalThis) {
    const keys = await caches.keys()
    await Promise.all(
      keys.filter((k) => k.startsWith('subsift-shell-')).map((k) => caches.delete(k)),
    )
  }
  location.reload()
}
