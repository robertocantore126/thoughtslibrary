import type { FreeformDoc, Rect } from '../src/freeform/types'
import type { Chart } from '../src/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clampChartZoom, MAX_CHART_ZOOM, MIN_CHART_ZOOM, wheelFactor } from '../src/composables/useChartZoom'
import { grownCanvas, layoutBoxes, resizeBox, tileRect } from '../src/freeform/layout'
import { addArrow, addItems, addTreeChild, addTreeSibling, alignItems, copyItems, createDoc, freeTransform, makeContainer, makeShape, makeText, moveInTree, moveItems, pasteClip, removeItems, repairDoc, setContainer } from '../src/freeform/ops'
import { inlineChartFreeform, restoreChartFreeform } from '../src/freeform/portable'
import { arrowRoute } from '../src/freeform/routing'
import { collectUnusedFreeform, readDoc, readImage, storeImageBlob, writeDoc } from '../src/freeform/storage'
import { useFreeformStore } from '../src/freeform/store'
import { useStore } from '../src/store'
import 'fake-indexeddb/auto'

// The real one uses FileReader, which node does not have.
vi.mock('../src/helpers/files', async original => ({
  ...await original<object>(),
  readBlobAsDataUrl: async (blob: Blob) => `data:${blob.type};base64,${btoa(await blob.text())}`,
}))

const DAY = 24 * 60 * 60 * 1000
const boxesOf = (doc: FreeformDoc) => layoutBoxes(doc.items, new Map())

function docWith(...items: FreeformDoc['items']): FreeformDoc {
  return addItems(createDoc(crypto.randomUUID()), items)
}

describe('tab children', () => {
  it('stack beside their parent without overlapping, in order', () => {
    const root = makeShape('rect', { x: 100, y: 100 })
    let doc = docWith(root)
    const first = addTreeChild(doc, root.id)
    const second = addTreeChild(first.doc, root.id)
    const between = addTreeSibling(second.doc, first.id)
    doc = between.doc
    const boxes = boxesOf(doc)
    const parent = boxes.get(root.id)!
    const column = [first.id, between.id, second.id].map(id => boxes.get(id)!)
    column.forEach(box => expect(box.x).toBeGreaterThan(parent.x + parent.w))
    expect(column[1].y).toBeGreaterThanOrEqual(column[0].y + column[0].h)
    expect(column[2].y).toBeGreaterThanOrEqual(column[1].y + column[1].h)
  })

  it('are deleted with their parent, arrows included', () => {
    const root = makeShape('rect', { x: 0, y: 0 })
    const other = makeShape('circle', { x: 400, y: 0 })
    const child = addTreeChild(docWith(root, other), root.id)
    const linked = addArrow(child.doc, { itemId: child.id }, { itemId: other.id }).doc
    const after = removeItems(linked, [root.id])
    expect(after.items.map(item => item.id)).toEqual([other.id])
    expect(after.arrows).toEqual([])
  })

  it('cannot be hung from their own descendant', () => {
    const root = makeShape('rect', { x: 0, y: 0 })
    const child = addTreeChild(docWith(root), root.id)
    const grandchild = addTreeChild(child.doc, child.id)
    const after = moveInTree(grandchild.doc, child.id, grandchild.id)
    expect(after.items.find(item => item.id === child.id)!.treeParentId).toBe(root.id)
  })
})

