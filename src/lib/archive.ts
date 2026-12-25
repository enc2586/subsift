// Streaming walker for Takeout archives (.zip, .tgz, .tar). No DOM: runs in a Worker and in Node.
//
// Memory rule: only entries the caller keeps are buffered. Everything else (e.g. a 1.7 GB video)
// is skipped chunk by chunk and never accumulated.
//
// We do not use fflate's streaming `Unzip`: it holds the compressed bytes of every entry that
// was not start()ed (in case start() is called later), and it ends data-descriptor entries on
// the first "PK\x07\x08" it sees, which random video bytes can contain. Our zip reader skips by
// the sizes in the local header, and for data-descriptor entries only accepts a descriptor whose
// compressed-size field equals the number of bytes actually seen.
import { Gunzip, inflateSync } from 'fflate'
import { LocalizedError, msg } from './i18n/msg'

export type ArchiveFormat = 'zip' | 'tar' | 'gzip'

export interface ArchiveEntry {
  /** Path inside the archive, NFC-normalized, without a leading "./". */
  path: string
  bytes: Uint8Array
}

export interface EntryInfo {
  path: string
  /** Uncompressed size, when the archive says it before the data (not for zip data descriptors). */
  size: number | undefined
  kept: boolean
}

export interface WalkOptions {
  /** Bytes of the (compressed) input stream consumed so far. Called once per input chunk. */
  onProgress?: (bytesConsumed: number) => void
  /** Called for every file entry, kept or not. */
  onEntry?: (info: EntryInfo) => void
  /**
   * gzip decoder. 'native' (default when available) uses DecompressionStream; 'fflate' is
   * slower but handles concatenated gzip members everywhere.
   */
  gunzip?: 'native' | 'fflate'
}

export type KeepFn = (path: string, size: number | undefined) => boolean

/** Thrown for a cut-off or damaged archive. */
const truncated = () => new LocalizedError(msg('archive.truncated'))

// ── Byte source ──────────────────────────────────────────────────────────

/** Pull-based reader over a ReadableStream with exact-length reads and non-buffering skips. */
class ByteSource {
  private q: Uint8Array[] = []
  private qBytes = 0
  private ended = false
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>

  constructor(stream: ReadableStream<Uint8Array>) {
    this.reader = stream.getReader()
  }

  private async pull(): Promise<boolean> {
    while (!this.ended) {
      const r = await this.reader.read()
      if (r.done) {
        this.ended = true
        return false
      }
      if (r.value.length) {
        this.q.push(r.value)
        this.qBytes += r.value.length
        return true
      }
    }
    return false
  }

  /** Buffer at least n bytes. False on EOF before that. */
  async ensure(n: number): Promise<boolean> {
    while (this.qBytes < n) if (!(await this.pull())) return false
    return true
  }

  get buffered(): number {
    return this.qBytes
  }

  /** The first n buffered bytes (n <= buffered), without consuming. May be a view. */
  peek(n: number): Uint8Array {
    const first = this.q[0]
    if (first.length >= n) return first.subarray(0, n)
    const out = new Uint8Array(n)
    let o = 0
    for (const c of this.q) {
      const take = Math.min(c.length, n - o)
      out.set(c.subarray(0, take), o)
      o += take
      if (o === n) break
    }
    return out
  }

  private drop(n: number) {
    this.qBytes -= n
    while (n > 0) {
      const c = this.q[0]
      if (c.length <= n) {
        this.q.shift()
        n -= c.length
      } else {
        this.q[0] = c.subarray(n)
        n = 0
      }
    }
  }

  async readInto(dst: Uint8Array): Promise<void> {
    let o = 0
    while (o < dst.length) {
      if (this.qBytes === 0 && !(await this.pull())) throw truncated()
      const c = this.q[0]
      const take = Math.min(c.length, dst.length - o)
      dst.set(c.subarray(0, take), o)
      o += take
      this.drop(take)
    }
  }

  /** A fresh copy of the next n bytes. */
  async read(n: number): Promise<Uint8Array> {
    const out = new Uint8Array(n)
    await this.readInto(out)
    return out
  }

  /** Discard n bytes without keeping them. */
  async skip(n: number): Promise<void> {
    while (n > 0) {
      if (this.qBytes === 0 && !(await this.pull())) throw truncated()
      const take = Math.min(this.qBytes, n)
      this.drop(take)
      n -= take
    }
  }

  /** Consume and return the next buffered chunk (or pull one). Null at EOF. */
  async nextChunk(): Promise<Uint8Array | null> {
    if (this.qBytes === 0 && !(await this.pull())) return null
    const c = this.q.shift()!
    this.qBytes -= c.length
    return c
  }

