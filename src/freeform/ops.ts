import { treeChildren } from './layout'
import { plainToRuns } from './richtext'
import { type FreeformShape, isFreeformShape, shapeSize } from './shapes'
import {
  type ArrowEnd,
  CANVAS_DEFAULT_H,
  CANVAS_DEFAULT_W,
  CANVAS_MIN_H,
  CANVAS_MIN_W,
  CONTAINER_SIZE,
  DEFAULT_FONT_SIZE,
  FREEFORM_SCHEMA_VERSION,
  type FreeformArrow,
  type FreeformDoc,
  type FreeformItem,
  type ItemImage,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  type Pt,
  type Rect,
  type TextRun,
  TILE_SIZE,
} from './types'

/**
 * Every edit of a board, as functions from one document to the next. Nothing
 * here mutates its input: an undo snapshot is just the previous document, and
 * an item that did not change keeps its identity so its component does not
 * re-render.
 */

export function newId(): string {
  return crypto.randomUUID()
}

/**
 * A place for the tile on a board from before boards were drawn around one:
 * left of everything, since the middle may well be covered already.
 */
function placeTile(paper: Rect, items: readonly FreeformItem[]): Pt {
  const free = items.filter(item => !item.treeParentId)
  const y = paper.y + paper.h / 2
  return free.length
    ? { x: Math.min(...free.map(item => item.x)) - 40 - TILE_SIZE / 2, y }
    : { x: paper.x + paper.w / 2, y }
}

export function createDoc(id: string): FreeformDoc {
  return {
    id,
    schemaVersion: FREEFORM_SCHEMA_VERSION,
    paper: 'dark',
    canvas: { x: 0, y: 0, w: CANVAS_DEFAULT_W, h: CANVAS_DEFAULT_H },
    tile: { x: CANVAS_DEFAULT_W / 2, y: CANVAS_DEFAULT_H / 2 },
    items: [],
    arrows: [],
    updatedAt: Date.now(),
  }
}

// --- new items --------------------------------------------------------------

/** Text starts at the point itself, where the caret is expected. */
export function makeText(at: Pt, text = ''): FreeformItem {
  return { id: newId(), kind: 'text', x: at.x, y: at.y, runs: plainToRuns(text) }
}

/** A shape is centred on the point: that is where the user is looking. */
export function makeShape(shape: FreeformShape, at: Pt): FreeformItem {
  const { w, h } = shapeSize(shape)
  return { id: newId(), kind: 'shape', shape, x: at.x - w / 2, y: at.y - h / 2, w, h, runs: [] }
}

export function makeContainer(at: Pt): FreeformItem {
  const { w, h } = CONTAINER_SIZE
  return { id: newId(), kind: 'container', x: at.x - w / 2, y: at.y - h / 2, w, h, runs: [] }
}

export function makePicture(image: ItemImage, at: Pt): FreeformItem {
  const h = image.w / image.ratio
  return { id: newId(), kind: 'picture', x: at.x - image.w / 2, y: at.y - h / 2, w: image.w, h, runs: [], image }
}

export function addItems(doc: FreeformDoc, items: FreeformItem[]): FreeformDoc {
  return { ...doc, items: [...doc.items, ...items] }
}

// --- edits ------------------------------------------------------------------

export function updateItems(
  doc: FreeformDoc,
  ids: ReadonlySet<string>,
  edit: (item: FreeformItem) => Partial<FreeformItem>,
): FreeformDoc {
  return {
    ...doc,
    items: doc.items.map(item => ids.has(item.id) ? { ...item, ...edit(item) } : item),
  }
}

export function updateArrows(doc: FreeformDoc, ids: ReadonlySet<string>, patch: Partial<FreeformArrow>): FreeformDoc {
  return { ...doc, arrows: doc.arrows.map(arrow => ids.has(arrow.id) ? { ...arrow, ...patch } : arrow) }
}

/**
 * `ids` plus everything that follows them: the Tab branch under an item and
 * the contents of a container, to any depth.
 */
