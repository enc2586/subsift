/**
 * Ports for the e2e servers, one pair per checkout.
 *
 * Several checkouts (worktrees) may run e2e at the same time on one machine. Fixed ports made them
 * collide or, worse, test each other's server. The pair is derived from the checkout folder, so
 * the same folder always gets the same ports and different folders almost always differ. It must
 * be deterministic: Playwright evaluates the config again in every worker process.
 *
 * E2E_PORT=<n> overrides it (dev server on n, preview on n + 1), e.g. after a rare clash.
 */
import { createHash } from 'node:crypto'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

function basePort(): number {
  const fixed = Number(process.env.E2E_PORT)
  if (Number.isInteger(fixed) && fixed > 0) return fixed
  const hash = createHash('sha256').update(ROOT).digest().readUInt32BE(0)
  // 4300–4899, even numbers only: away from 4173/4174 (vite defaults) and 4180 (the tablet's cloud/ server).
  return 4300 + (hash % 300) * 2
}

export const DEV_PORT = basePort()
export const PREVIEW_PORT = DEV_PORT + 1
/** A numeric host: `localhost` may resolve to IPv6 only, and then 127.0.0.1 is refused. */
export const HOST = '127.0.0.1'
/** Dev server (most specs). */
export const ORIGIN = `http://${HOST}:${DEV_PORT}`
/** Production build in dist-e2e/ (e2e/pwa.spec.ts). */
export const PREVIEW_ORIGIN = `http://${HOST}:${PREVIEW_PORT}`
