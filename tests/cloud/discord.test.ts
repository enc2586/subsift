import { describe, expect, it } from 'vitest'
import { createDiscord, discordWebhook } from '../../cloud/discord.ts'

const URL_OK = 'https://discord.com/api/webhooks/123456/test-token_x'

describe('Discord notices', () => {
  it('accepts only Discord webhook URLs', () => {
    const warnings: string[] = []
    expect(discordWebhook(` ${URL_OK} `, warnings)).toBe(URL_OK)
    expect(discordWebhook('', warnings)).toBe('')
    expect(warnings).toEqual([])
    expect(discordWebhook('https://evil.example/api/webhooks/1/x', warnings)).toBe('')
    expect(discordWebhook('http://discord.com/api/webhooks/1/x', warnings)).toBe('')
    expect(warnings).toHaveLength(2)
  })

  it('posts messages in order without pings, and stops at the first failure', async () => {
    const sent: { url: string; body: unknown }[] = []
    const logs: string[] = []
    let status = 204
    let fail = false
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) })
      if (fail) throw new TypeError('network')
      return new Response(null, { status })
    }) as unknown as typeof fetch
    const discord = createDiscord(URL_OK, (l) => logs.push(l), fetchFn)
    expect(await discord(['first', 'second'])).toBe(true)
    expect(sent).toEqual([
      { url: URL_OK, body: { content: 'first', allowed_mentions: { parse: [] } } },
      { url: URL_OK, body: { content: 'second', allowed_mentions: { parse: [] } } },
    ])
    status = 429
    expect(await discord(['a', 'b'])).toBe(false)
    expect(sent).toHaveLength(3)
    fail = true
    expect(await discord(['c'])).toBe(false)
    expect(logs).toEqual(['discord: HTTP 429', 'discord: TypeError'])
    // No webhook: nothing is sent.
    expect(await createDiscord('', () => {}, fetchFn)(['x'])).toBe(false)
    expect(sent).toHaveLength(4)
  })
})