describe('items', () => {
  it('a container carries what is inside it', () => {
    const container = makeContainer({ x: 0, y: 0 })
    const inside = makeShape('rect', { x: 50, y: 50 })
    const doc = setContainer(docWith(container, inside), new Set([inside.id]), container.id)
    const moved = moveItems(doc, [container.id], 10, 20).items.find(item => item.id === inside.id)!
    expect([moved.x - inside.x, moved.y - inside.y]).toEqual([10, 20])
  })

  it('aligning a container and what is inside it moves both once', () => {
    const container = makeContainer({ x: 300, y: 0 })
    const inside = makeShape('rect', { x: 320, y: 20 })
    const other = makeShape('rect', { x: 0, y: 0 })
    const doc = setContainer(docWith(container, inside, other), new Set([inside.id]), container.id)
    const after = alignItems(doc, new Set([container.id, inside.id, other.id]), boxesOf(doc), 'left')
    const moved = (id: string) => after.items.find(item => item.id === id)!.x - doc.items.find(item => item.id === id)!.x
    expect(moved(container.id)).toBe(other.x - container.x)
    expect(moved(inside.id)).toBe(moved(container.id))
  })

  it('a paste is independent of what was copied and keeps its tree', () => {
    const root = makeShape('rect', { x: 0, y: 0 })
    const child = addTreeChild(docWith(root), root.id)
    const clip = copyItems(child.doc, [root.id], boxesOf(child.doc))
    const { doc, ids } = pasteClip(child.doc, clip, 20, 20)
    expect(doc.items).toHaveLength(4)
    expect(ids).toHaveLength(1)
    expect(doc.items.filter(item => item.treeParentId === ids[0])).toHaveLength(1)
    expect(new Set(doc.items.map(item => item.id)).size).toBe(4)
  })

  it('a free transform scales the text by height and stretches it by the rest', () => {
    const text = { ...makeText({ x: 0, y: 0 }, 'hi'), fontSize: 20 }
    const start = { x: 0, y: 0, w: 100, h: 20 }
    expect(freeTransform(text, start, { x: 0, y: 0, w: 200, h: 40 })).toMatchObject({ fontSize: 40, scaleX: undefined })
    expect(freeTransform(text, start, { x: 0, y: 0, w: 200, h: 20 })).toMatchObject({ fontSize: 20, scaleX: 2 })
  })

  it('resizing from one corner leaves the opposite one in place', () => {
    const box = resizeBox({ x: 10, y: 10, w: 100, h: 50 }, 'nw', -20, -10)
    expect(box).toEqual({ x: -10, y: 0, w: 120, h: 60 })
  })
})

describe('paper', () => {
  it('grows to hold its content and never shrinks by itself', () => {
    const canvas = { x: 0, y: 0, w: 720, h: 480 }
    expect(grownCanvas(canvas, { x: 30, y: 30, w: 50, h: 50 })).toEqual(canvas)
    const grown = grownCanvas(canvas, { x: -100, y: 20, w: 50, h: 600 })
    expect(grown.x).toBeLessThanOrEqual(-100)
    expect(grown.x + grown.w).toBe(720)
    expect(grown.y + grown.h).toBeGreaterThanOrEqual(620)
  })
})

describe('arrows', () => {
  it('stop at the edges of what they join, and stay finite when boxes overlap', () => {
    const a: Rect = { x: 0, y: 0, w: 100, h: 50 }
    const b: Rect = { x: 300, y: 0, w: 100, h: 50 }
    const arrow = { id: 'a', from: { itemId: 'a' }, to: { itemId: 'b' } }
    for (const connector of ['straight', 'curved', 'elbow'] as const) {
      expect(arrowRoute({ ...arrow, connector }, a, b).d).not.toMatch(/NaN|Infinity/)
      expect(arrowRoute({ ...arrow, connector }, a, a).d).not.toMatch(/NaN|Infinity/)
    }
  })
})

describe('repair', () => {
  it('drops what cannot be drawn and breaks cycles', () => {
    const doc = repairDoc({
      items: [
        { id: 'a', kind: 'shape', shape: 'nonsense', x: Number.NaN, y: 5, runs: null, treeParentId: 'b' },
        { id: 'b', kind: 'text', x: 0, y: 0, runs: [{ text: 'ok' }], treeParentId: 'a' },
        { id: 'a', kind: 'text', x: 0, y: 0, runs: [] },
        { id: 'c', kind: 'hologram' },
        null,
      ],
      arrows: [{ id: 'x', from: { itemId: 'a' }, to: { itemId: 'gone' } }],
    }, 'fresh')!
    expect(doc.id).toBe('fresh')
    expect(doc.items.map(item => item.id)).toEqual(['a', 'b'])
    expect(doc.items[0]).toMatchObject({ shape: 'rect', x: 0, y: 5, runs: [] })
    expect(doc.items.filter(item => item.treeParentId)).toHaveLength(1)
    expect(doc.arrows).toEqual([])
    // The layout of a repaired board always terminates.
    expect(boxesOf(doc).size).toBe(2)
  })

  it('refuses what is not a board at all', () => {
    expect(repairDoc(null, 'x')).toBeNull()
    expect(repairDoc({ items: 'no' }, 'x')).toBeNull()
  })
})

describe('the tile a board is drawn around', () => {
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

  it('is the middle of a new board, and stays where it was saved', () => {
    const doc = createDoc('a')
    expect(doc.tile).toEqual({ x: doc.canvas.w / 2, y: doc.canvas.h / 2 })
    expect(repairDoc({ ...doc, tile: { x: 5, y: 6 } }, 'a')!.tile).toEqual({ x: 5, y: 6 })
  })

  it('goes beside the items of a board saved without one, never over them', () => {
    const doc = docWith(makeShape('rect', { x: 360, y: 240 }), makeText({ x: 90, y: 300 }, 'left'))
    const { tile: _tile, ...older } = doc
    const read = repairDoc(older, doc.id)!
    expect(read.items).toEqual(doc.items)
    for (const box of boxesOf(read).values()) {
      expect(overlap(tileRect(read.tile), box)).toBe(false)
    }
  })
})

