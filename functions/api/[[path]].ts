/**
 * Cloudflare Pages Function for every /api/* request: passes it to the cloud/ server on the
 * backend VM through a Cloudflare Tunnel, so the app keeps calling its own origin (CSP
 * connect-src 'self', host-only session cookies). docs/HOSTING.md "Cloudflare Pages + 백엔드 VM".
 *
 * Settings (Pages project → Settings → Variables and Secrets; values never go in the repository):
 * - API_ORIGIN: the tunnel's public hostname, e.g. https://api-origin.example.com. Leave it unset
 *   on Preview so previews answer 503 instead of spending the production server's quota.
 * - PROXY_SECRET (secret): sent as x-subsift-proxy so the server can tell the proxy's requests
 *   from anyone else's.
 * - ACCESS_CLIENT_ID, ACCESS_CLIENT_SECRET (secrets): the Cloudflare Access service token that
 *   guards the tunnel hostname.
 *
 * Nothing here logs or stores a request.
 */
import { PROXY_HEADERS } from '../../src/lib/cloud-api.ts'

export interface ProxyEnv {
  API_ORIGIN?: string
  PROXY_SECRET?: string
  ACCESS_CLIENT_ID?: string
  ACCESS_CLIENT_SECRET?: string
}

/** The part of the Pages Functions API this file uses (no @cloudflare/workers-types needed). */
interface PagesContext<E> {
  request: Request
  env: E
}
type PagesFunction<E> = (context: PagesContext<E>) => Response | Promise<Response>

type FetchFn = (input: Request | string | URL, init?: RequestInit) => Promise<Response>

/** Headers the browser may send that only Cloudflare or this proxy may set on the way in. */
const DROPPED = new Set([
  'host',
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
  'true-client-ip',
  PROXY_HEADERS.clientIp,
  PROXY_HEADERS.secret,
])

const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** The tunnel origin, or null when it is unset or not an https origin. */
function apiOrigin(value: string | undefined): URL | null {
  try {
    const url = new URL((value ?? '').trim())
    return url.protocol === 'https:' && url.username === '' && url.password === '' ? url : null
  } catch {
    return null
  }
}

export async function proxyRequest(
  request: Request,
  env: ProxyEnv,
  fetchFn: FetchFn = fetch,
): Promise<Response> {
  const origin = apiOrigin(env.API_ORIGIN)
  if (!origin) return json(503, 'unavailable')

  const from = new URL(request.url)
  // Only the path and query move over; the host is always the tunnel's.
  const target = new URL(origin.origin)
  target.pathname = from.pathname
  target.search = from.search

  const headers = new Headers()
  for (const [name, value] of request.headers) {
    // cf-* are Cloudflare's own (CF-Connecting-IP, CF-Ray, …) and Access credentials.
    if (DROPPED.has(name) || name.startsWith('cf-')) continue
    headers.append(name, value)
  }
  const ip = request.headers.get('cf-connecting-ip')?.trim()
  if (ip) headers.set(PROXY_HEADERS.clientIp, ip)
  if (env.PROXY_SECRET) headers.set(PROXY_HEADERS.secret, env.PROXY_SECRET)
  if (env.ACCESS_CLIENT_ID) headers.set('cf-access-client-id', env.ACCESS_CLIENT_ID)
  if (env.ACCESS_CLIENT_SECRET) headers.set('cf-access-client-secret', env.ACCESS_CLIENT_SECRET)

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers,
    body: hasBody ? request.body : null,
    // Sign-in answers with a 302 to Google: the browser must follow it, not this function.
    redirect: 'manual',
    // Streams the request body (Node needs this to send one; Workers ignore it).
    ...(hasBody && request.body ? { duplex: 'half' as const } : {}),
  }
  let res: Response
  try {
    res = await fetchFn(target, init)
  } catch {
    return json(502, 'unavailable')
  }
  // Status, Location and every Set-Cookie go back as the server sent them.
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  })
}

export const onRequest: PagesFunction<ProxyEnv> = ({ request, env }) => proxyRequest(request, env)
