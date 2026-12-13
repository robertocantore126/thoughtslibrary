import type { FreeformDoc } from './types'
import { optimizeImageBlob } from '../helpers/files'
import { repairDoc } from './ops'

/**
 * Boards and their pictures, in an IndexedDB database of their own.
 *
 * Not in the mindmap or image databases the app already has: both are swept at
 * startup for anything no chart refers to, and a build that does not know
 * about freeform notes (an older one, or another branch run from the same
 * folder) would count every board and every picture on it as garbage.
 */
const DB_NAME = 'thoughtslibrary-freeform'
const DB_VERSION = 1
const DOCS = 'docs'
const IMAGES = 'images'

/**
 * How long something unreferenced survives. A chart's own save is debounced
 * and undo can bring a removed note back, so recent orphans may be neither.
 */
const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000

interface StoredImage {
  blob: Blob
  createdAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null)
  }
  dbPromise ??= new Promise<IDBDatabase | null>((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onerror = () => {
      dbPromise = null
      resolve(null)
    }
    request.onupgradeneeded = () => {
      for (const name of [DOCS, IMAGES]) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name)
        }
      }
    }
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => {
        dbPromise = null
      }
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
  })
  return dbPromise
}

function describe(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Out of browser storage. Free some space to keep saving.'
  }
  return error instanceof Error ? error.message : 'Unknown storage error'
}

/** One transaction; resolves once it has committed, rejects if it did not. */
async function run<T>(store: string, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb()
  if (!db) {
    throw new Error('Browser storage is unavailable')
  }
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode)
    const request = work(transaction.objectStore(store))
    transaction.oncomplete = () => resolve((request ? request.result : undefined) as T)
    transaction.onerror = () => reject(transaction.error ?? new Error('Storage failed'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage failed'))
  })
}

// --- pending saves -----------------------------------------------------------

// The board on screen saves itself a moment after each edit. Whoever reads
// boards for a file has to wait for that, or the file misses the last edit.
let pendingSave: (() => Promise<void>) | null = null

export function setPendingSave(save: (() => Promise<void>) | null) {
  pendingSave = save
}

export async function settlePendingSave(): Promise<void> {
  await pendingSave?.()
}

// --- boards -----------------------------------------------------------------

/**
 * "Not there" and "could not be read" are different answers, and the popup
 * must not confuse them: offering an empty board over one that merely failed
 * to load is how the original would get overwritten.
 */
export type ReadDocResult =
  | { kind: 'ok', doc: FreeformDoc }
  | { kind: 'missing' }
  | { kind: 'error', error: string }

export async function readDoc(id: string): Promise<ReadDocResult> {
  try {
    const stored = await run<unknown>(DOCS, 'readonly', store => store.get(id))
    if (stored === undefined) {
      return { kind: 'missing' }
    }
    const doc = repairDoc(stored, id)
    return doc ? { kind: 'ok', doc } : { kind: 'error', error: 'The saved note is damaged' }
  }
  catch (error) {
    return { kind: 'error', error: describe(error) }
  }
}

/** Null when it was saved, otherwise what to tell the user. Never throws. */
export async function writeDoc(doc: FreeformDoc): Promise<string | null> {
  try {
    await run(DOCS, 'readwrite', (store) => {
      store.put({ ...doc, updatedAt: Date.now() }, doc.id)
    })
    return null
  }
  catch (error) {
    return describe(error)
  }
}

// --- pictures ---------------------------------------------------------------

const objectUrls = new Map<string, Promise<string>>()

/** Store a picture and return its id with its real proportions. */
export async function storeImage(blob: Blob): Promise<{ id: string, ratio: number, width: number }> {
  const optimized = await optimizeImageBlob(blob)
  const bitmap = await createImageBitmap(optimized).catch(() => null)
  const size = bitmap ? { w: bitmap.width, h: bitmap.height } : await measureImage(optimized)
  bitmap?.close()
  const id = await storeImageBlob(optimized)
  return { id, ratio: size.w / size.h, width: size.w }
}

/** The raw write, for pictures that were already optimised once. */
export async function storeImageBlob(blob: Blob): Promise<string> {
  const id = crypto.randomUUID()
  await run(IMAGES, 'readwrite', (store) => {
    store.put({ blob, createdAt: Date.now() } satisfies StoredImage, id)
  })
  return id
}

/** createImageBitmap refuses SVG files; an <img> does not. */
function measureImage(blob: Blob): Promise<{ w: number, h: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ w: image.naturalWidth || 300, h: image.naturalHeight || 150 })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('This picture could not be read'))
    }
    image.src = url
  })
}

export async function readImage(id: string): Promise<Blob | null> {
  try {
    const stored = await run<StoredImage | undefined>(IMAGES, 'readonly', store => store.get(id))
    return stored?.blob ?? null
  }
  catch {
    return null
  }
}

/** An address for an <img>, or '' when the picture is gone. Kept for the session. */
export function imageUrl(id: string): Promise<string> {
  let url = objectUrls.get(id)
  if (!url) {
    url = readImage(id).then((blob) => {
      if (!blob) {
        // Not remembered: a failed read may succeed the next time.
        objectUrls.delete(id)
        return ''
      }
      return URL.createObjectURL(blob)
    })
    objectUrls.set(id, url)
  }
  return url
}

// --- clean-up ---------------------------------------------------------------

/**
 * Delete boards no chart refers to and pictures no board refers to.
 *
 * Only for startup, and only when no other window is open: that window's
 * charts cannot be seen from here, so its boards would look abandoned.
 */
export async function collectUnusedFreeform(referencedDocIds: ReadonlySet<string>, now = Date.now()): Promise<void> {
  const old = now - ORPHAN_GRACE_MS
  const db = await openDb()
  if (!db) {
    return
  }
  // One transaction across both stores, so a picture cannot be judged against
  // boards that were read before it was placed.
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction([DOCS, IMAGES], 'readwrite')
    const usedImages = new Set<string>()
    let intact = true
    transaction.objectStore(DOCS).openCursor().onsuccess = (event) => {
      const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
      if (cursor) {
        const doc = cursor.value as FreeformDoc
        if (!referencedDocIds.has(String(cursor.key)) && (doc?.updatedAt ?? 0) < old) {
          cursor.delete()
        }
        else if (Array.isArray(doc?.items)) {
          doc.items.forEach(item => item?.image && usedImages.add(item.image.id))
        }
        else {
          intact = false
        }
        cursor.continue()
        return
      }
      if (!intact) {
        // A board that cannot be read may still own pictures.
        return
      }
      transaction.objectStore(IMAGES).openCursor().onsuccess = (imageEvent) => {
        const image = (imageEvent.target as IDBRequest<IDBCursorWithValue | null>).result
        if (image) {
          if (!usedImages.has(String(image.key)) && ((image.value as StoredImage).createdAt ?? 0) < old) {
            image.delete()
          }
          image.continue()
        }
      }
    }
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}