export function withDependents(doc: FreeformDoc, ids: Iterable<string>): Set<string> {
  const followers = new Map<string, string[]>()
  for (const item of doc.items) {
    for (const owner of [item.treeParentId, item.containerId]) {
      if (owner) {
        const list = followers.get(owner)
        if (list) {
          list.push(item.id)
        }
        else {
          followers.set(owner, [item.id])
        }
      }
    }
  }
  const out = new Set<string>()
  const queue = [...ids]
  while (queue.length) {
    const id = queue.pop()!
    if (!out.has(id)) {
      out.add(id)
      queue.push(...(followers.get(id) ?? []))
    }
  }
  return out
}

/** Delete items with what they hold, and every arrow that loses an end. */
export function removeItems(doc: FreeformDoc, ids: Iterable<string>): FreeformDoc {
  const gone = withDependents(doc, ids)
  if (!gone.size) {
    return doc
  }
  return {
    ...doc,
    items: doc.items.filter(item => !gone.has(item.id)),
    arrows: doc.arrows.filter(arrow => !gone.has(arrow.from.itemId) && !gone.has(arrow.to.itemId)),
  }
}

export function removeArrows(doc: FreeformDoc, ids: ReadonlySet<string>): FreeformDoc {
  return { ...doc, arrows: doc.arrows.filter(arrow => !ids.has(arrow.id)) }
}

/**
 * Move items by a distance. Tab children are skipped, because the tree places
 * them and they follow their root anyway.
 */
export function moveItems(doc: FreeformDoc, ids: Iterable<string>, dx: number, dy: number): FreeformDoc {
  const moving = withDependents(doc, ids)
  return {
    ...doc,
    items: doc.items.map(item => moving.has(item.id) && !item.treeParentId
      ? { ...item, x: item.x + dx, y: item.y + dy }
      : item),
  }
}

/** Put items in the container under them, or take them out of the one they left. */
export function setContainer(doc: FreeformDoc, ids: ReadonlySet<string>, containerId: string | undefined): FreeformDoc {
  if (containerId && withDependents(doc, ids).has(containerId)) {
    return doc
  }
  return updateItems(doc, ids, item => item.treeParentId ? {} : { containerId })
}

export function reorderItems(doc: FreeformDoc, ids: ReadonlySet<string>, to: 'front' | 'back'): FreeformDoc {
  const picked = doc.items.filter(item => ids.has(item.id))
  const rest = doc.items.filter(item => !ids.has(item.id))
  return { ...doc, items: to === 'front' ? [...rest, ...picked] : [...picked, ...rest] }
}

// --- Tab trees --------------------------------------------------------------

/**
 * A Tab child. The first level is boxes and anything deeper is plain text, as
 * in r-node: a tree made of boxes all the way down is mostly outlines.
 */
export function addTreeChild(doc: FreeformDoc, parentId: string): { doc: FreeformDoc, id: string } {
  const parent = doc.items.find(item => item.id === parentId)!
  const at = { x: parent.x, y: parent.y }
  const child = parent.treeParentId ? makeText(at) : makeShape('rect', at)
  child.treeParentId = parentId
  return { doc: addItems(doc, [child]), id: child.id }
}

/** A sibling right after `id` in its column, looking like it. */
export function addTreeSibling(doc: FreeformDoc, id: string): { doc: FreeformDoc, id: string } {
  const index = doc.items.findIndex(item => item.id === id)
  const like = { ...doc.items[index] }
  delete like.image
  const sibling: FreeformItem = { ...like, id: newId(), runs: [], kind: like.kind === 'picture' ? 'text' : like.kind }
  const items = [...doc.items]
  items.splice(index + 1, 0, sibling)
  return { doc: { ...doc, items }, id: sibling.id }
}

/**
 * Hang `id` (with its branch) from `parentId`, before `beforeId` or last.
 * Refused when the new parent is inside the branch being moved.
 */
