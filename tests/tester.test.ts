import { describe, expect, it } from 'vitest'
import { readTester, TESTER_KEY, testerRequestHref, writeTester } from '../src/lib/tester'

function memory(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

describe('tester flag', () => {
  it('remembers and forgets registration', () => {
    const s = memory()
    expect(readTester(s)).toBe(false)
    writeTester(s, true)
    expect(s.getItem(TESTER_KEY)).toBe('1')
    expect(readTester(s)).toBe(true)
    writeTester(s, false)
    expect(readTester(s)).toBe(false)
  })

  it('survives storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readTester(broken)).toBe(false)
    expect(() => writeTester(broken, true)).not.toThrow()
  })
})

describe('testerRequestHref', () => {
  const mail = { subject: 'Subsift 등록 요청', body: '등록해 주세요.\n\n이메일: ' }

  it('drafts a mail for a mailto: contact', () => {
    const href = testerRequestHref('mailto:op@example.com', mail)
    expect(href.startsWith('mailto:op@example.com?')).toBe(true)
    expect(href).not.toContain('+')
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('subject')).toBe(mail.subject)
    expect(params.get('body')).toBe(mail.body)
  })

  it('keeps the contact’s own mailto parameters and replaces subject and body', () => {
    const href = testerRequestHref('mailto:op@example.com?cc=b@example.com&subject=old', mail)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('cc')).toBe('b@example.com')
    expect(params.get('subject')).toBe(mail.subject)
  })

  it('opens an https contact as is and drops anything else', () => {
    expect(testerRequestHref(' https://open.kakao.com/o/test ', mail)).toBe(
      'https://open.kakao.com/o/test',
    )
    expect(testerRequestHref('', mail)).toBe('')
    expect(testerRequestHref('javascript:alert(1)', mail)).toBe('')
    expect(testerRequestHref('http://example.com', mail)).toBe('')
  })
})