  /** Put bytes back at the front. */
  unshift(c: Uint8Array) {
    if (!c.length) return
    this.q.unshift(c)
    this.qBytes += c.length
  }

  /** The rest of this source as a stream (buffered bytes first). */
  toStream(): ReadableStream<Uint8Array> {
    return new ReadableStream<Uint8Array>({
      pull: async (ctl) => {
        const c = await this.nextChunk()
        if (c) ctl.enqueue(c)
        else ctl.close()
      },
      cancel: () => this.cancel(),
    })
  }

  cancel() {
    this.q = []
    this.qBytes = 0
    this.reader.cancel().catch(() => {})
  }
}

// ── Format detection ─────────────────────────────────────────────────────

const HEAD_BYTES = 512

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8)
}
function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000
}
function u64(b: Uint8Array, o: number): number {
  return u32(b, o) + u32(b, o + 4) * 0x100000000
}

function tarChecksumOk(h: Uint8Array): boolean {
  if (h.length < 512) return false
  const stored = parseTarNumber(h, 148, 8)
  let unsigned = 0
  let signed = 0
  for (let i = 0; i < 512; i++) {
    const b = i >= 148 && i < 156 ? 32 : h[i]
    unsigned += b
    signed += b > 127 ? b - 256 : b
  }
  return stored === unsigned || stored === signed
}

/** Guess the container from the first bytes (512 is enough). Null = not an archive. */
export function detectFormat(head: Uint8Array): ArchiveFormat | null {
  if (head.length >= 2 && head[0] === 0x1f && head[1] === 0x8b) return 'gzip'
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b) {
    const s = u32(head, 0)
    if (s === 0x04034b50 || s === 0x08074b50 || s === 0x06054b50) return 'zip'
  }
  if (head.length >= 262) {
    const magic = String.fromCharCode(...head.subarray(257, 262))
    if (magic === 'ustar') return 'tar'
  }
  if (head.length >= 512 && head[0] !== 0 && tarChecksumOk(head)) return 'tar'
  return null
}

/** Read the first bytes of a stream to detect its format, then cancel it. */
export async function sniffFormat(
  stream: ReadableStream<Uint8Array>,
): Promise<ArchiveFormat | null> {
  const src = new ByteSource(stream)
  await src.ensure(HEAD_BYTES)
  const head = src.peek(Math.min(HEAD_BYTES, src.buffered))
  src.cancel()
  return head.length ? detectFormat(head) : null
}

// ── tar ──────────────────────────────────────────────────────────────────

const utf8 = new TextDecoder('utf-8')

function cstr(b: Uint8Array, off: number, len: number): string {
  let end = off
  while (end < off + len && b[end] !== 0) end++
  return utf8.decode(b.subarray(off, end))
}

/** Octal ASCII, or GNU base-256 when the high bit of the first byte is set. */
function parseTarNumber(b: Uint8Array, off: number, len: number): number {
  if (b[off] & 0x80) {
    const negative = b[off] === 0xff
    let v = b[off] & 0x7f
    for (let i = 1; i < len; i++) v = v * 256 + b[off + i]
    return negative ? -1 : v
  }
  let s = ''
  for (let i = off; i < off + len; i++) {
    const c = b[i]
    if (c === 0) break
    s += String.fromCharCode(c)
  }
  s = s.trim()
  return s ? parseInt(s, 8) || 0 : 0
}

/** "%d key=value\n" records. Lengths are in bytes, values are UTF-8. */
export function parsePaxRecords(data: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {}
  let pos = 0
  while (pos < data.length) {
    let sp = pos
    while (sp < data.length && data[sp] !== 0x20) sp++
    const len = parseInt(String.fromCharCode(...data.subarray(pos, sp)), 10)
    if (!Number.isFinite(len) || len <= 0 || pos + len > data.length) break
    let rec = utf8.decode(data.subarray(sp + 1, pos + len))
    if (rec.endsWith('\n')) rec = rec.slice(0, -1)
    const eq = rec.indexOf('=')
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1)
    pos += len
  }
  return out
}

function cleanPath(p: string): string {
  p = p.normalize('NFC').replace(/\\/g, '/')
  while (p.startsWith('./')) p = p.slice(2)
  return p.replace(/^\/+/, '')
}

const pad512 = (n: number) => (512 - (n % 512)) % 512

// Types whose size field does not describe following data.
const NO_DATA_TYPES = new Set(['1', '2', '3', '4', '5', '6'])

