import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Every component that calls `setPointerCapture` must guard it with `try/catch` (synthetic or
 * already-ended pointers throw InvalidStateError) and bind `onlostpointercapture` so pressed/drag
 * state cannot get stuck if capture is lost without pointerup/pointercancel.
 */

const SRC = new URL('../src/', import.meta.url).pathname

const captureFiles = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.svelte'))
  .filter((f) => readFileSync(`${SRC}${f}`, 'utf8').includes('setPointerCapture'))

describe('pointer capture safety', () => {
  it('guards every setPointerCapture call with try/catch and binds onlostpointercapture', () => {
    expect(captureFiles).toContain('ui/Slider.svelte')
    for (const file of captureFiles) {
      const src = readFileSync(`${SRC}${file}`, 'utf8')
      expect(src, `${file}: try/catch around setPointerCapture`).toMatch(
        /try\s*\{[^}]*setPointerCapture\([^)]*\)\s*\}\s*catch/,
      )
      expect(src, `${file}: onlostpointercapture binding`).toMatch(/\bonlostpointercapture=/)
    }
  })
})
