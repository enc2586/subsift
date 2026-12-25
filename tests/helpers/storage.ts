/** In-memory Storage for Node tests, with the backing Map exposed for assertions. */
export function memoryStorage(
  init: Record<string, string> = {},
): Storage & { map: Map<string, string> } {
  const map = new Map(Object.entries(init))
  return {
    map,
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  }
}

/** Storage whose read/write/remove all throw (private browsing / sandboxed iframe). */
export function throwingStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const fail = (): never => {
    throw new Error('blocked')
  }
  return { getItem: fail, setItem: fail, removeItem: fail }
}
