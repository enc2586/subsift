import { randomBytes } from 'node:crypto'
import { createGzip, gzipSync } from 'node:zlib'
import { Zip, ZipDeflate, ZipPassThrough, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { detectFormat, sniffFormat, walkArchive } from '../src/lib/archive'
import { KO } from '../src/lib/i18n/core'

const MSG_TRUNCATED = KO.t('archive.truncated')
import type { EntryInfo, WalkOptions } from '../src/lib/archive'

// ── tiny tar writer ──────────────────────────────────────────────────────

const enc = new TextEncoder()

function octal(n: number, len: number): string {
  return n.toString(8).padStart(len - 1, '0') + '\0'
}

interface HeaderOpts {
  type?: string
  prefix?: string
  gnu?: boolean
  /** Write the size field as GNU base-256. */
  base256?: boolean
}

function tarHeader(name: string, size: number, o: HeaderOpts = {}): Uint8Array {
  const h = new Uint8Array(512)
  const put = (s: string | Uint8Array, off: number, max: number) => {
    const b = typeof s === 'string' ? enc.encode(s) : s
    h.set(b.subarray(0, max), off)
  }
  put(name, 0, 100)
  put(octal(0o644, 8), 100, 8)
  put(octal(0, 8), 108, 8)
  put(octal(0, 8), 116, 8)
  if (o.base256) {
    h[124] = 0x80
    let v = size
    for (let i = 135; i > 124; i--) {
      h[i] = v % 256
      v = Math.floor(v / 256)
    }
  } else put(octal(size, 12), 124, 12)
  put(octal(1_700_000_000, 12), 136, 12)
  put(o.type ?? '0', 156, 1)
  if (o.gnu) put('ustar  \0', 257, 8)
  else {
    put('ustar\0', 257, 6)
    put('00', 263, 2)
  }
  if (o.prefix) put(o.prefix, 345, 155)
  h.fill(0x20, 148, 156)
  let sum = 0
  for (const b of h) sum += b
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8)
  return h
}

