<script setup lang="ts">
import type { FreeformClip } from '../../../freeform/ops'
import type { Anchor, ArrowEnd, FreeformArrow, FreeformItem, Pt, Rect } from '../../../freeform/types'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { panChart, reserveChartRoom } from '../../../composables/useChartPan'
import { cssZoomOf, useChartZoom } from '../../../composables/useChartZoom'
import { itemsToHtml, pastedRuns } from '../../../freeform/clipboard'
import {
  type CanvasCorner,
  itemSize,
  pointInRect,
  rectContains,
  resizeBox,
  resizedCanvas,
  type ResizeHandle,
  rotatedBounds,
  tileRect,
} from '../../../freeform/layout'
import { dropBefore, freeTransform, moveInTree, moveItems, setContainer, updateArrows, updateItems, withDependents } from '../../../freeform/ops'
import { plainToRuns } from '../../../freeform/richtext'
import { anchorAt, anchorPoint, type ArrowRoute, arrowRoute, headPath } from '../../../freeform/routing'
import { type InsertKind, useFreeformStore } from '../../../freeform/store'
import { CANVAS_MIN_H, CANVAS_MIN_W, DEFAULT_ARROW_WIDTH, GRID, MIN_ITEM_SIZE, TILE_SIZE } from '../../../freeform/types'
import { imagesFromDataTransfer } from '../../../helpers/imageDrop'
import { useStore } from '../../../store'
import FreeformContextMenu from './FreeformContextMenu.vue'
import FreeformInsertMenu from './FreeformInsertMenu.vue'
import FreeformItemView from './FreeformItem.vue'

/** Clipboard type only this app writes, so items survive a round trip exactly. */
const CLIP_TYPE = 'application/x-thoughtslibrary-freeform'
const DRAG_THRESHOLD = 3

const chartStore = useStore()
const store = useFreeformStore()
const { zoom } = useChartZoom()
const root = ref<HTMLElement | null>(null)

// --- coordinates ------------------------------------------------------------

/**
 * The board is a child of its tile and has no zoom or place of its own: one
 * board unit is one chart pixel, and the tile's cover is where `doc.tile` says.
 *
 * The element itself undoes the chart's CSS zoom and the world inside applies
 * it again as a transform. Text then wraps the same at every zoom, which CSS
 * zoom does not promise, and handles and menus keep their size on screen.
 */
const camera = computed(() => ({ x: -store.paper.x * zoom.value, y: -store.paper.y * zoom.value, zoom: zoom.value }))

const placeStyle = computed(() => {
  const { x, y, w, h } = store.paper
  const tile = store.doc?.tile ?? { x: 0, y: 0 }
  return {
    zoom: 1 / zoom.value,
    left: `${(TILE_SIZE / 2 + x - tile.x) * zoom.value}px`,
    top: `${(TILE_SIZE / 2 + y - tile.y) * zoom.value}px`,
    width: `${w * zoom.value}px`,
    height: `${h * zoom.value}px`,
  }
})

const dots = computed(() => `${20 * zoom.value}px ${20 * zoom.value}px`)

/**
 * The element's own pixels under a pointer, from its corner. The app draws itself at its own CSS zoom, so
 * the rectangle the browser reports is in screen pixels while everything in
 * here is laid out in the element's own.
 */
function viewPoint(event: { clientX: number, clientY: number }): Pt {
  const el = root.value!
  const rect = el.getBoundingClientRect()
  const scale = rect.width / el.offsetWidth || 1
  return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale }
}

function toBoard(p: Pt): Pt {
  const { x, y, zoom } = camera.value
  return { x: (p.x - x) / zoom, y: (p.y - y) / zoom }
}

const boardPoint = (event: { clientX: number, clientY: number }) => toBoard(viewPoint(event))

const worldStyle = computed(() => ({
  transform: `translate(${camera.value.x}px, ${camera.value.y}px) scale(${camera.value.zoom})`,
}))

/** A board rectangle in the element's pixels, for handles that keep their size. */
function screenRect(box: Rect) {
  const { x, y, zoom } = camera.value
  return { left: `${box.x * zoom + x}px`, top: `${box.y * zoom + y}px`, width: `${box.w * zoom}px`, height: `${box.h * zoom}px` }
}

/** The part of the chart area that can be seen, in the element's pixels. */
function visibleArea(): Rect {
  const view = document.querySelector('.chart-viewport')!.getBoundingClientRect()
  const dock = document.querySelector('.ff-dock')?.getBoundingClientRect()
  const top = Math.max(view.top, dock?.bottom ?? 0)
  const a = viewPoint({ clientX: view.left, clientY: top })
  const b = viewPoint({ clientX: view.right, clientY: view.bottom })
  const margin = 10
  // Leaves out the scrollbars, which the rectangle counts in.
  return { x: a.x + margin, y: a.y + margin, w: b.x - a.x - margin * 2 - 12, h: b.y - a.y - margin * 2 - 12 }
}

// --- what to draw -----------------------------------------------------------

const containers = computed(() => store.doc?.items.filter(item => item.kind === 'container') ?? [])
const others = computed(() => store.doc?.items.filter(item => item.kind !== 'container') ?? [])

/** A box as an arrow meets it: upright around a turned item. */
function outer(id: string): Rect | undefined {
  const box = store.boxes.get(id)
  return box && rotatedBounds(box, store.itemsById.get(id)?.rotation)
}

const treeLines = computed(() => (store.doc?.items ?? []).flatMap((item) => {
  const from = item.treeParentId && outer(item.treeParentId)
  const to = outer(item.id)
  if (!from || !to) {
    return []
  }
  const route = arrowRoute({ connector: 'elbow', fromAnchor: { x: 1, y: 0.5 }, toAnchor: { x: 0, y: 0.5 } }, from, to)
  return [{ id: item.id, d: route.d, head: headPath('triangle', route.end, DEFAULT_ARROW_WIDTH)!.d }]
}))

