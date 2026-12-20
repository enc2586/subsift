// Operator notices through a Discord webhook (DISCORD_WEBHOOK_URL): test-user requests and what
// the registrar did with them. Messages carry counts only, never an email or anything else a
// person sent, so nothing personal leaves for Discord.

const WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/
const TIMEOUT_MS = 5000

export type Notify = (text: string) => void

/** A Discord webhook URL from the environment, or '' (with a warning when set but not one). */
export function discordWebhook(raw: string | undefined, warnings: string[]): string {
  const v = raw?.trim() ?? ''
  if (!v) return ''
  if (WEBHOOK_RE.test(v)) return v
  warnings.push('DISCORD_WEBHOOK_URL must be a https://discord.com/api/webhooks/ URL; ignored')
  return ''
}

/**
 * Posts `text` to the webhook in the background; never throws or waits. No webhook = nothing.
 * Failures are logged by name only (the URL is a secret).
 */
export function createNotify(
  url: string,
  log: (line: string) => void,
  fetchFn: typeof fetch = fetch,
): Notify {
  if (!url) return () => {}
  return (text) => {
    fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // No @everyone or role pings, whatever the text says.
      body: JSON.stringify({ content: text, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).then(
      (res) => {
        if (!res.ok) log(`discord: HTTP ${res.status}`)
      },
      (e: unknown) => log(`discord: ${(e as Error).name}`),
    )
  }
}
