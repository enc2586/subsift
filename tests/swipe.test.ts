import { describe, expect, it } from 'vitest'
import {
  armedDir,
  DECISION_OF,
  DIR_OF,
  flyOutOffset,
  isDrag,
  MAX_ROTATION,
  resolveRelease,
  resolveSwipe,
  rotationFor,
  stampOpacity,
  TAP_SLOP,
} from '../src/lib/swipe'

const W = 400
const H = 600

describe('tap vs drag', () => {
  it('small movements are taps', () => {
    expect(isDrag(0, 0)).toBe(false)
    expect(isDrag(5, 5)).toBe(false) // ~7.07px
    expect(isDrag(TAP_SLOP, 0)).toBe(true)
    expect(isDrag(-6, -6)).toBe(true) // ~8.49px
  })
  it('a tap never resolves to a swipe, even with velocity', () => {
    expect(resolveSwipe(3, 2, W, H, 5, 0)).toBeNull()
  })
})

describe('rotationFor', () => {
  it('is proportional to dx', () => {
    expect(rotationFor(0, W)).toBe(0)
    expect(rotationFor(W * 0.1, W)).toBeCloseTo(3)
    expect(rotationFor(-W * 0.2, W)).toBeCloseTo(-6)
  })
  it('clamps to the max', () => {
    expect(rotationFor(W * 5, W)).toBe(MAX_ROTATION)
    expect(rotationFor(-W * 5, W)).toBe(-MAX_ROTATION)
  })
  it('handles zero width', () => {
    expect(rotationFor(100, 0)).toBe(0)
  })
})

describe('resolveSwipe thresholds', () => {
  it('commits right/left beyond 30% of width', () => {
    expect(resolveSwipe(W * 0.31, 0, W, H)).toBe('right')
    expect(resolveSwipe(-W * 0.31, 0, W, H)).toBe('left')
  })
  it('springs back at or below 30%', () => {
    expect(resolveSwipe(W * 0.3, 0, W, H)).toBeNull()
    expect(resolveSwipe(-W * 0.2, 10, W, H)).toBeNull()
  })
  it('commits up beyond 30% of height', () => {
    expect(resolveSwipe(0, -H * 0.31, W, H)).toBe('up')
    expect(resolveSwipe(0, -H * 0.29, W, H)).toBeNull()
  })
  it('never commits down', () => {
    expect(resolveSwipe(0, H, W, H)).toBeNull()
  })
  it('diagonal picks the direction with more normalised progress', () => {
    // 35% width vs 50% height → up
    expect(resolveSwipe(W * 0.35, -H * 0.5, W, H)).toBe('up')
    // 60% width vs 35% height → right
    expect(resolveSwipe(W * 0.6, -H * 0.35, W, H)).toBe('right')
  })
  it('a fast flick commits with less distance', () => {
    expect(resolveSwipe(W * 0.2, 0, W, H, 1, 0)).toBe('right')
    expect(resolveSwipe(-W * 0.2, 0, W, H, -1, 0)).toBe('left')
    expect(resolveSwipe(0, -H * 0.2, W, H, 0, -1)).toBe('up')
  })
  it('a flick against the drag direction or too short does not commit', () => {
    expect(resolveSwipe(W * 0.2, 0, W, H, -1, 0)).toBeNull()
    expect(resolveSwipe(W * 0.05, 0, W, H, 3, 0)).toBeNull()
  })
})

describe('resolveRelease thresholds (finger stopped)', () => {
  const at = (dx: number, dy: number) => resolveRelease(dx, dy, 0, 0, W, H)
  it('commits right/left beyond 30% of width', () => {
    expect(at(W * 0.31, 0)).toBe('right')
    expect(at(-W * 0.31, 0)).toBe('left')
  })
  it('springs back at or below 30%', () => {
    expect(at(W * 0.3, 0)).toBeNull()
    expect(at(-W * 0.2, 10)).toBeNull()
  })
  it('commits up beyond 30% of height', () => {
    expect(at(0, -H * 0.31)).toBe('up')
    expect(at(0, -H * 0.29)).toBeNull()
  })
  it('never commits down', () => {
    expect(at(0, H)).toBeNull()
  })
  it('diagonal picks the direction with more normalised progress', () => {
    // 35% width vs 50% height → up
    expect(at(W * 0.35, -H * 0.5)).toBe('up')
    // 60% width vs 35% height → right
    expect(at(W * 0.6, -H * 0.35)).toBe('right')
  })
})