const pad = (n: number) => new Uint8Array((512 - (n % 512)) % 512)

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`
  const bl = enc.encode(body).length
  let n = bl + 1
  while (String(n).length + bl !== n) n++
  return `${n}${body}`
}

type TarPart = Uint8Array | { zeros: number }

function tarFile(
  name: string,
  data: Uint8Array | { zeros: number },
  o: HeaderOpts = {},
): TarPart[] {
  const size = data instanceof Uint8Array ? data.length : data.zeros
  return [tarHeader(name, size, o), data, pad(size)]
}

function paxFile(
  path: string,
  data: Uint8Array | { zeros: number },
  global = false,
  o: HeaderOpts = {},
): TarPart[] {
  const recs = enc.encode(paxRecord('path', path) + paxRecord('mtime', '1700000000.5'))
  return [
    tarHeader(global ? 'pax_global_header' : 'PaxHeaders/x', recs.length, {
      type: global ? 'g' : 'x',
    }),
    recs,
    pad(recs.length),
    ...tarFile('truncated-ascii-name', data, o),
  ]
}

function gnuLongFile(path: string, data: Uint8Array): TarPart[] {
  const nameBytes = enc.encode(path + '\0')
  return [
    tarHeader('././@LongLink', nameBytes.length, { type: 'L', gnu: true }),
    nameBytes,
    pad(nameBytes.length),
    ...tarFile(path.slice(0, 99), data, { gnu: true }),
  ]
}

function concatParts(parts: TarPart[]): Uint8Array {
  const total = parts.reduce((s, p) => s + (p instanceof Uint8Array ? p.length : p.zeros), 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    if (p instanceof Uint8Array) out.set(p, o)
    o += p instanceof Uint8Array ? p.length : p.zeros
  }
  return out
}

const END = new Uint8Array(1024)

// ── fixtures ─────────────────────────────────────────────────────────────

const ROOT = 'Takeout/YouTube 및 YouTube Music'
const HIST_PATH = `${ROOT}/시청 기록/시청 기록.html`
const SUBS_PATH = `${ROOT}/구독정보/구독정보.csv`
const LONG_PATH = `${ROOT}/music (library and uploads)/music library songs.csv`
const VIDEO_PATH = `${ROOT}/동영상/아주 긴 동영상 제목 - 2024 여름 여행 브이로그.mp4`
const VIDEO_SIZE = 50 * 1024 * 1024

const histBytes = strToU8('<html>history 시청</html>')
const subsBytes = strToU8('Channel Id,Channel Url,Channel Title\nUC1,u,채널\n')
const songBytes = strToU8('Song,Artist\nA,B\n')
const ascii = strToU8('hello')

function buildTar(): Uint8Array {
  const longPrefix = 'Takeout/' + 'p'.repeat(120)
  return concatParts([
    ...paxFile('', new Uint8Array(0), true).slice(0, 3), // global header only
    tarHeader('Takeout/', 0, { type: '5' }),
    ...tarFile('Takeout/archive_browser.html', ascii),
    // ustar prefix + name
    ...tarFile('plain.csv', ascii, { prefix: longPrefix }),
    // PAX path, written as NFD to check normalization
    ...paxFile(HIST_PATH.normalize('NFD'), histBytes),
    ...paxFile(SUBS_PATH, subsBytes),
    // GNU long name
    ...gnuLongFile(LONG_PATH, songBytes),
    // symlink with a bogus size: must not consume data
    tarHeader('Takeout/link', 0, { type: '2' }),
    // empty PAX header must not leak into the next entry
    tarHeader('PaxHeaders/v', 0, { type: 'x' }),
    ...tarFile('Takeout/a.json', ascii),
    // the big video: Korean PAX path, size in base-256
    ...paxFile(VIDEO_PATH, { zeros: VIDEO_SIZE }, false, { base256: true }),
    END,
  ])
}

const KEEP_RE = /\.(csv|html)$/

function streamOf(bytes: Uint8Array, chunk = 64 * 1024): ReadableStream<Uint8Array> {
  let o = 0
  return new ReadableStream<Uint8Array>({
    pull(ctl) {
      if (o >= bytes.length) return ctl.close()
      ctl.enqueue(bytes.slice(o, o + chunk))
      o += chunk
    },
  })
}

async function walk(bytes: Uint8Array, opts: WalkOptions = {}, chunk?: number) {
  const seen: EntryInfo[] = []
  const keepCalls: { path: string; size: number | undefined }[] = []
  const out = new Map<string, Uint8Array>()
  let progress = 0
  for await (const e of walkArchive(
    streamOf(bytes, chunk),
    (path, size) => {
      keepCalls.push({ path, size })
      return KEEP_RE.test(path)
    },
    {
      ...opts,
      onEntry: (i) => seen.push(i),
      onProgress: (n) => {
        expect(n).toBeGreaterThanOrEqual(progress)
        progress = n
      },
    },
  )) {
    out.set(e.path, e.bytes)
  }
  return { seen, keepCalls, out, progress }
}

function expectTakeout(r: Awaited<ReturnType<typeof walk>>) {
  expect(r.out.get(HIST_PATH)).toEqual(histBytes)
  expect(r.out.get(SUBS_PATH)).toEqual(subsBytes)
  expect(r.out.get(LONG_PATH)).toEqual(songBytes)
  const video = r.seen.find((s) => s.path.endsWith('.mp4'))
  expect(video?.kept).toBe(false)
  // Nothing large was ever handed out.
  for (const b of r.out.values()) expect(b.length).toBeLessThan(1024)
}

// ── tests ────────────────────────────────────────────────────────────────

describe('detectFormat', () => {
  it('recognizes gzip, zip, tar', () => {
    expect(detectFormat(gzipSync(Buffer.from('x')))).toBe('gzip')
    expect(detectFormat(zipSync({ a: ascii }))).toBe('zip')
    expect(detectFormat(buildTar().subarray(0, 512))).toBe('tar')
    expect(detectFormat(strToU8('[{"a":1}]'))).toBe(null)
  })

  it('sniffFormat reads only the head', async () => {
    expect(await sniffFormat(streamOf(gzipSync(buildTar())))).toBe('gzip')
  })
})

describe('tar', () => {
  const tar = buildTar()

  it('handles ustar prefix, PAX x/g, GNU L, base-256 size, NFD names', async () => {
    const r = await walk(tar)
    expectTakeout(r)
    expect(r.out.get(`Takeout/${'p'.repeat(120)}/plain.csv`)).toEqual(ascii)
    expect(r.keepCalls.find((k) => k.path === VIDEO_PATH)?.size).toBe(VIDEO_SIZE)
    expect(r.seen.some((s) => s.path === 'Takeout/a.json')).toBe(true)
    // directory and symlink are not files
    expect(r.seen.some((s) => s.path === 'Takeout' || s.path.endsWith('link'))).toBe(false)
    expect(r.progress).toBe(tar.length)
  })

  it('survives odd chunk boundaries', async () => {
    // global pax (1024) + dir (512) + 2 small files (2048) + pax file (2048): stop there
    const bytes = concatParts([buildTar().subarray(0, 5632), END])
    for (const chunk of [1, 7, 511, 513]) {
      const r = await walk(bytes, {}, chunk)
      expect(r.out.get(HIST_PATH)).toEqual(histBytes)
    }
  })

  it('throws on a truncated archive', async () => {
    await expect(walk(tar.subarray(0, tar.length - 1024 - 4096))).rejects.toThrow(MSG_TRUNCATED)
  })
})

describe('tgz', () => {
  const tar = buildTar()
  const tgz = gzipSync(tar, { level: 1 })

  const cut = 512 * 7
  const multi = concatParts([gzipSync(tar.subarray(0, cut)), gzipSync(tar.subarray(cut))])

  for (const gunzip of ['native', 'fflate'] as const) {
    it(`walks a .tgz (${gunzip})`, async () => {
      const r = await walk(tgz, { gunzip })
      expectTakeout(r)
      expect(r.progress).toBe(tgz.length)
    })
  }

  it('walks concatenated gzip members (fflate)', async () => {
    expectTakeout(await walk(multi, { gunzip: 'fflate' }))
  })

  it('native DecompressionStream rejects concatenated members (parse-files falls back)', async () => {
    // Node and Chrome both throw "trailing junk"; if this starts passing, the fallback is moot.
    await expect(walk(multi, { gunzip: 'native' })).rejects.toThrow()
  })

  it('rejects gzip that is not a tar', async () => {
    await expect(walk(gzipSync(Buffer.from('{"a":1}')))).rejects.toThrow('지원하지 않는')
  })
})

describe('zip', () => {
  it('walks a zip with sizes in local headers', async () => {
    const z = zipSync(
      {
        [HIST_PATH]: histBytes,
        [SUBS_PATH]: [subsBytes, { level: 0 }],
        [LONG_PATH]: songBytes,
        [VIDEO_PATH]: [new Uint8Array(VIDEO_SIZE), { level: 1 }],
      },
      { level: 6 },
    )
    const r = await walk(z)
    expectTakeout(r)
    expect(r.keepCalls.find((k) => k.path === VIDEO_PATH)?.size).toBe(VIDEO_SIZE)
  })

  it('walks a streamed zip with data descriptors, ignoring fake descriptors in data', async () => {
    // Stored video data that contains a descriptor signature followed by a wrong size.
    const video = new Uint8Array(3 * 1024 * 1024 + 17)
    for (let i = 0; i < video.length; i += 4096) video.set([0x50, 0x4b, 7, 8, 1, 2, 3, 4, 9, 9], i)
    video.set([0x50, 0x4b, 3, 4], 100_000) // fake local header too

    const chunks: Uint8Array[] = []
    const zip = new Zip((err, data) => {
      if (err) throw err
      chunks.push(data)
    })
    const add = (name: string, data: Uint8Array, stored: boolean) => {
      const f = stored ? new ZipPassThrough(name) : new ZipDeflate(name, { level: 6 })
      zip.add(f)
      f.push(data.subarray(0, data.length >> 1))
      f.push(data.subarray(data.length >> 1), true)
    }
    add(HIST_PATH, histBytes, false)
    add(VIDEO_PATH, video, true)
    add(SUBS_PATH, subsBytes, true)
    add(LONG_PATH, songBytes, false)
    add(`${ROOT}/empty.csv`, new Uint8Array(0), false)
    zip.end()
    const z = concatParts(chunks)
    // fflate streaming Zip sets the data-descriptor flag on every entry.
    expect(z[6] & 8).toBe(8)

    for (const chunk of [64 * 1024, 4093]) {
      const r = await walk(z, {}, chunk)
      expectTakeout(r)
      expect(r.keepCalls.find((k) => k.path === VIDEO_PATH)?.size).toBeUndefined()
      expect(r.out.get(`${ROOT}/empty.csv`)).toEqual(new Uint8Array(0))
    }
  })

  it('data-descriptor zip at tiny chunk sizes', async () => {
    const chunks: Uint8Array[] = []
    const zip = new Zip((err, data) => {
      if (err) throw err
      chunks.push(data)
    })
    for (const [name, data] of [
      [HIST_PATH, histBytes],
      [SUBS_PATH, subsBytes],
    ] as const) {
      const f = new ZipDeflate(name)
      zip.add(f)
      f.push(data, true)
    }
    zip.end()
    const z = concatParts(chunks)
    for (const chunk of [1, 3, 13, 29]) {
      const r = await walk(z, {}, chunk)
      expect(r.out.get(HIST_PATH)).toEqual(histBytes)
      expect(r.out.get(SUBS_PATH)).toEqual(subsBytes)
    }
  })
})

// ── throughput (PERF=1 npx vitest run tests/archive.test.ts) ─────────────

async function gzipTar(videoBytes: number, random: boolean): Promise<Uint8Array> {
  const gz = createGzip({ level: 1 })
  const out: Buffer[] = []
  gz.on('data', (b: Buffer) => out.push(b))
  const done = new Promise((r) => gz.on('end', r))
  const write = (b: Uint8Array) =>
    new Promise<void>((r) => (gz.write(b) ? r() : gz.once('drain', () => r())))
  for (const p of tarFile(SUBS_PATH, subsBytes)) await write(p as Uint8Array)
  await write(tarHeader('video.mp4', videoBytes))
  const block = 1024 * 1024
  const zeros = new Uint8Array(block)
  for (let left = videoBytes; left > 0; left -= block)
    await write(
      random ? randomBytes(Math.min(block, left)) : zeros.subarray(0, Math.min(block, left)),
    )
  await write(pad(videoBytes))
  await write(END)
  gz.end()
  await done
  return concatParts(out)
}

describe.skipIf(!process.env.PERF)('throughput', () => {
  const SIZE = 300 * 1024 * 1024
  for (const random of [false, true]) {
    for (const gunzip of ['native', 'fflate'] as const) {
      it(`300 MB ${random ? 'random' : 'zeros'} tgz via ${gunzip}`, async () => {
        const tgz = await gzipTar(SIZE, random)
        if (global.gc) global.gc()
        const before = process.memoryUsage()
        let peak = 0
        const t0 = performance.now()
        let n = 0
        for await (const e of walkArchive(streamOf(tgz, 1024 * 1024), (p) => p.endsWith('.csv'), {
          gunzip,
          onProgress: () => {
            const m = process.memoryUsage().arrayBuffers
            if (m > peak) peak = m
          },
        })) {
          n += e.bytes.length
        }
        const ms = performance.now() - t0
        expect(n).toBe(subsBytes.length)
        console.log(
          `${random ? 'random' : 'zeros '} ${gunzip.padEnd(6)} in=${(tgz.length / 1e6).toFixed(1)} MB ` +
            `tar=${(SIZE / 1e6).toFixed(0)} MB ${ms.toFixed(0)} ms ` +
            `${(SIZE / 1e6 / (ms / 1000)).toFixed(0)} MB/s (uncompressed) ` +
            `peak arrayBuffers +${((peak - before.arrayBuffers) / 1e6).toFixed(0)} MB`,
        )
      }, 120_000)
    }
  }
})