export function moveInTree(doc: FreeformDoc, id: string, parentId: string, beforeId?: string): FreeformDoc {
  const moving = doc.items.find(item => item.id === id)
  if (!moving || withDependents(doc, [id]).has(parentId)) {
    return doc
  }
  const items = doc.items.filter(item => item.id !== id)
  const before = beforeId ? items.findIndex(item => item.id === beforeId) : -1
  items.splice(before < 0 ? items.length : before, 0, { ...moving, containerId: undefined, treeParentId: parentId })
  return { ...doc, items }
}

/** Cut a Tab child loose; it stays where the tree had put it. */
export function detachFromTree(doc: FreeformDoc, ids: ReadonlySet<string>, boxes: ReadonlyMap<string, Rect>): FreeformDoc {
  return updateItems(doc, ids, (item) => {
    const box = boxes.get(item.id)
    return item.treeParentId && box ? { treeParentId: undefined, x: box.x, y: box.y } : {}
  })
}

/** Where a drop at `y` lands among a parent's children: the one it goes before. */
export function dropBefore(
  doc: FreeformDoc,
  parentId: string,
  movingId: string,
  y: number,
  boxes: ReadonlyMap<string, Rect>,
): string | undefined {
  const siblings = (treeChildren(doc.items).get(parentId) ?? []).filter(item => item.id !== movingId)
  return siblings.find((item) => {
    const box = boxes.get(item.id)
    return box && y < box.y + box.h / 2
  })?.id
}

// --- text size --------------------------------------------------------------

function clampFont(size: number): number {
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size * 100) / 100))
}

/** Scale an item's text, including runs that carry their own size. */
export function scaleText(item: FreeformItem, factor: number): Partial<FreeformItem> {
  return {
    fontSize: clampFont((item.fontSize ?? DEFAULT_FONT_SIZE) * factor),
    runs: item.runs.some(run => run.fontSize)
      ? item.runs.map(run => run.fontSize ? { ...run, fontSize: clampFont(run.fontSize * factor) } : run)
      : item.runs,
  }
}

/**
 * Ctrl+drag on a handle: the box and its text stretch together, instead of the
 * text re-wrapping. Height becomes the font size and whatever width is left
 * over becomes `scaleX`, so an even drag leaves ordinary, undistorted text.
 */
export function freeTransform(item: FreeformItem, start: Rect, next: Rect): Partial<FreeformItem> {
  const fx = next.w / start.w
  const fy = next.h / start.h
  const stretch = (item.scaleX ?? 1) * fx / fy
  return {
    ...scaleText(item, fy),
    // An even drag must not leave 1.0000000002 behind: it would keep the text
    // on the stretched path for good.
    scaleX: Math.abs(stretch - 1) < 0.005 ? undefined : stretch,
    x: next.x,
    y: next.y,
    w: item.w === undefined ? undefined : next.w,
    h: item.h === undefined ? undefined : next.h,
    image: item.image ? { ...item.image, w: item.image.w * fx } : item.image,
  }
}

// --- copy, duplicate --------------------------------------------------------

export interface FreeformClip {
  items: FreeformItem[]
  arrows: FreeformArrow[]
}

/** The selection and what hangs from it, with positions fixed as drawn. */
export function copyItems(doc: FreeformDoc, ids: Iterable<string>, boxes: ReadonlyMap<string, Rect>): FreeformClip {
  const taken = withDependents(doc, ids)
  return {
    items: doc.items.filter(item => taken.has(item.id)).map((item) => {
      const box = boxes.get(item.id)
      const copy = { ...item, x: box?.x ?? item.x, y: box?.y ?? item.y }
      if (copy.treeParentId && !taken.has(copy.treeParentId)) {
        delete copy.treeParentId
      }
      if (copy.containerId && !taken.has(copy.containerId)) {
        delete copy.containerId
      }
      return copy
    }),
    arrows: doc.arrows.filter(arrow => taken.has(arrow.from.itemId) && taken.has(arrow.to.itemId)),
  }
}