async function* walkTar(
  src: ByteSource,
  keep: KeepFn,
  opts: WalkOptions,
): AsyncGenerator<ArchiveEntry> {
  const globalPax: Record<string, string> = {}
  let pax: Record<string, string> | null = null
  let longName: string | null = null
  let sawEnd = false

  for (;;) {
    if (!(await src.ensure(512))) {
      if (src.buffered > 0) throw truncated()
      return
    }
    const h = await src.read(512)
    // Zero blocks end an archive; keep going in case tars were concatenated.
    if (h.every((b) => b === 0)) {
      sawEnd = true
      continue
    }
    if (!tarChecksumOk(h)) {
      if (sawEnd) return // trailing junk after the end-of-archive marker
      throw truncated()
    }

    const type = h[156] === 0 ? '0' : String.fromCharCode(h[156])
    let size = parseTarNumber(h, 124, 12)
    if (size < 0) throw truncated()

    if (type === 'x' || type === 'g') {
      const recs = parsePaxRecords(await src.read(size))
      await src.skip(pad512(size))
      if (type === 'g') {
        for (const [k, v] of Object.entries(recs)) {
          if (v === '') delete globalPax[k]
          else globalPax[k] = v
        }
      } else pax = recs
      continue
    }
    if (type === 'L' || type === 'K') {
      const data = await src.read(size)
      await src.skip(pad512(size))
      if (type === 'L') longName = cstr(data, 0, data.length)
      continue
    }

    let path: string
    if (pax?.path) path = pax.path
    else if (longName !== null) path = longName
    else {
      const name = cstr(h, 0, 100)
      const magic = String.fromCharCode(...h.subarray(257, 263))
      // POSIX ustar ("ustar\0") uses the prefix field; old GNU ("ustar  ") puts other data there.
      const prefix = magic === 'ustar\0' ? cstr(h, 345, 155) : ''
      path = prefix ? `${prefix}/${name}` : name
    }
    const paxSize = pax?.size ?? globalPax.size
    if (paxSize !== undefined && /^\d+$/.test(paxSize)) size = Number(paxSize)
    pax = null
    longName = null

    const dataSize = NO_DATA_TYPES.has(type) ? 0 : size
    const isFile = type === '0' || type === '7'
    path = cleanPath(path)
    if (!isFile || path === '' || path.endsWith('/')) {
      await src.skip(dataSize + pad512(dataSize))
      continue
    }
    const kept = keep(path, size)
    opts.onEntry?.({ path, size, kept })
    if (kept) {
      const bytes = new Uint8Array(size)
      await src.readInto(bytes)
      await src.skip(pad512(size))
      yield { path, bytes }
    } else {
      await src.skip(size + pad512(size))
    }
  }
}

// ── zip ──────────────────────────────────────────────────────────────────

const SIG_LOCAL = 0x04034b50
const SIG_DESCRIPTOR = 0x08074b50
const SIG_CENTRAL = 0x02014b50
const SIG_END = 0x06054b50
const SIG_END64 = 0x06064b50
const SIG_END64_LOC = 0x07064b50

function decodeZipName(raw: Uint8Array, utf8Flag: boolean, extra: Uint8Array): string {
  // Info-ZIP Unicode Path extra field (0x7075) wins when present.
  for (let o = 0; o + 4 <= extra.length;) {
    const id = u16(extra, o)
    const len = u16(extra, o + 2)
    if (id === 0x7075 && len > 5 && extra[o + 4] === 1) {
      return utf8.decode(extra.subarray(o + 9, o + 4 + len))
    }
    o += 4 + len
  }
  if (utf8Flag) return utf8.decode(raw)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw)
  } catch {
    return String.fromCharCode(...raw)
  }
}

/** Zip64 extended info (0x0001) in a local header: fields only for values that were 0xFFFFFFFF. */
function zip64Sizes(
  extra: Uint8Array,
  usize: number,
  csize: number,
): { usize: number; csize: number; zip64: boolean } {
  for (let o = 0; o + 4 <= extra.length;) {
    const id = u16(extra, o)
    const len = u16(extra, o + 2)
    if (id === 0x0001) {
      let p = o + 4
      const end = p + len
      if (usize === 0xffffffff && p + 8 <= end) {
        usize = u64(extra, p)
        p += 8
      }
      if (csize === 0xffffffff && p + 8 <= end) csize = u64(extra, p)
      return { usize, csize, zip64: true }
    }
    o += 4 + len
  }
  return { usize, csize, zip64: false }
}

const TWO32 = 0x100000000

