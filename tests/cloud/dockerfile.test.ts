/**
 * The runtime image copies only cloud/ and the few files outside it that the server imports. A file
 * missing from those COPY lines makes the container crash on start, so this follows the server's
 * imports and checks each one is copied.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, normalize, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '../..')

/** Relative imports and re-exports that stay after type stripping (not `import type`). */
function runtimeImports(file: string): string[] {
  const src = readFileSync(join(ROOT, file), 'utf8')
  const out: string[] = []
  for (const m of src.matchAll(/^(?:import|export)\s+(?!type\b)[^'"]*?from\s+'(\.[^']+)'/gm)) {
    out.push(normalize(join(dirname(file), m[1])))
  }
  return out
}

/** Every file outside cloud/ that the server loads, following imports from cloud/*.ts. */
function serverFilesOutsideCloud(): string[] {
  const seen = new Set<string>()
  const queue = readdirSync(join(ROOT, 'cloud'))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `cloud/${f}`)
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    queue.push(...runtimeImports(file))
  }
  return [...seen].filter((f) => !f.startsWith('cloud/')).sort()
}

/** Paths the runtime stage copies from the build context. */
function copiedInRuntime(): string[] {
  const dockerfile = readFileSync(join(ROOT, 'Dockerfile'), 'utf8')
  const runtime = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '))
  const paths: string[] = []
  for (const m of runtime.matchAll(/^COPY (?!--from)(.+)$/gm)) {
    const parts = m[1].trim().split(/\s+/)
    paths.push(...parts.slice(0, -1).map((p) => relative(ROOT, join(ROOT, p))))
  }
  return paths
}

describe('Dockerfile', () => {
  it('copies every file outside cloud/ that the server imports', () => {
    const copied = copiedInRuntime()
    const needed = serverFilesOutsideCloud()
    expect(needed.length).toBeGreaterThan(0)
    for (const file of needed) {
      expect(
        copied.some((p) => p === file || file.startsWith(`${p}/`)),
        file,
      ).toBe(true)
    }
  })
})