/** Paste under fresh ids. `ids` is what to select: the pasted top level. */
export function pasteClip(doc: FreeformDoc, clip: FreeformClip, dx: number, dy: number): { doc: FreeformDoc, ids: string[] } {
  const renamed = new Map(clip.items.map(item => [item.id, newId()]))
  const items = clip.items.map((item): FreeformItem => ({
    ...item,
    id: renamed.get(item.id)!,
    x: item.x + dx,
    y: item.y + dy,
    treeParentId: item.treeParentId && renamed.get(item.treeParentId),
    containerId: item.containerId && renamed.get(item.containerId),
  }))
  const arrows = clip.arrows.map(arrow => ({
    ...arrow,
    id: newId(),
    from: { ...arrow.from, itemId: renamed.get(arrow.from.itemId)! },
    to: { ...arrow.to, itemId: renamed.get(arrow.to.itemId)! },
  }))
  return {
    doc: { ...doc, items: [...doc.items, ...items], arrows: [...doc.arrows, ...arrows] },
    ids: items.filter(item => !item.treeParentId && !item.containerId).map(item => item.id),
  }
}

// --- align ------------------------------------------------------------------

export type Alignment = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'distribute-x' | 'distribute-y'

/**
 * Align or space out items. Tab children are left to their tree, and what is
 * in a container that is being aligned too comes along with it.
 */
export function alignItems(doc: FreeformDoc, ids: ReadonlySet<string>, boxes: ReadonlyMap<string, Rect>, how: Alignment): FreeformDoc {
  const led = new Set([...ids].flatMap(id => [...withDependents(doc, [id])].filter(each => each !== id)))
  const picked = doc.items
    .filter(item => ids.has(item.id) && !led.has(item.id) && !item.treeParentId && boxes.has(item.id))
    .map(item => ({ id: item.id, box: boxes.get(item.id)! }))
  if (picked.length < 2) {
    return doc
  }
  const left = Math.min(...picked.map(({ box }) => box.x))
  const top = Math.min(...picked.map(({ box }) => box.y))
  const right = Math.max(...picked.map(({ box }) => box.x + box.w))
  const bottom = Math.max(...picked.map(({ box }) => box.y + box.h))
  const moves = new Map<string, Pt>()

  if (how === 'distribute-x' || how === 'distribute-y') {
    const across = how === 'distribute-x'
    const sorted = [...picked].sort((a, b) => across ? a.box.x - b.box.x : a.box.y - b.box.y)
    const used = sorted.reduce((sum, { box }) => sum + (across ? box.w : box.h), 0)
    const gap = ((across ? right - left : bottom - top) - used) / (sorted.length - 1)
    let cursor = across ? left : top
    for (const { id, box } of sorted) {
      moves.set(id, across ? { x: cursor - box.x, y: 0 } : { x: 0, y: cursor - box.y })
      cursor += (across ? box.w : box.h) + gap
    }
  }
  else {
    for (const { id, box } of picked) {
      const targets: Record<string, Pt> = {
        left: { x: left - box.x, y: 0 },
        centre: { x: (left + right - box.w) / 2 - box.x, y: 0 },
        right: { x: right - box.w - box.x, y: 0 },
        top: { x: 0, y: top - box.y },
        middle: { x: 0, y: (top + bottom - box.h) / 2 - box.y },
        bottom: { x: 0, y: bottom - box.h - box.y },
      }
      moves.set(id, targets[how])
    }
  }
  // One at a time, so a container takes its contents along.
  return [...moves].reduce((next, [id, by]) => by.x || by.y ? moveItems(next, [id], by.x, by.y) : next, doc)
}

// --- arrows -----------------------------------------------------------------

/** A new arrow, or the same document when both ends are on one item. */
export function addArrow(doc: FreeformDoc, from: ArrowEnd, to: ArrowEnd): { doc: FreeformDoc, id: string | null } {
  if (from.itemId === to.itemId) {
    return { doc, id: null }
  }
  const arrow: FreeformArrow = { id: newId(), from, to }
  return { doc: { ...doc, arrows: [...doc.arrows, arrow] }, id: arrow.id }
}