/**
 * Consume entry data up to and including its data descriptor, when sizes are not known in
 * advance. A descriptor is accepted only if its compressed-size field equals the number of data
 * bytes seen so far, so "PK\x07\x08" inside the data is not mistaken for the end.
 */
async function readUntilDescriptor(
  src: ByteSource,
  collect: boolean,
  zip64: boolean,
): Promise<{ parts: Uint8Array[]; csize: number; usize: number }> {
  const parts: Uint8Array[] = []
  let consumed = 0
  let carry: Uint8Array = new Uint8Array(0)
  // Largest descriptor: sig + crc + 2×u64.
  const NEED = 24

  for (;;) {
    const chunk = await src.nextChunk()
    const eof = chunk === null
    let buf: Uint8Array
    if (!chunk) buf = carry
    else if (carry.length) {
      buf = new Uint8Array(carry.length + chunk.length)
      buf.set(carry)
      buf.set(chunk, carry.length)
    } else buf = chunk

    let unresolved = -1
    for (let i = buf.indexOf(0x50); i !== -1; i = buf.indexOf(0x50, i + 1)) {
      if (buf.length - i < NEED && !eof) {
        unresolved = i
        break
      }
      if (buf[i + 1] !== 0x4b || buf[i + 2] !== 0x07 || buf[i + 3] !== 0x08) continue
      const at = consumed + i
      let descLen = 0
      let csize = 0
      let usize = 0
      const try64 = () => {
        if (i + 24 <= buf.length && u64(buf, i + 8) === at) {
          descLen = 24
          csize = at
          usize = u64(buf, i + 16)
        }
      }
      const try32 = () => {
        if (i + 16 <= buf.length && u32(buf, i + 8) === at % TWO32) {
          descLen = 16
          csize = at
          usize = u32(buf, i + 12)
        }
      }
      if (zip64) try64()
      if (!descLen) try32()
      if (!descLen && !zip64) try64()
      if (!descLen) continue
      if (collect && i > 0) parts.push(buf.slice(0, i))
      src.unshift(buf.subarray(i + descLen))
      return { parts, csize, usize }
    }
    if (eof) throw truncated()
    const cut = unresolved === -1 ? buf.length : unresolved
    if (collect && cut > 0) parts.push(buf.slice(0, cut))
    consumed += cut
    carry = buf.slice(cut)
  }
}