describe('storage', () => {
  it('closing a note tries a failed save again', async () => {
    setActivePinia(createPinia())
    const store = useFreeformStore()
    const doc = createDoc(crypto.randomUUID())
    await writeDoc(doc)
    await store.open(doc.id)
    store.togglePaper()
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new Error('full')
    })
    await store.flush()
    expect(store.saveError).toBe('full')
    put.mockRestore()
    await store.close()
    const stored = await readDoc(doc.id)
    expect(stored.kind === 'ok' && stored.doc.paper).toBe('light')
  })

  it('sweeps only what is unreferenced and past the grace period', async () => {
    const image = await storeImageBlob(new Blob(['kept'], { type: 'image/png' }))
    const loose = await storeImageBlob(new Blob(['loose'], { type: 'image/png' }))
    const kept = docWith({ ...makeShape('rect', { x: 0, y: 0 }), image: { id: image, ratio: 1, w: 10 } })
    const orphan = docWith()
    expect(await writeDoc(kept)).toBeNull()
    expect(await writeDoc(orphan)).toBeNull()

    await collectUnusedFreeform(new Set([kept.id]))
    expect((await readDoc(orphan.id)).kind).toBe('ok')
    expect(await readImage(loose)).not.toBeNull()

    await collectUnusedFreeform(new Set([kept.id]), Date.now() + 2 * DAY)
    expect((await readDoc(orphan.id)).kind).toBe('missing')
    expect(await readImage(loose)).toBeNull()
    expect((await readDoc(kept.id)).kind).toBe('ok')
    expect(await readImage(image)).not.toBeNull()
  })

  it('a saved file carries boards and pictures, and opens as an independent copy', async () => {
    const image = await storeImageBlob(new Blob(['pixels'], { type: 'image/png' }))
    const doc = docWith({ ...makeShape('rect', { x: 7, y: 8 }), image: { id: image, ratio: 2, w: 10 } })
    await writeDoc(doc)
    const live = { freeformNotes: { tile: doc.id } } as unknown as Chart
    const file = JSON.parse(JSON.stringify(await inlineChartFreeform(live))) as Chart
    expect(live).not.toHaveProperty('freeformData')

    const opened = await restoreChartFreeform(file)
    expect(opened).not.toHaveProperty('freeformData')
    const id = opened.freeformNotes!.tile
    expect(id).not.toBe(doc.id)
    const result = await readDoc(id)
    if (result.kind !== 'ok') {
      throw new Error(result.kind)
    }
    expect(result.doc.items[0]).toMatchObject({ x: doc.items[0].x, y: doc.items[0].y })
    const copy = result.doc.items[0].image!.id
    expect(copy).not.toBe(image)
    expect(await (await readImage(copy))!.text()).toBe('pixels')

    // A live chart passes through here at every start and must keep its ids.
    expect(await restoreChartFreeform(live)).toBe(live)
  })
})

describe('chart store', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('undoing an older change does not lose a freeform note made since', async () => {
    const store = useStore()
    store.addItem({ item: { id: 'tile', title: 'Tile', coverURL: '' }, index: 0 } as never)
    store.selectTile({ x: 1, y: 1 })
    expect(await store.createFreeformNote()).toBeNull()
    const id = store.chart.freeformNotes!.tile
    expect(id).toBeTruthy()
    store.removeFreeformNote()
    expect(store.chart.freeformNotes?.tile).toBeUndefined()
    store.undoChartChange()
    expect(store.chart.freeformNotes?.tile).toBe(id)
  })
})

describe('chart zoom', () => {
  it('stays in range and treats a wheel notch the same up and down', () => {
    expect(clampChartZoom(99)).toBe(MAX_CHART_ZOOM)
    expect(clampChartZoom(0)).toBe(MIN_CHART_ZOOM)
    expect(clampChartZoom(Number.NaN)).toBe(1)
    expect(wheelFactor({ deltaY: -100, deltaMode: 0 }) * wheelFactor({ deltaY: 100, deltaMode: 0 })).toBeCloseTo(1)
    expect(wheelFactor({ deltaY: -100, deltaMode: 0 })).toBeGreaterThan(1)
  })
})