describe('resolveRelease (momentum projection)', () => {
  it('judges distance alone when the finger stopped', () => {
    expect(resolveRelease(W * 0.31, 0, 0, 0, W, H)).toBe('right')
    expect(resolveRelease(-W * 0.31, 0, 0, 0, W, H)).toBe('left')
    expect(resolveRelease(0, -H * 0.31, 0, 0, W, H)).toBe('up')
    expect(resolveRelease(W * 0.15, 0, 0, 0, W, H)).toBeNull()
  })
  it('a short fast flick commits', () => {
    // 40 px + project(1500 px/s) ≈ 40 + 148 > 120
    expect(resolveRelease(40, 0, 1500, 0, W, H)).toBe('right')
    expect(resolveRelease(0, -40, 0, -2000, W, H)).toBe('up')
  })
  it('a long drag that turns back toward the centre springs back', () => {
    expect(resolveRelease(W * 0.4, 0, -1200, 0, W, H)).toBeNull()
  })
  it('a slow drag released near the centre springs back', () => {
    expect(resolveRelease(30, 0, 300, 0, W, H)).toBeNull()
  })
  it('a tap never commits, and down never commits', () => {
    expect(resolveRelease(2, 2, 5000, 0, W, H)).toBeNull()
    expect(resolveRelease(0, 200, 0, 3000, W, H)).toBeNull()
  })
})

describe('stampOpacity', () => {
  it('fades in with distance and is full at the threshold', () => {
    expect(stampOpacity(0, 0, W, H)).toEqual({ left: 0, right: 0, up: 0 })
    expect(stampOpacity(W * 0.15, 0, W, H).right).toBeCloseTo(0.5)
    expect(stampOpacity(W, 0, W, H).right).toBe(1)
    expect(stampOpacity(-W * 0.3, 0, W, H).left).toBe(1)
  })
  it('shows only the dominant stamp', () => {
    const o = stampOpacity(W * 0.1, -H * 0.3, W, H)
    expect(o.up).toBe(1)
    expect(o.right).toBe(0)
    expect(o.left).toBe(0)
  })
})

describe('flyOutOffset', () => {
  const card = { width: W, height: H }
  const vp = { width: 1200, height: 800 }
  it('moves fully off-screen', () => {
    expect(flyOutOffset('right', card, vp).x).toBeGreaterThan(vp.width / 2 + W / 2)
    expect(flyOutOffset('left', card, vp).x).toBeLessThan(-(vp.width / 2 + W / 2))
    expect(flyOutOffset('up', card, vp).y).toBeLessThan(-(vp.height / 2 + H / 2))
  })
  it('keeps the orthogonal offset', () => {
    expect(flyOutOffset('right', card, vp, { dx: 50, dy: 30 }).y).toBe(30)
    expect(flyOutOffset('up', card, vp, { dx: 40, dy: -200 }).x).toBe(40)
  })
})

describe('direction mapping', () => {
  it('right=keep, left=unsub, up=skip and back', () => {
    expect(DECISION_OF).toEqual({ right: 'keep', left: 'unsub', up: 'skip' })
    for (const [dir, d] of Object.entries(DECISION_OF)) expect(DIR_OF[d]).toBe(dir)
  })
})

describe('armedDir (feedback at the threshold while held)', () => {
  it('arms at the commit line in each direction, not before', () => {
    expect(armedDir(W * 0.29, 0, W, H)).toBeNull()
    expect(armedDir(W * 0.31, 0, W, H)).toBe('right')
    expect(armedDir(-W * 0.31, 0, W, H)).toBe('left')
    expect(armedDir(0, -H * 0.31, W, H)).toBe('up')
    expect(armedDir(0, H * 0.5, W, H)).toBeNull()
  })
  it('stays armed a little way back, so a trembling finger on the line is quiet', () => {
    const line = W * 0.3
    expect(armedDir(line * 0.95, 0, W, H, 'right')).toBe('right')
    expect(armedDir(line * 0.95, 0, W, H, null)).toBeNull()
    expect(armedDir(line * 0.85, 0, W, H, 'right')).toBeNull()
  })
  it('moves to the other direction without passing through disarmed', () => {
    expect(armedDir(0, -H * 0.4, W, H, 'right')).toBe('up')
  })
})