function concat(parts: Uint8Array[], total: number): Uint8Array {
  if (parts.length === 1 && parts[0].length === total) return parts[0]
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/**
 * Raw-deflate decode of one zip entry. The native DecompressionStream is about 8× faster than
 * fflate in Chrome (a 91 MB history.html: 302 → 37 ms). Engines without 'deflate-raw', and
 * entries the native decoder rejects (e.g. junk after the deflate end, which fflate ignores), fall
 * back to fflate, so results match the old decoder.
 */
async function inflateRaw(comp: Uint8Array, usize: number): Promise<Uint8Array> {
  type Bytes = TransformStream<Uint8Array, Uint8Array>
  let ds: Bytes | null = null
  try {
    ds = new DecompressionStream('deflate-raw') as unknown as Bytes
  } catch {
    // No DecompressionStream, or no 'deflate-raw' (Chrome < 103, Safari < 16.4).
  }
  if (!ds) return inflateSync(comp, { out: new Uint8Array(usize) })
  try {
    const reader = new Blob([comp as BlobPart]).stream().pipeThrough(ds).getReader()
    let out = new Uint8Array(usize)
    let o = 0
    for (;;) {
      const r = await reader.read()
      if (r.done) break
      const c = r.value
      if (o + c.length > out.length) {
        // The header's size was wrong: grow instead of failing.
        const grown = new Uint8Array(Math.max(out.length * 2, o + c.length))
        grown.set(out.subarray(0, o))
        out = grown
      }
      out.set(c, o)
      o += c.length
    }
    return o === out.length ? out : out.subarray(0, o)
  } catch {
    return inflateSync(comp, { out: new Uint8Array(usize) })
  }
}

async function* walkZip(
  src: ByteSource,
  keep: KeepFn,
  opts: WalkOptions,
): AsyncGenerator<ArchiveEntry> {
  for (;;) {
    if (!(await src.ensure(4))) return
    const sig = u32(src.peek(4), 0)
    if (sig === SIG_DESCRIPTOR) {
      // Split/spanned archive marker at the very start.
      await src.skip(4)
      continue
    }
    if (sig === SIG_CENTRAL || sig === SIG_END || sig === SIG_END64 || sig === SIG_END64_LOC) return
    if (sig !== SIG_LOCAL) throw truncated()

    const h = await src.read(30)
    const flags = u16(h, 6)
    const method = u16(h, 8)
    const nameBytes = await src.read(u16(h, 26))
    const extra = await src.read(u16(h, 28))
    const z = zip64Sizes(extra, u32(h, 22), u32(h, 18))
    const hasDescriptor = (flags & 0x08) !== 0
    const encrypted = (flags & 0x01) !== 0
    const path = cleanPath(decodeZipName(nameBytes, (flags & 0x800) !== 0, extra))
    const isDir = path === '' || path.endsWith('/')
    // With a descriptor, the local sizes are usually zero; trust them only when non-zero.
    const sizesKnown = !hasDescriptor || z.csize !== 0

    let kept = false
    if (!isDir) {
      kept =
        !encrypted && (method === 0 || method === 8) && keep(path, sizesKnown ? z.usize : undefined)
      opts.onEntry?.({ path, size: sizesKnown ? z.usize : undefined, kept })
    }

    let comp: Uint8Array | null = null
    let usize = z.usize
    if (sizesKnown) {
      if (kept) comp = await src.read(z.csize)
      else await src.skip(z.csize)
      if (hasDescriptor) {
        await src.ensure(4)
        const hasSig = src.buffered >= 4 && u32(src.peek(4), 0) === SIG_DESCRIPTOR
        await src.skip((hasSig ? 4 : 0) + 4 + (z.zip64 ? 16 : 8))
      }
    } else {
      const r = await readUntilDescriptor(src, kept, z.zip64)
      if (kept) comp = concat(r.parts, r.csize)
      usize = r.usize
    }

    if (kept && comp) {
      const bytes = method === 0 ? comp : await inflateRaw(comp, usize)
      // Let the compressed copy go before suspending at yield.
      // eslint-disable-next-line no-useless-assignment
      comp = null
      yield { path, bytes }
    }
  }
}

// ── gzip ─────────────────────────────────────────────────────────────────

function fflateGunzip(): TransformStream<Uint8Array, Uint8Array> {
  let g: Gunzip
  return new TransformStream<Uint8Array, Uint8Array>({
    start(ctl) {
      g = new Gunzip((data) => {
        if (data.length) ctl.enqueue(data)
      })
    },
    transform(chunk) {
      g.push(chunk, false)
    },
    flush() {
      g.push(new Uint8Array(0), true)
    },
  })
}

export function hasNativeGunzip(): boolean {
  return typeof DecompressionStream === 'function'
}

function gunzipStream(
  input: ReadableStream<Uint8Array>,
  mode: 'native' | 'fflate',
): ReadableStream<Uint8Array> {
  if (mode === 'native' && hasNativeGunzip()) {
    return input.pipeThrough(
      new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>,
    )
  }
  return input.pipeThrough(fflateGunzip())
}

// ── entry point ──────────────────────────────────────────────────────────

function counted(
  stream: ReadableStream<Uint8Array>,
  onProgress?: (n: number) => void,
): ReadableStream<Uint8Array> {
  if (!onProgress) return stream
  let n = 0
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        n += chunk.length
        onProgress(n)
        ctl.enqueue(chunk)
      },
    }),
  )
}

/**
 * Walk a .zip / .tar / .tgz stream and yield the entries `keep` accepts, fully buffered.
 * Rejected entries are skipped without being buffered. Throws `archive.unknownFormat` when the
 * stream is not an archive (use sniffFormat first for loose files).
 */
export async function* walkArchive(
  stream: ReadableStream<Uint8Array>,
  keep: KeepFn,
  opts: WalkOptions = {},
): AsyncGenerator<ArchiveEntry> {
  let src = new ByteSource(counted(stream, opts.onProgress))
  const sources = [src]
  try {
    await src.ensure(HEAD_BYTES)
    let format = src.buffered ? detectFormat(src.peek(Math.min(HEAD_BYTES, src.buffered))) : null
    if (format === 'gzip') {
      src = new ByteSource(gunzipStream(src.toStream(), opts.gunzip ?? 'native'))
      sources.push(src)
      await src.ensure(HEAD_BYTES)
      const inner = src.buffered ? detectFormat(src.peek(Math.min(HEAD_BYTES, src.buffered))) : null
      format = inner === 'tar' ? 'tar' : null
    }
    if (format === 'tar') yield* walkTar(src, keep, opts)
    else if (format === 'zip') yield* walkZip(src, keep, opts)
    else throw new LocalizedError(msg('archive.unknownFormat'))
  } finally {
    for (const s of sources.reverse()) s.cancel()
  }
}
