import { randomBytes } from 'node:crypto'
import { createGzip, deflateRawSync, gzipSync } from 'node:zlib'
import { Zip, ZipDeflate, ZipPassThrough, strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { detectFormat, sniffFormat, walkArchive } from '../src/lib/archive'
import { KO } from '../src/lib/i18n/core'

const MSG_TRUNCATED = KO.t('archive.truncated')
import type { EntryInfo, WalkOptions } from '../src/lib/archive'
import {
  END,
  concatParts,
  gnuLongFile,
  pad,
  paxFile,
  streamOf,
  streamedZip,
  tarFile,
  tarHeader,
} from './helpers/archives'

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

/** One deflated local entry, sizes in the header, no central directory. */
function rawZip(name: string, comp: Uint8Array, usize: number): Uint8Array {
  const n = strToU8(name)
  const h = new Uint8Array(30)
  const v = new DataView(h.buffer)
  v.setUint32(0, 0x04034b50, true)
  v.setUint16(4, 20, true)
  v.setUint16(6, 0x800, true)
  v.setUint16(8, 8, true)
  v.setUint32(18, comp.length, true)
  v.setUint32(22, usize, true)
  v.setUint16(26, n.length, true)
  return concatParts([h, n, comp])
}

describe('zip', () => {
  it('inflates a large entry exactly, also when the header size is wrong', async () => {
    const text = new Uint8Array(1024 * 1024)
    for (let i = 0; i < text.length; i++) text[i] = (i * 7919) % 251
    const comp = new Uint8Array(deflateRawSync(text))
    for (const usize of [text.length, 1000]) {
      const r = await walk(rawZip(HIST_PATH, comp, usize))
      expect(r.out.get(HIST_PATH)).toEqual(text)
    }
  })

  it('falls back to fflate when the native decoder rejects an entry', async () => {
    // Bytes after the deflate end: native decoders throw "junk", fflate ignores them.
    const comp = concatParts([new Uint8Array(deflateRawSync(histBytes)), strToU8('junk')])
    const r = await walk(rawZip(HIST_PATH, comp, histBytes.length))
    expect(r.out.get(HIST_PATH)).toEqual(histBytes)
  })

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
    const z = streamedZip([
      [HIST_PATH, histBytes],
      [SUBS_PATH, subsBytes],
    ])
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