interface DrawnArrow {
  arrow: FreeformArrow
  route: ArrowRoute
  width: number
  start: ReturnType<typeof headPath>
  end: ReturnType<typeof headPath>
}

const arrows = computed<DrawnArrow[]>(() => (store.doc?.arrows ?? []).flatMap((arrow) => {
  const a = outer(arrow.from.itemId)
  const b = outer(arrow.to.itemId)
  if (!a || !b) {
    return []
  }
  const obstacles = arrow.connector === 'elbow'
    ? others.value.filter(item => item.id !== arrow.from.itemId && item.id !== arrow.to.itemId).map(item => outer(item.id)!)
    : []
  const route = arrowRoute({ connector: arrow.connector, fromAnchor: arrow.from.anchor, toAnchor: arrow.to.anchor }, a, b, obstacles)
  const width = arrow.width ?? DEFAULT_ARROW_WIDTH
  return [{
    arrow,
    route,
    width,
    start: headPath(arrow.startHead ?? 'none', route.start, width),
    end: headPath(arrow.endHead ?? 'triangle', route.end, width),
  }]
}))

/** The one item that shows handles. Several selected ones only show outlines. */
const soleItem = computed(() => store.selectedItems.length === 1 && !store.editingId ? store.selectedItems[0] : null)
const selectedDrawnArrow = computed(() => arrows.value.find(({ arrow }) => arrow.id === store.selectedArrowId) ?? null)

// --- gestures ---------------------------------------------------------------

const marquee = ref<Rect | null>(null)
/** A Tab child being carried: the tree owns its place, so only its picture moves. */
const carried = shallowRef<{ ids: ReadonlySet<string>, offset: Pt } | null>(null)
const targetId = ref<string | null>(null)
/** The line following the pointer while an arrow is being drawn. */
const draftArrow = ref<string | null>(null)

interface InsertMenu { view: Pt, within: Rect, at: Pt, from?: ArrowEnd }
const insertMenu = ref<InsertMenu | null>(null)
const contextMenu = ref<{ view: Pt, within: Rect } | null>(null)

/** The topmost item under a point that could hold an arrow or a Tab child. */
function itemAt(p: Pt, ignore: ReadonlySet<string> = new Set()): FreeformItem | undefined {
  return [...containers.value, ...others.value].reverse().find((item) => {
    const box = outer(item.id)
    return !ignore.has(item.id) && box && pointInRect(p, box)
  })
}

/**
 * Follow the pointer until it is released. `done(false)` means the gesture was
 * taken away (the window lost focus, a second button) and must leave no trace.
 */
let cancelTracking: (() => void) | null = null

function track(event: PointerEvent, move: (event: PointerEvent) => void, done: (event: PointerEvent, finished: boolean) => void) {
  const { pointerId } = event
  const stop = (last: PointerEvent, finished: boolean) => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    cancelTracking = null
    done(last, finished)
  }
  function onMove(next: PointerEvent) {
    if (next.pointerId === pointerId) {
      move(next)
    }
  }
  function onUp(next: PointerEvent) {
    if (next.pointerId === pointerId) {
      stop(next, true)
    }
  }
  function onCancel(next: PointerEvent) {
    if (next.pointerId === pointerId) {
      stop(next, false)
    }
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  cancelTracking = () => stop(event, false)
}

function beyondThreshold(a: PointerEvent, b: PointerEvent): boolean {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) >= DRAG_THRESHOLD
}

function onPointerdown(event: PointerEvent) {
  const el = event.target as HTMLElement
  if (el.closest('[contenteditable], .ff-menu, input')) {
    return
  }
  insertMenu.value = null
  contextMenu.value = null
  // Focus moves here, which is what commits an open text edit (its blur).
  root.value?.focus({ preventScroll: true })
  // The other buttons drag the whole chart: useChartPan.
  if (event.button !== 0) {
    return
  }
  const handle = el.closest<HTMLElement>('[data-handle], [data-rotate], [data-connect], [data-arrow-end], [data-corner]')
  if (handle) {
    const { handle: side, connect, arrowEnd, corner } = handle.dataset
    if (side) {
      startResize(event, side as ResizeHandle)
    }
    else if (connect) {
      startArrow(event, JSON.parse(connect) as Anchor)
    }
    else if (arrowEnd) {
      startReconnect(event, arrowEnd as 'from' | 'to')
    }
    else if (corner) {
      startCanvasResize(event, corner as CanvasCorner)
    }
    else {
      startRotate(event)
    }
    return
  }
  const arrowId = el.closest<SVGElement>('[data-arrow]')?.dataset.arrow
  if (arrowId) {
    store.selectArrow(arrowId)
    return
  }
  const id = el.closest<HTMLElement>('[data-item]')?.dataset.item
  if (id) {
    startItemDrag(event, id)
    return
  }
  startMarquee(event)
}

function startMarquee(event: PointerEvent) {
  const additive = event.shiftKey || event.ctrlKey || event.metaKey
  const before = additive ? [...store.selectedIds] : []
  if (!additive) {
    store.clearSelection()
  }
  const start = boardPoint(event)
  track(event, (next) => {
    const p = boardPoint(next)
    const area = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }
    marquee.value = area
    const caught = (store.doc?.items ?? []).filter(item => rectContains(area, outer(item.id)!)).map(item => item.id)
    store.select([...new Set([...before, ...caught])])
  }, () => {
    marquee.value = null
  })
}

