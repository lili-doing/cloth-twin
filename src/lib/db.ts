import type { StateStorage } from 'zustand/middleware'

const DB_NAME = 'clothtwin'
const DB_VERSION = 1
const STORE = 'kv'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const req = fn(transaction.objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export const idbStorage: StateStorage = {
  getItem: async (name) => {
    try {
      const value = await tx<string | undefined>('readonly', (s) => s.get(name))
      return value ?? null
    } catch {
      return null
    }
  },
  setItem: async (name, value) => {
    try {
      await tx('readwrite', (s) => s.put(value, name))
    } catch {
      /* 隐私模式下 IndexedDB 不可用，降级为内存态 */
    }
  },
  removeItem: async (name) => {
    try {
      await tx('readwrite', (s) => s.delete(name))
    } catch {
      /* noop */
    }
  },
}
