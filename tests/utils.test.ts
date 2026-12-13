import { describe, expect, it } from 'vitest'
import { cn, tv } from '../src/lib/utils'

describe('cn', () => {
  it('joins and drops falsy values', () => {
    expect(cn('a', null, undefined, ['c'], { d: true, e: false })).toBe('a c d')
  })

  it('lets the later class win within a group', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4')
  })

  it('knows the custom radius scale', () => {
    expect(cn('rounded-md', 'rounded-xl')).toBe('rounded-xl')
    expect(cn('rounded-xs', 'rounded-lg')).toBe('rounded-lg')
  })

  it('knows the custom shadow scale', () => {
    expect(cn('shadow-xs', 'shadow-side')).toBe('shadow-side')
    expect(cn('shadow-side', 'shadow-lg')).toBe('shadow-lg')
  })

  it('knows the custom colors', () => {
    expect(cn('bg-card', 'bg-keep')).toBe('bg-keep')
    expect(cn('text-muted-foreground', 'text-highlight')).toBe('text-highlight')
    expect(cn('border-input', 'border-unsub/45')).toBe('border-unsub/45')
  })

  it('keeps size and color text utilities apart', () => {
    expect(cn('text-sm', 'text-muted-foreground')).toBe('text-sm text-muted-foreground')
  })
})

describe('tv', () => {
  it('merges variants with the custom theme', () => {
    const v = tv({
      base: 'rounded-md bg-card shadow-xs',
      variants: { raised: { true: 'bg-keep shadow-side' } },
    })
    expect(v({ raised: true })).toBe('rounded-md bg-keep shadow-side')
  })
})
