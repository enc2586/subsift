// The operator's Discord channel (DISCORD_WEBHOOK_URL): where test-user requests go. A request is
// the one thing sent there that a person typed (their Google account email), so it goes to this
// webhook only, never to the log.

const WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/
const TIMEOUT_MS = 5000

/** Posts messages in order; true when all of them went. Never throws. */
export type Discord = (messages: string[]) => Promise<boolean>

/** A Discord webhook URL from the environment, or '' (with a warning when set but not one). */
export function discordWebhook(raw: string | undefined, warnings: string[]): string {
  const v = raw?.trim() ?? ''
  if (!v) return ''
  if (WEBHOOK_RE.test(v)) return v
  warnings.push('DISCORD_WEBHOOK_URL must be a https://discord.com/api/webhooks/ URL; ignored')
  return ''
}

/**
 * Posts to the webhook, one message after another so they arrive in order, and stops at the first
 * that fails. No webhook = nothing is posted and the answer is false. Failures are logged by
 * status or error name only (the URL is a secret, the messages are personal).
 */
export function createDiscord(
  url: string,
  log: (line: string) => void,
  fetchFn: typeof fetch = fetch,
): Discord {
  return async (messages) => {
    if (!url) return false
    for (const content of messages) {
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // No @everyone or role pings, whatever the text says.
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        })
        if (!res.ok) {
          log(`discord: HTTP ${res.status}`)
          return false
        }
      } catch (e) {
        log(`discord: ${(e as Error).name}`)
        return false
      }
    }
    return true
  }
}
