import { describe, expect, it } from 'vitest'
import { createNotify, discordWebhook } from '../../cloud/discord.ts'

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

  it('posts the text without pings and logs failures without the URL', async () => {
    const sent: { url: string; body: unknown }[] = []
    const logs: string[] = []
    let fail = false
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) })
      if (fail) throw new TypeError('network')
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch
    const notify = createNotify(URL_OK, (l) => logs.push(l), fetchFn)
    notify('새 요청')
    fail = true
    notify('again')
    await new Promise((r) => setTimeout(r, 0))
    expect(sent[0]).toEqual({
      url: URL_OK,
      body: { content: '새 요청', allowed_mentions: { parse: [] } },
    })
    expect(logs).toEqual(['discord: TypeError'])
    // No webhook: nothing is sent.
    createNotify('', () => {}, fetchFn)('x')
    expect(sent).toHaveLength(2)
  })
})
