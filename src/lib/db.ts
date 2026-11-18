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

const PERSIST_KEY = 'clothtwin-v1'

/** 读取存档原文。读失败会抛异常，调用方才能区分「没有存档」和「读取失败」 */
export async function readSnapshot(): Promise<string | null> {
  const value = await tx<string | undefined>('readonly', (s) => s.get(PERSIST_KEY))
  return value ?? null
}

/**
 * 校验某件衣物是否真的写进了 IndexedDB。
 * zustand persist 的写入是异步的，页面跳转/关闭可能让它来不及落盘，
 * 所以建档后要回读确认，而不是假定「store 里有就等于存下来了」。
 */
export async function isGarmentPersisted(id: string, timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const raw = await readSnapshot()
      if (raw && raw.includes(id)) return true
    } catch {
      /* 读失败就重试，超时后返回 false */
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  return false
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
