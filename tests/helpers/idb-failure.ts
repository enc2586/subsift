// Failure injection for fake-indexeddb: the next write fails the way a full disk does in a
// browser. The transaction it belongs to is aborted (earlier writes in it are rolled back) and
// the write throws `err`.

type Patch = { proto: object; name: string; original: unknown }

let patches: Patch[] = []

/** Undoes failNextWrite if it has not fired yet (call from afterEach). */
export function resetWriteFailures(): void {
  for (const p of patches) Object.defineProperty(p.proto, p.name, { value: p.original })
  patches = []
}

/**
 * Makes the next write (put, add, delete, clear, or a cursor's delete/update) fail with `err`.
 * With `store`, only a write to that object store fails; writes to other stores go through.
 * Fires once.
 */
export function failNextWrite(err: Error, store?: string): void {
  resetWriteFailures()
  const g = globalThis as unknown as {
    IDBObjectStore: { prototype: object }
    IDBCursor: { prototype: object }
  }
  const targets: [object, string[], (self: object) => IDBObjectStore][] = [
    [g.IDBObjectStore.prototype, ['put', 'add', 'delete', 'clear'], (s) => s as IDBObjectStore],
    [g.IDBCursor.prototype, ['delete', 'update'], (s) => (s as IDBCursor).source as IDBObjectStore],
  ]
  for (const [proto, names, storeOf] of targets) {
    for (const name of names) {
      const original = (proto as Record<string, unknown>)[name] as (...a: unknown[]) => unknown
      patches.push({ proto, name, original })
      Object.defineProperty(proto, name, {
        configurable: true,
        writable: true,
        value(this: object, ...args: unknown[]) {
          const os = storeOf(this)
          if (store !== undefined && os.name !== store) return original.apply(this, args)
          resetWriteFailures()
          os.transaction.abort()
          throw err
        },
      })
    }
  }
}