function startItemDrag(event: PointerEvent, id: string) {
  const additive = event.shiftKey || event.ctrlKey || event.metaKey
  const wasSelected = store.selectedIds.has(id)
  if (additive) {
    store.select([id], true)
  }
  else if (!wasSelected) {
    store.select([id])
  }
  if (!store.selectedIds.has(id)) {
    return
  }
  const ids = new Set(store.selectedIds)
  const base = store.doc!
  const branch = withDependents(base, ids)
  const item = store.itemsById.get(id)!
  // Only a lone Tab child can be rehung. In a group the free items move and
  // their branches come along.
  const rehang = ids.size === 1 && !!item.treeParentId
  const start = boardPoint(event)
  let moved = false

  track(event, (next) => {
    if (!moved && !beyondThreshold(event, next)) {
      return
    }
    moved = true
    const p = boardPoint(next)
    const offset = { x: p.x - start.x, y: p.y - start.y }
    if (rehang) {
      carried.value = { ids: branch, offset }
      const over = itemAt(p, branch)
      targetId.value = over && over.kind !== 'container' ? over.id : null
      return
    }
    store.beginGesture()
    store.commit(moveItems(base, ids, offset.x, offset.y))
    targetId.value = store.containerAt(p, branch) ?? null
  }, (last, finished) => {
    const over = targetId.value
    targetId.value = null
    carried.value = null
    if (!moved) {
      // A plain click inside a multiple selection narrows it to this item.
      if (wasSelected && !additive) {
        store.select([id])
      }
      return
    }
    if (rehang) {
      if (finished) {
        const parent = over ?? item.treeParentId!
        const centre = store.boxes.get(id)!
        const y = centre.y + centre.h / 2 + boardPoint(last).y - start.y
        store.commit(moveInTree(base, id, parent, dropBefore(base, parent, id, y, store.boxes)))
      }
      return
    }
    if (finished && store.doc) {
      // Things already inside a dragged container stay in it.
      const loose = new Set([...ids].filter((each) => {
        const owner = store.itemsById.get(each)?.containerId
        return !owner || !branch.has(owner)
      }))
      if ([...loose].some(each => store.itemsById.get(each)?.containerId !== (over ?? undefined))) {
        store.commit(setContainer(store.doc, loose, over ?? undefined))
      }
    }
    store.endGesture(finished)
  })
}

function startResize(event: PointerEvent, handle: ResizeHandle) {
  const item = soleItem.value
  const box = item && store.boxes.get(item.id)
  if (!item || !box) {
    return
  }
  const ids = new Set([item.id])
  const base = store.doc!
  const start = boardPoint(event)
  store.beginGesture()
  track(event, (next) => {
    const p = boardPoint(next)
    // Pictures always behave like this: there is no text to re-wrap, and a
    // squashed photo is never what a corner drag was for.
    const transform = next.ctrlKey || next.metaKey
    const picture = item.kind === 'picture'
    const target = resizeBox(box, handle, p.x - start.x, p.y - start.y, {
      keepRatio: next.shiftKey || picture,
      grid: next.altKey || transform || picture ? 0 : GRID,
      min: transform || picture ? { w: 4, h: 4 } : { w: MIN_ITEM_SIZE, h: MIN_ITEM_SIZE },
      rotation: item.rotation,
    })
    store.commit(updateItems(base, ids, (current) => {
      if (transform && !picture) {
        return freeTransform(current, box, target)
      }
      const sideways = handle !== 'n' && handle !== 's'
      const upright = handle !== 'e' && handle !== 'w'
      const patch: Partial<FreeformItem> = { x: target.x, y: target.y }
      if (sideways || picture || next.shiftKey) {
        patch.w = target.w
      }
      if (upright || picture || next.shiftKey) {
        patch.h = target.h
      }
      return patch
    }))
    keepOppositeEdge(item, handle, box)
  }, (_last, finished) => store.endGesture(finished))
}

/**
 * Text decides the least height a box can have. Pulling the top edge down past
 * it would otherwise keep the height and push the whole box downwards.
 */
function keepOppositeEdge(item: FreeformItem, handle: ResizeHandle, start: Rect) {
  const now = store.boxes.get(item.id)
  if (!now || item.rotation || item.treeParentId || !handle.includes('n')) {
    return
  }
  const slip = now.y + now.h - (start.y + start.h)
  if (Math.abs(slip) > 0.5 && store.doc) {
    store.commit(updateItems(store.doc, new Set([item.id]), current => ({ y: current.y - slip })))
  }
}

function startRotate(event: PointerEvent) {
  const item = soleItem.value
  const box = item && store.boxes.get(item.id)
  if (!item || !box) {
    return
  }
  const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  const angleAt = (p: Pt) => Math.atan2(p.y - centre.y, p.x - centre.x) * 180 / Math.PI
  const from = angleAt(boardPoint(event))
  const base = store.doc!
  store.beginGesture()
  track(event, (next) => {
    let angle = (item.rotation ?? 0) + angleAt(boardPoint(next)) - from
    angle = next.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle)
    angle = ((angle % 360) + 360) % 360
    store.commit(updateItems(base, new Set([item.id]), () => ({ rotation: angle || undefined })))
  }, (_last, finished) => store.endGesture(finished))
}

/** Where an arrow would attach at a point, if anywhere. */
function endAt(p: Pt, not: string): ArrowEnd | null {
  const item = itemAt(p, new Set([not]))
  return item ? { itemId: item.id, anchor: anchorAt(outer(item.id)!, p, 10 / zoom.value) } : null
}

