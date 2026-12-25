import { describe, expect, it } from 'vitest'
import { KO } from '../src/lib/i18n/core'
import {
  formatUploadMeta,
  safeChannelUrl,
  ytChannelUrl,
  ytThumbUrl,
  ytWatchUrl,
} from '../src/lib/youtube-links'

describe('youtube-links', () => {
  it('builds encoded thumbnail, watch, and channel URLs', () => {
    expect(ytThumbUrl('abc_123')).toBe('https://i.ytimg.com/vi/abc_123/mqdefault.jpg')
    expect(ytThumbUrl('a/b?c')).toBe('https://i.ytimg.com/vi/a%2Fb%3Fc/mqdefault.jpg')
    expect(ytWatchUrl('abc_123')).toBe('https://www.youtube.com/watch?v=abc_123')
    expect(ytChannelUrl('UC123')).toBe('https://www.youtube.com/channel/UC123')
  })

  it('normalizes http channel URLs and rejects unsafe schemes', () => {
    expect(safeChannelUrl('UC123', 'http://www.youtube.com/channel/UC123')).toBe(
      'https://www.youtube.com/channel/UC123',
    )
    expect(safeChannelUrl('UC123', 'https://www.youtube.com/@handle')).toBe(
      'https://www.youtube.com/@handle',
    )
    expect(safeChannelUrl('UC123', 'javascript:alert(1)')).toBe(
      'https://www.youtube.com/channel/UC123',
    )
    expect(safeChannelUrl('UC123', '')).toBe('https://www.youtube.com/channel/UC123')
    expect(safeChannelUrl('UC123')).toBe('https://www.youtube.com/channel/UC123')
  })

  it('formats upload metadata with or without view counts', () => {
    const now = Date.UTC(2026, 11, 25)
    const twoDaysAgo = now - 2 * 86_400_000
    expect(formatUploadMeta({ publishedAt: twoDaysAgo }, KO, now)).toBe(
      KO.relative(twoDaysAgo, now),
    )
    expect(formatUploadMeta({ publishedAt: twoDaysAgo, viewCount: 12_500 }, KO, now)).toBe(
      KO.t('card.uploadMeta', {
        views: KO.compact(12_500),
        ago: KO.relative(twoDaysAgo, now),
      }),
    )
  })
})
