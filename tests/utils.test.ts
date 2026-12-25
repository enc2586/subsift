import { describe, expect, it } from 'vitest'
import { cn, tv } from '../src/lib/utils'

describe('cn', () => {
  it('joins and drops falsy values', () => {
    expect(cn('a', null, undefined, ['c'], { d: true, e: false })).toBe('a c d')
  })

  it('lets the later class win within a group', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4')
  })

  it('knows the custom type scale: a size replaces a size and is not taken for a color', () => {
    expect(cn('text-sm', 'text-22')).toBe('text-22')
    expect(cn('text-22', 'text-muted-foreground')).toBe('text-22 text-muted-foreground')
  })

  it('knows the custom shadow scale', () => {
    expect(cn('shadow-xs', 'shadow-side')).toBe('shadow-side')
    expect(cn('shadow-side', 'shadow-lg')).toBe('shadow-lg')
  })

  it('knows the custom line heights and letter spacing', () => {
    expect(cn('leading-snug', 'leading-compact')).toBe('leading-compact')
    expect(cn('tracking-snug', 'tracking-wide')).toBe('tracking-wide')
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