function followArrow(p: Pt, fixed: ArrowEnd, forwards: boolean) {
  const hit = endAt(p, fixed.itemId)
  targetId.value = hit?.itemId ?? null
  const box = outer(fixed.itemId)!
  const other = hit ? outer(hit.itemId)! : { x: p.x, y: p.y, w: 0, h: 0 }
  const route = forwards
    ? arrowRoute({ fromAnchor: fixed.anchor, toAnchor: hit?.anchor }, box, other)
    : arrowRoute({ fromAnchor: hit?.anchor, toAnchor: fixed.anchor }, other, box)
  draftArrow.value = `${route.d} ${headPath('triangle', route.end, DEFAULT_ARROW_WIDTH)!.d}`
  return hit
}

function endArrowDraft() {
  targetId.value = null
  draftArrow.value = null
}

function startArrow(event: PointerEvent, anchor: Anchor) {
  const item = soleItem.value
  if (!item) {
    return
  }
  const from: ArrowEnd = { itemId: item.id, anchor }
  track(event, next => void followArrow(boardPoint(next), from, true), (last, finished) => {
    endArrowDraft()
    if (!finished || !beyondThreshold(event, last)) {
      return
    }
    const at = boardPoint(last)
    const hit = endAt(at, from.itemId)
    if (hit) {
      store.connect(from, hit)
    }
    else if (!pointInRect(at, outer(item.id)!)) {
      // Dropped on empty paper: pick what it should point at.
      insertMenu.value = { view: viewPoint(last), within: visibleArea(), at, from }
    }
  })
}

function startReconnect(event: PointerEvent, end: 'from' | 'to') {
  const arrow = store.selectedArrow
  if (!arrow) {
    return
  }
  const fixed = end === 'from' ? arrow.to : arrow.from
  track(event, next => void followArrow(boardPoint(next), fixed, end === 'to'), (last, finished) => {
    endArrowDraft()
    const hit = finished && beyondThreshold(event, last) ? endAt(boardPoint(last), fixed.itemId) : null
    if (hit && store.doc) {
      store.commit(updateArrows(store.doc, new Set([arrow.id]), { [end]: hit }))
    }
  })
}

function startCanvasResize(event: PointerEvent, corner: CanvasCorner) {
  const start = boardPoint(event)
  const from = store.paper
  store.beginGesture()
  track(event, (next) => {
    const p = boardPoint(next)
    store.setCanvas(resizedCanvas(from, corner, p.x - start.x, p.y - start.y, store.content, { w: CANVAS_MIN_W, h: CANVAS_MIN_H }))
  }, (_last, finished) => store.endGesture(finished))
}

// --- arrow label ------------------------------------------------------------

const labelInput = ref<HTMLInputElement | null>(null)

function onLabelChange(event: Event) {
  store.patchArrow({ label: (event.target as HTMLInputElement).value.trim() || undefined })
}

// --- double click, menus ----------------------------------------------------

function onDblclick(event: MouseEvent) {
  const el = event.target as HTMLElement
  if (el.closest('[contenteditable], .ff-menu, [data-handle], [data-connect], [data-rotate], [data-corner]')) {
    return
  }
  if (el.closest('[data-arrow]')) {
    labelInput.value?.focus()
    return
  }
  const at = boardPoint(event)
  const id = el.closest<HTMLElement>('[data-item]')?.dataset.item
  const item = id ? store.itemsById.get(id) : undefined
  // Inside a container, below its title, is empty paper like any other.
  if (item && !(item.kind === 'container' && at.y > store.boxes.get(item.id)!.y + 30)) {
    store.startEdit(item.id)
    return
  }
  if (pointInRect(at, store.paper)) {
    insertMenu.value = { view: viewPoint(event), within: visibleArea(), at }
  }
}

function onInsert(kind: InsertKind) {
  const menu = insertMenu.value
  insertMenu.value = null
  if (menu) {
    store.insert(kind, menu.at, menu.from)
  }
}

/**
 * Where things go that were not put anywhere in particular: the middle of the
 * paper in view, or beside the tile when that is what is in the middle.
 */
function freeSpot(): Pt {
  const area = visibleArea()
  const middle = toBoard({ x: area.x + area.w / 2, y: area.y + area.h / 2 })
  const { x, y, w, h } = store.paper
  const spot = { x: Math.max(x, Math.min(middle.x, x + w)), y: Math.max(y, Math.min(middle.y, y + h)) }
  const tile = tileRect(store.doc!.tile)
  const near = { x: tile.x - 80, y: tile.y - 60, w: tile.w + 160, h: tile.h + 120 }
  return pointInRect(spot, near) ? { x: tile.x + tile.w + 110, y: store.doc!.tile.y } : spot
}

function openInsertMenu() {
  const within = visibleArea()
  insertMenu.value = { view: { x: within.x + within.w / 2 - 150, y: within.y }, within, at: freeSpot() }
}

function closeContextMenu() {
  contextMenu.value = null
  // The colour wheel may have had the focus, and the shortcuts need it here.
  root.value?.focus({ preventScroll: true })
}

function onContextmenu(event: MouseEvent) {
  const el = event.target as HTMLElement
  if (el.closest('[contenteditable]')) {
    return
  }
  event.preventDefault()
  if (el.closest('.ff-menu')) {
    return
  }
  const id = el.closest<HTMLElement>('[data-item]')?.dataset.item
  const arrowId = el.closest<SVGElement>('[data-arrow]')?.dataset.arrow
  if (arrowId) {
    store.selectArrow(arrowId)
  }
  else if (id && !store.selectedIds.has(id)) {
    store.select([id])
  }
  else if (!id) {
    store.clearSelection()
  }
  insertMenu.value = null
  contextMenu.value = { view: viewPoint(event), within: visibleArea() }
}

// --- keyboard ---------------------------------------------------------------

