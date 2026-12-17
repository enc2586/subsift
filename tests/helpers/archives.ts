// Writers for fake tar, zip and chunked-stream inputs, shared by the archive tests.
import { Zip, ZipDeflate } from 'fflate'

// ── tiny tar writer ──────────────────────────────────────────────────────

export const enc = new TextEncoder()

function octal(n: number, len: number): string {
  return n.toString(8).padStart(len - 1, '0') + '\0'
}

export interface HeaderOpts {
  type?: string
  prefix?: string
  gnu?: boolean
  /** Write the size field as GNU base-256. */
  base256?: boolean
  /** Leave uid and gid empty and write mtime 0, like a minimal tar writer. */
  bare?: boolean
}

export function tarHeader(name: string, size: number, o: HeaderOpts = {}): Uint8Array {
  const h = new Uint8Array(512)
  const put = (s: string | Uint8Array, off: number, max: number) => {
    const b = typeof s === 'string' ? enc.encode(s) : s
    h.set(b.subarray(0, max), off)
  }
  put(name, 0, 100)
  put(octal(0o644, 8), 100, 8)
  if (!o.bare) {
    put(octal(0, 8), 108, 8)
    put(octal(0, 8), 116, 8)
  }
  if (o.base256) {
    h[124] = 0x80
    let v = size
    for (let i = 135; i > 124; i--) {
      h[i] = v % 256
      v = Math.floor(v / 256)
    }
  } else put(octal(size, 12), 124, 12)
  put(octal(o.bare ? 0 : 1_700_000_000, 12), 136, 12)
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

export const pad = (n: number) => new Uint8Array((512 - (n % 512)) % 512)

export function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`
  const bl = enc.encode(body).length
  let n = bl + 1
  while (String(n).length + bl !== n) n++
  return `${n}${body}`
}

export type TarPart = Uint8Array | { zeros: number }

export function tarFile(
  name: string,
  data: Uint8Array | { zeros: number },
  o: HeaderOpts = {},
): TarPart[] {
  const size = data instanceof Uint8Array ? data.length : data.zeros
  return [tarHeader(name, size, o), data, pad(size)]
}

export function paxFile(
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

export function gnuLongFile(path: string, data: Uint8Array): TarPart[] {
  const nameBytes = enc.encode(path + '\0')
  return [
    tarHeader('././@LongLink', nameBytes.length, { type: 'L', gnu: true }),
    nameBytes,
    pad(nameBytes.length),
    ...tarFile(path.slice(0, 99), data, { gnu: true }),
  ]
}

export function concatParts(parts: TarPart[]): Uint8Array {
  const total = parts.reduce((s, p) => s + (p instanceof Uint8Array ? p.length : p.zeros), 0)
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    if (p instanceof Uint8Array) out.set(p, o)
    o += p instanceof Uint8Array ? p.length : p.zeros
  }
  return out
}

export const END = new Uint8Array(1024)

// ── zip and streams ──────────────────────────────────────────────────────

/** A streamed zip: fflate's `Zip` sets the data-descriptor flag on every entry. */
export function streamedZip(entries: readonly (readonly [string, Uint8Array])[]): Uint8Array {
  const chunks: Uint8Array[] = []
  const zip = new Zip((err, data) => {
    if (err) throw err
    chunks.push(data)
  })
  for (const [name, data] of entries) {
    const f = new ZipDeflate(name)
    zip.add(f)
    f.push(data, true)
  }
  zip.end()
  return concatParts(chunks)
}

export function streamOf(bytes: Uint8Array, chunk = 64 * 1024): ReadableStream<Uint8Array> {
  let o = 0
  return new ReadableStream<Uint8Array>({
    pull(ctl) {
      if (o >= bytes.length) return ctl.close()
      ctl.enqueue(bytes.slice(o, o + chunk))
      o += chunk
    },
  })
}
