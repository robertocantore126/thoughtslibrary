import type { Chart } from '../types'
import type { FreeformDoc } from './types'
import { readBlobAsDataUrl } from '../helpers/files'
import { imageIds, repairDoc } from './ops'
import { readDoc, readImage, settlePendingSave, storeImageBlob, writeDoc } from './storage'

/**
 * Freeform notes inside a saved chart file.
 *
 * A live chart only names its boards; the boards and their pictures are in
 * this browser's IndexedDB. A file has to carry them, or opening it on another
 * machine shows a green marker with nothing behind it.
 */
export interface PortableFreeform {
  docs: Record<string, FreeformDoc>
  /** Picture id → data URI. Shared, so a picture on two boards travels once. */
  images: Record<string, string>
}

/** Export side: attach every board the chart names. Never touches the live chart. */
export async function inlineChartFreeform(chart: Chart): Promise<Chart> {
  if (!chart?.freeformNotes || Object.keys(chart.freeformNotes).length === 0) {
    return chart
  }
  await settlePendingSave()
  const docs: PortableFreeform['docs'] = {}
  const images: PortableFreeform['images'] = {}
  const kept: Record<string, string> = {}
  let unreadable = 0
  for (const [itemId, docId] of Object.entries(chart.freeformNotes)) {
    const result = await readDoc(docId)
    if (result.kind !== 'ok') {
      unreadable += result.kind === 'error' ? 1 : 0
      continue
    }
    docs[docId] = result.doc
    kept[itemId] = docId
    for (const id of imageIds(result.doc)) {
      const blob = id in images ? null : await readImage(id)
      if (blob) {
        images[id] = await readBlobAsDataUrl(blob)
      }
    }
  }
  if (unreadable > 0) {
    // The file is still worth having, but it may become the copy the user
    // restores from, so a note it lacks cannot go unmentioned.
    // eslint-disable-next-line no-alert
    globalThis.alert?.(`${unreadable} freeform note(s) could not be read and are not in this file.`)
  }
  return { ...chart, freeformNotes: kept, freeformData: { docs, images } }
}

/**
 * Import side: store the carried boards and pictures under fresh ids and point
 * the chart at them. Fresh, because opening the same file twice must give two
 * independent copies instead of the second overwriting the first.
 *
 * Does nothing unless the file carried boards. The same path runs over every
 * live chart at startup, and re-keying those would orphan their boards.
 */
export async function restoreChartFreeform(chart: Chart): Promise<Chart> {
  const carried = chart?.freeformData
  if (!carried) {
    return chart
  }
  const { freeformData: _carried, freeformNotes, ...rest } = chart
  const freshImages = new Map<string, string>()
  for (const [id, uri] of Object.entries(carried.images ?? {})) {
    try {
      freshImages.set(id, await storeImageBlob(await (await fetch(uri)).blob()))
    }
    catch (error) {
      console.error('Could not restore a freeform picture:', error)
    }
  }

  const restored: Record<string, string> = {}
  for (const [itemId, oldId] of Object.entries(freeformNotes ?? {})) {
    const doc = repairDoc(carried.docs?.[oldId], crypto.randomUUID())
    if (!doc) {
      continue
    }
    doc.items = doc.items.map(item => item.image
      ? { ...item, image: { ...item.image, id: freshImages.get(item.image.id) ?? item.image.id } }
      : item)
    const error = await writeDoc(doc)
    if (error) {
      console.error(`Could not restore a freeform note: ${error}`)
      continue
    }
    restored[itemId] = doc.id
  }
  return Object.keys(restored).length > 0 ? { ...rest, freeformNotes: restored } : rest
}