const NUDGES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** Returns whether the key meant something here. */
function handleKey(event: KeyboardEvent): boolean {
  const ctrl = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()
  if (event.key === 'Escape') {
    if (cancelTracking) {
      cancelTracking()
    }
    else if (insertMenu.value || contextMenu.value) {
      insertMenu.value = null
      contextMenu.value = null
    }
    else if (store.selectedIds.size || store.selectedArrowId) {
      store.clearSelection()
    }
    else {
      chartStore.closeFreeformNote()
    }
    return true
  }
  if (ctrl) {
    const actions: Record<string, () => void> = {
      'z': () => event.shiftKey ? store.redo() : store.undo(),
      'y': store.redo,
      'a': store.selectAll,
      'd': store.duplicate,
      ']': () => store.reorder('front'),
      '[': () => store.reorder('back'),
    }
    actions[key]?.()
    return key in actions
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    store.remove()
    return true
  }
  if (!store.selectedIds.size) {
    // Tab means "add a child" here. Letting it walk out into the sidebar
    // whenever nothing is selected would send the next keys there.
    return event.key === 'Tab'
  }
  const nudge = NUDGES[event.key]
  if (nudge) {
    const distance = event.shiftKey ? 10 : 1
    store.nudge(nudge[0] * distance, nudge[1] * distance)
    return true
  }
  if (store.selectedIds.size !== 1) {
    return false
  }
  const [id] = store.selectedIds
  if (event.key === 'Tab') {
    store.addChild()
    return true
  }
  if (event.key === 'Enter') {
    store.addSibling()
    return true
  }
  if (event.key === 'F2' || event.key === ' ') {
    store.startEdit(id)
    return true
  }
  if (event.key.length === 1 && !event.altKey) {
    store.startEdit(id, event.key)
    return true
  }
  return false
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || (event.target as HTMLElement).closest('input')) {
    return
  }
  if (handleKey(event)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

// --- clipboard and drops ----------------------------------------------------

/** Last place the pointer was over the board, where a paste should land. */
let pointer: Pt | null = null

function onPointermove(event: PointerEvent) {
  pointer = boardPoint(event)
}

function onCopy(event: ClipboardEvent) {
  const clip = store.copy()
  if (!clip || !event.clipboardData) {
    return
  }
  event.preventDefault()
  event.clipboardData.setData(CLIP_TYPE, JSON.stringify(clip))
  event.clipboardData.setData('text/plain', clip.items.map(item => item.runs.map(run => run.text).join('')).filter(Boolean).join('\n\n'))
  const html = itemsToHtml(clip.items)
  if (html) {
    event.clipboardData.setData('text/html', html)
  }
}

function onCut(event: ClipboardEvent) {
  onCopy(event)
  if (event.defaultPrevented) {
    store.remove()
  }
}

function pasteText(data: DataTransfer, at: Pt) {
  const html = data.getData('text/html')
  const runs = html
    ? pastedRuns(html, store.backgroundAt(at))
    : plainToRuns(data.getData('text/plain').replace(/\r\n?/g, '\n'))
  store.insertTextBlock(runs, at)
}

async function addPictures(data: DataTransfer, at: Pt, onto?: string): Promise<boolean> {
  const { files, url } = imagesFromDataTransfer(data)
  if (files.length) {
    await store.insertPictures(files, at, onto)
    return true
  }
  if (!url) {
    return false
  }
  try {
    const blob = await (await fetch(url)).blob()
    if (!blob.type.startsWith('image/')) {
      throw new Error('not an image')
    }
    await store.insertPictures([blob], at, onto)
  }
  catch {
    store.saveError = 'That site does not let its picture be copied. Save it to a file and drop the file here.'
  }
  return true
}

function onPaste(event: ClipboardEvent) {
  const data = event.clipboardData
  if (!data || (event.target as HTMLElement).closest('input')) {
    return
  }
  event.preventDefault()
  const at = pointer ?? freeSpot()
  const clip = data.getData(CLIP_TYPE)
  if (clip) {
    store.paste(JSON.parse(clip) as FreeformClip, at)
    return
  }
  // Text wins over a picture of it: a spreadsheet copies both.
  if (data.getData('text/plain').trim()) {
    pasteText(data, at)
    return
  }
  const onto = soleItem.value?.kind === 'shape' ? soleItem.value.id : undefined
  void addPictures(data, at, onto)
}

function onDragover(event: DragEvent) {
  event.preventDefault()
  event.stopPropagation()
}

function onDrop(event: DragEvent) {
  event.preventDefault()
  event.stopPropagation()
  const data = event.dataTransfer
  if (!data) {
    return
  }
  const at = boardPoint(event)
  const onto = itemAt(at)
  const images = imagesFromDataTransfer(data)
  if (images.files.length || images.url) {
    void addPictures(data, at, onto?.kind === 'shape' ? onto.id : undefined)
  }
  else if (data.getData('text/plain').trim()) {
    pasteText(data, at)
  }
}

// --- place on the chart -----------------------------------------------------

/** Make the chart scroll far enough to reach every edge of the paper. */
function updateRoom() {
  const chart = document.querySelector('#chart')
  if (!root.value || !chart) {
    return
  }
  const paper = root.value.getBoundingClientRect()
  const grid = chart.getBoundingClientRect()
  const scale = cssZoomOf(chart)
  reserveChartRoom({
    left: (grid.left - paper.left) / scale,
    top: (grid.top - paper.top) / scale,
    right: (paper.right - grid.right) / scale,
    bottom: (paper.bottom - grid.bottom) / scale,
  })
}

/** Bring the paper into view, or its tile when the paper is larger than that. */
function reveal() {
  const viewport = document.querySelector<HTMLElement>('.chart-viewport')
  if (!viewport || !root.value) {
    return
  }
  const area = visibleArea()
  const tile = { x: store.doc!.tile.x * zoom.value + camera.value.x, y: store.doc!.tile.y * zoom.value + camera.value.y }
  const shift = (start: number, length: number, from: number, size: number, middle: number) => length > size
    ? middle - from - size / 2
    : Math.min(0, start - from) || Math.max(0, start + length - from - size)
  // The element's pixels are the size of the viewport's: both leave out only
  // the chart's zoom.
  viewport.scrollBy({
    left: shift(0, root.value.offsetWidth, area.x, area.w, tile.x),
    top: shift(0, root.value.offsetHeight, area.y, area.h, tile.y),
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
}

/** In the layer view the board is not inside what scrolls, so it says so itself. */
function onWheel(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey || !root.value?.closest('.focus-overlay') || (event.target as HTMLElement).closest('.ff-menu')) {
    return
  }
  event.preventDefault()
  const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 800 : 1
  const sideways = event.shiftKey && !event.deltaX
  panChart((sideways ? event.deltaY : event.deltaX) * unit, (sideways ? 0 : event.deltaY) * unit)
}

const tools = { openInsertMenu, addFiles: (files: File[]) => void store.insertPictures(files, freeSpot()) }

let revealTimer: ReturnType<typeof setTimeout> | undefined

watch(() => store.paper, updateRoom, { flush: 'post' })

// Menus are placed in screen pixels, which a zoom leaves pointing elsewhere.
watch(zoom, () => {
  insertMenu.value = null
  contextMenu.value = null
})

onMounted(() => {
  const el = root.value!
  store.board = tools
  el.addEventListener('wheel', onWheel, { passive: false })
  updateRoom()
  // The texts are measured a frame after they are drawn, which can still make
  // the paper larger and would stop a scroll that is under way.
  revealTimer = setTimeout(reveal, 60)
  el.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  clearTimeout(revealTimer)
  cancelTracking?.()
  if (store.board === tools) {
    store.board = null
  }
  root.value?.removeEventListener('wheel', onWheel)
})

// Ending an edit removes the focused editor, and with nothing focused every
// shortcut would go to the app behind the board.
watch(() => store.editingId, (id) => {
  const focused = document.activeElement
  if (!id && (!focused || focused === document.body || root.value?.contains(focused))) {
    root.value?.focus({ preventScroll: true })
  }
}, { flush: 'post' })

const RESIZE_HANDLES: ResizeHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const CORNERS: CanvasCorner[] = ['nw', 'ne', 'sw', 'se']
const CONNECTORS: { side: string, anchor: Anchor }[] = [
  { side: 'top', anchor: { x: 0.5, y: 0 } },
  { side: 'right', anchor: { x: 1, y: 0.5 } },
  { side: 'bottom', anchor: { x: 0.5, y: 1 } },
  { side: 'left', anchor: { x: 0, y: 0.5 } },
]

function arrowEndStyle(p: Pt) {
  const { x, y, zoom } = camera.value
  return { left: `${p.x * zoom + x}px`, top: `${p.y * zoom + y}px` }
}

/** The smallest box the selected item's text allows; a hint while resizing. */
const selectionBoxes = computed(() => store.selectedItems.map(item => ({
  id: item.id,
  rotation: item.rotation,
  box: carried.value ? null : store.boxes.get(item.id) ?? { x: item.x, y: item.y, ...itemSize(item) },
})))

const carriedOffset = (id: string) => carried.value?.ids.has(id) ? carried.value.offset : null
const targetAnchor = computed(() => draftArrow.value && targetId.value ? outer(targetId.value) : null)
</script>

<template>
  <!-- Two layers, one under the tile's cover and one over it: the tile is part
       of the paper, and things can be drawn across it. -->
  <div class="ff-sheet" :class="`ff-paper-${store.doc?.paper ?? 'dark'}`" :style="{ ...placeStyle, backgroundSize: dots }" data-html2canvas-ignore />
  <div
    ref="root"
    class="ff-board"
    :style="placeStyle"
    data-html2canvas-ignore
    :class="`ff-paper-${store.doc?.paper ?? 'dark'}`"
    tabindex="0"
    role="application"
    aria-label="Freeform note"
    @pointerdown="onPointerdown"
    @pointermove="onPointermove"
    @pointerleave="pointer = null"
    @dblclick="onDblclick"
    @click.stop
    @contextmenu="onContextmenu"
    @keydown="onKeydown"
    @copy="onCopy"
    @cut="onCut"
    @paste="onPaste"
    @dragover="onDragover"
    @drop="onDrop"
  >
    <div class="ff-world" :style="worldStyle">
      <FreeformItemView
        v-for="item in containers"
        :key="item.id"
        :item="item"
        :box="store.boxes.get(item.id)!"
        :editing="store.editingId === item.id"
        :target="targetId === item.id"
        :offset="carriedOffset(item.id)"
      />

      <svg class="ff-lines">
        <g v-for="line in treeLines" :key="line.id" class="ff-tree-line" :class="{ 'ff-carried': carried?.ids.has(line.id) }">
          <path :d="line.d" />
          <path :d="line.head" class="ff-head" />
        </g>
        <g
          v-for="{ arrow, route, width, start, end } in arrows"
          :key="arrow.id"
          class="ff-arrow"
          :class="{ selected: arrow.id === store.selectedArrowId }"
          :data-arrow="arrow.id"
          :style="{ '--ff-arrow': arrow.color }"
        >
          <path :d="route.d" class="ff-arrow-grab" :style="{ strokeWidth: 12 / zoom }" />
          <path :d="route.d" :style="{ strokeWidth: width, strokeDasharray: arrow.dashed ? `${width * 4} ${width * 3}` : undefined }" />
          <path v-if="start" :d="start.d" :class="{ 'ff-head': start.fill }" :style="{ strokeWidth: width }" />
          <path v-if="end" :d="end.d" :class="{ 'ff-head': end.fill }" :style="{ strokeWidth: width }" />
        </g>
      </svg>

      <FreeformItemView
        v-for="item in others"
        :key="item.id"
        :item="item"
        :box="store.boxes.get(item.id)!"
        :editing="store.editingId === item.id"
        :target="targetId === item.id"
        :offset="carriedOffset(item.id)"
      />

      <div
        v-for="{ arrow, route } in arrows.filter(entry => entry.arrow.label && entry.arrow.id !== store.selectedArrowId)"
        :key="arrow.id"
        class="ff-arrow-label"
        :data-arrow="arrow.id"
        :style="{ left: `${route.mid.x}px`, top: `${route.mid.y}px` }"
      >
        {{ arrow.label }}
      </div>
      <svg v-if="draftArrow" class="ff-lines ff-draft">
        <path :d="draftArrow" />
        <template v-if="targetAnchor">
          <circle
            v-for="{ side, anchor } in CONNECTORS"
            :key="side"
            :cx="anchorPoint(targetAnchor, anchor).x"
            :cy="anchorPoint(targetAnchor, anchor).y"
            :r="3.5 / zoom"
          />
        </template>
      </svg>
    </div>

    <!-- Everything below is laid out in screen pixels, so handles stay the
         same size at any zoom. -->
    <template v-for="{ id, box, rotation } in selectionBoxes" :key="id">
      <div
        v-if="box"
        class="ff-selection"
        :class="{ sole: soleItem?.id === id }"
        :style="{ ...screenRect(box), transform: rotation ? `rotate(${rotation}deg)` : undefined }"
      >
        <template v-if="soleItem?.id === id">
          <span v-for="handle in RESIZE_HANDLES" :key="handle" class="ff-handle" :class="`ff-handle-${handle}`" :data-handle="handle" />
          <span
            v-for="{ side, anchor } in CONNECTORS"
            :key="side"
            class="ff-connector"
            :class="`ff-connector-${side}`"
            :data-connect="JSON.stringify(anchor)"
            title="Drag to draw an arrow"
          />
          <span v-if="!soleItem.treeParentId" class="ff-rotate" data-rotate="1" title="Drag to rotate (Shift: steps of 15°)" />
        </template>
      </div>
    </template>

    <template v-if="selectedDrawnArrow && !draftArrow">
      <span class="ff-arrow-end" data-arrow-end="from" :style="arrowEndStyle(selectedDrawnArrow.route.start.tip)" />
      <span class="ff-arrow-end" data-arrow-end="to" :style="arrowEndStyle(selectedDrawnArrow.route.end.tip)" />
      <input
        :key="selectedDrawnArrow.arrow.id"
        ref="labelInput"
        class="ff-label-input"
        type="text"
        placeholder="Label"
        aria-label="Arrow label"
        :value="selectedDrawnArrow.arrow.label ?? ''"
        :style="arrowEndStyle(selectedDrawnArrow.route.mid)"
        @change="onLabelChange"
        @keydown.enter="root?.focus()"
        @keydown.esc.stop="root?.focus()"
      >
    </template>

    <div v-if="marquee" class="ff-marquee" :style="screenRect(marquee)" />
    <div class="ff-canvas-frame" :style="screenRect(store.paper)">
      <span v-for="corner in CORNERS" :key="corner" class="ff-corner" :class="`ff-corner-${corner}`" :data-corner="corner" title="Drag to resize the paper" />
    </div>

    <p v-if="store.doc && store.doc.items.length === 0 && !insertMenu" class="ff-hint">
      Double-click to add text or a shape.<br>Drop or paste text and pictures here.
    </p>

    <FreeformInsertMenu v-if="insertMenu" :at="insertMenu.view" :within="insertMenu.within" @pick="onInsert" />
    <FreeformContextMenu v-if="contextMenu" :at="contextMenu.view" :within="contextMenu.within" @done="closeContextMenu" />
  </div>
</template>

<style scoped>
.ff-board {
  --ff-accent: #5ddb8f;
  position: absolute;
  /* Over the marks and buttons on the tile's cover (3). */
  z-index: 4;
  outline: none;
  pointer-events: auto;
  /* Not the chart's own font and shadow. */
  color: var(--ff-ink);
  font-family: Inter, 'Segoe UI', system-ui, sans-serif;
  text-shadow: none;
  touch-action: none;
}

.ff-paper-dark {
  --ff-sheet: #1f1f22;
  --ff-dot: rgba(255, 255, 255, 0.09);
  --ff-ink: #ececf0;
  --ff-fill: #2a2a2f;
  --ff-line: #c4c4cc;
  --ff-line-soft: #66666f;
  --ff-container: rgba(255, 255, 255, 0.035);
}

.ff-paper-light {
  --ff-sheet: #fbfaf6;
  --ff-dot: rgba(0, 0, 0, 0.13);
  --ff-ink: #1d1d20;
  --ff-fill: #ffffff;
  --ff-line: #2e2e33;
  --ff-line-soft: #a3a3a9;
  --ff-container: rgba(0, 0, 0, 0.03);
  --ff-accent: #1f9d57;
}

.ff-world {
  position: absolute;
  left: 0;
  top: 0;
  width: 0;
  height: 0;
  transform-origin: 0 0;
}

.ff-sheet {
  position: absolute;
  /* Under the cover. The tile is raised as a whole, so still over the rest. */
  z-index: -1;
  border-radius: 10px;
  background-color: var(--ff-sheet);
  background-image: radial-gradient(var(--ff-dot) 1px, transparent 1.2px);
  box-shadow: 0 0 0 1px rgba(93, 219, 143, 0.6), 0 10px 40px rgba(0, 0, 0, 0.7);
}

.ff-lines {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
}

.ff-lines path {
  fill: none;
  stroke: var(--ff-line);
  stroke-width: 1.5;
  stroke-linejoin: round;
}

.ff-lines .ff-head {
  fill: var(--ff-line);
}

.ff-carried {
  opacity: 0.25;
}

.ff-arrow path {
  stroke: var(--ff-arrow, var(--ff-line));
}

.ff-arrow .ff-head {
  fill: var(--ff-arrow, var(--ff-line));
}

.ff-arrow .ff-arrow-grab {
  stroke: transparent;
  pointer-events: stroke;
  cursor: pointer;
}

.ff-arrow.selected .ff-arrow-grab {
  stroke: var(--ff-accent);
  opacity: 0.25;
}

.ff-draft path {
  stroke: var(--ff-accent);
}

.ff-draft circle {
  fill: var(--ff-accent);
}

.ff-arrow-label {
  position: absolute;
  transform: translate(-50%, -50%);
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--ff-sheet);
  color: var(--ff-ink);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

.ff-label-input {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 110px;
  padding: 2px 6px;
  border: 1px solid var(--ff-accent);
  border-radius: 4px;
  background: var(--ff-sheet);
  color: var(--ff-ink);
  font-size: 12px;
  text-align: center;
}

.ff-selection {
  position: absolute;
  box-sizing: border-box;
  outline: 1.5px solid var(--ff-accent);
  pointer-events: none;
}

.ff-handle,
.ff-connector,
.ff-rotate,
.ff-corner,
.ff-arrow-end {
  position: absolute;
  box-sizing: border-box;
  pointer-events: auto;
}

.ff-handle {
  width: 9px;
  height: 9px;
  margin: -4.5px;
  border: 1.5px solid var(--ff-accent);
  border-radius: 2px;
  background: var(--ff-sheet);
}

.ff-handle-nw, .ff-handle-w, .ff-handle-sw { left: 0; }
.ff-handle-ne, .ff-handle-e, .ff-handle-se { left: 100%; }
.ff-handle-n, .ff-handle-s { left: 50%; }
.ff-handle-nw, .ff-handle-n, .ff-handle-ne { top: 0; }
.ff-handle-sw, .ff-handle-s, .ff-handle-se { top: 100%; }
.ff-handle-w, .ff-handle-e { top: 50%; }
.ff-handle-nw, .ff-handle-se { cursor: nwse-resize; }
.ff-handle-ne, .ff-handle-sw { cursor: nesw-resize; }
.ff-handle-n, .ff-handle-s { cursor: ns-resize; }
.ff-handle-w, .ff-handle-e { cursor: ew-resize; }

.ff-connector {
  width: 14px;
  height: 14px;
  margin: -7px;
  border-radius: 50%;
  background: var(--ff-accent);
  background-clip: content-box;
  padding: 3px;
  opacity: 0.75;
  cursor: crosshair;
}

.ff-connector:hover {
  padding: 1px;
  opacity: 1;
}

.ff-connector-top { left: 50%; top: -18px; }
.ff-connector-bottom { left: 50%; top: calc(100% + 18px); }
.ff-connector-left { left: -18px; top: 50%; }
.ff-connector-right { left: calc(100% + 18px); top: 50%; }

.ff-rotate {
  left: calc(100% + 16px);
  top: -16px;
  width: 12px;
  height: 12px;
  margin: -6px;
  border: 1.5px solid var(--ff-accent);
  border-radius: 50%;
  background: var(--ff-sheet);
  cursor: grab;
}

.ff-arrow-end {
  width: 11px;
  height: 11px;
  margin: -5.5px;
  border: 1.5px solid var(--ff-accent);
  border-radius: 50%;
  background: var(--ff-sheet);
  cursor: crosshair;
}

.ff-marquee {
  position: absolute;
  border: 1px solid var(--ff-accent);
  background: rgba(93, 219, 143, 0.12);
  pointer-events: none;
}

.ff-canvas-frame {
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
}

.ff-corner {
  width: 16px;
  height: 16px;
  border: 0 solid rgba(255, 255, 255, 0.45);
}

.ff-corner:hover {
  border-color: var(--ff-accent);
}

.ff-corner-nw { left: -4px; top: -4px; border-width: 3px 0 0 3px; cursor: nwse-resize; }
.ff-corner-ne { right: -4px; top: -4px; border-width: 3px 3px 0 0; cursor: nesw-resize; }
.ff-corner-sw { left: -4px; bottom: -4px; border-width: 0 0 3px 3px; cursor: nesw-resize; }
.ff-corner-se { right: -4px; bottom: -4px; border-width: 0 3px 3px 0; cursor: nwse-resize; }

.ff-hint {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 7%;
  margin: 0;
  text-align: center;
  line-height: 1.6;
  font-size: 13px;
  color: var(--ff-ink);
  opacity: 0.45;
  pointer-events: none;
}
</style>

<!-- About the tile the board is in, whose elements are not this component's. -->
<style>
/* Out of reach under the board, and they would only show through. */
.ff-board ~ .cover-frame button {
  display: none !important;
}

/* The chart's text colour is chosen for the chart's background. */
.ff-sheet.ff-paper-dark ~ .item-title {
  color: #ececf0;
  text-shadow: none;
}

.ff-sheet.ff-paper-light ~ .item-title {
  color: #1d1d20;
  text-shadow: none;
}
</style>
