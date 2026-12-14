/**
 * Port for this checkout's review server (AGENTS.md, "검토용 서버"), used locally and on the tailnet.
 *
 * Several worktrees may run one at the same time, so the port is derived from the checkout folder:
 * the same folder always gets the same port and different folders almost always differ. It stays
 * clear of 4180 (the tablet's cloud/ server) and the tailnet's 443 and 8443.
 *
 * Run it to print the port: node scripts/review-port.ts
 */
import { createHash } from 'node:crypto'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

const hash = createHash('sha256').update(ROOT).digest().readUInt32BE(0)
// 5300–5898, even numbers. Same numbers as before (the old e2e dev port + 1000), so links still work.
export const REVIEW_PORT = 5300 + (hash % 300) * 2

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(REVIEW_PORT)