export function isBlank(runs: readonly TextRun[]): boolean {
  return runs.every(run => !run.text.trim())
}

/** Every stored picture a board uses. */
export function imageIds(doc: FreeformDoc): Set<string> {
  return new Set(doc.items.flatMap(item => item.image ? [item.image.id] : []))
}

// --- loading ----------------------------------------------------------------

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

const KINDS = ['shape', 'text', 'picture', 'container']

/**
 * A stored or imported document made safe to draw, or null when it is not a
 * board at all. A chart file can be edited by hand or come from another
 * version, and one bad number in a transform blanks the whole board.
 */
export function repairDoc(input: unknown, id: string): FreeformDoc | null {
  const raw = input as Partial<FreeformDoc> | null
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
    return null
  }
  const seen = new Set<string>()
  const items: FreeformItem[] = []
  for (const item of raw.items) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id) || !KINDS.includes(item.kind)) {
      continue
    }
    seen.add(item.id)
    const next: FreeformItem = { ...item, x: isNumber(item.x) ? item.x : 0, y: isNumber(item.y) ? item.y : 0 }
    next.runs = Array.isArray(item.runs) ? item.runs.filter(run => run && typeof run.text === 'string') : []
    for (const key of ['w', 'h', 'fontSize', 'scaleX', 'strokeWidth'] as const) {
      if (next[key] !== undefined && !(isNumber(next[key]) && next[key]! > 0)) {
        delete next[key]
      }
    }
    if (next.rotation !== undefined && !isNumber(next.rotation)) {
      delete next.rotation
    }
    if (next.kind === 'shape' && !isFreeformShape(next.shape)) {
      next.shape = 'rect'
    }
    if (next.image && !(typeof next.image.id === 'string' && isNumber(next.image.w) && next.image.ratio > 0)) {
      delete next.image
    }
    items.push(next)
  }

  const byId = new Map(items.map(item => [item.id, item]))
  for (const key of ['treeParentId', 'containerId'] as const) {
    for (const item of items) {
      const owner = item[key]
      if (owner !== undefined && (!byId.has(owner) || (key === 'containerId' && byId.get(owner)!.kind !== 'container'))) {
        delete item[key]
      }
    }
    for (const item of items) {
      const path = new Set([item.id])
      let cursor = item
      while (cursor[key]) {
        if (path.has(cursor[key]!)) {
          delete cursor[key]
          break
        }
        path.add(cursor[key]!)
        cursor = byId.get(cursor[key]!)!
      }
    }
  }

  const arrows = (Array.isArray(raw.arrows) ? raw.arrows : []).filter(arrow =>
    arrow && typeof arrow.id === 'string'
    && byId.has(arrow.from?.itemId) && byId.has(arrow.to?.itemId)
    && arrow.from.itemId !== arrow.to.itemId)
  const canvas = raw.canvas
  const usable = !!canvas && [canvas.x, canvas.y, canvas.w, canvas.h].every(isNumber)
  const paper = usable
    ? { x: canvas.x, y: canvas.y, w: Math.max(CANVAS_MIN_W, canvas.w), h: Math.max(CANVAS_MIN_H, canvas.h) }
    : { x: 0, y: 0, w: CANVAS_DEFAULT_W, h: CANVAS_DEFAULT_H }
  return {
    id,
    schemaVersion: FREEFORM_SCHEMA_VERSION,
    paper: raw.paper === 'light' ? 'light' : 'dark',
    canvas: paper,
    tile: raw.tile && isNumber(raw.tile.x) && isNumber(raw.tile.y) ? { x: raw.tile.x, y: raw.tile.y } : placeTile(paper, items),
    items,
    arrows,
    updatedAt: isNumber(raw.updatedAt) ? raw.updatedAt : Date.now(),
  }
}
