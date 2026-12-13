import { defineStore } from 'pinia'
import { computed, ref, shallowRef, triggerRef } from 'vue'
import { addRecentColor, PAPER_FILL } from './colors'
import { contentBounds, grownCanvas, layoutBoxes, tileRect, unionRects } from './layout'
import {
  addArrow,
  addItems,
  addTreeChild,
  addTreeSibling,
  alignItems,
  type Alignment,
  copyItems,
  createDoc,
  detachFromTree,
  type FreeformClip,
  isBlank,
  makeContainer,
  makePicture,
  makeShape,
  makeText,
  moveItems,
  newId,
  pasteClip,
  removeArrows,
  removeItems,
  reorderItems,
  scaleText,
  updateArrows,
  updateItems,
} from './ops'
import { type FreeformShape, shapeSize } from './shapes'
import { readDoc, storeImage, writeDoc } from './storage'
import {
  type ArrowEnd,
  type FreeformArrow,
  type FreeformDoc,
  type FreeformItem,
  PASTE_TEXT_WIDTH,
  PICTURE_DEFAULT_W,
  type Pt,
  type Rect,
  type Size,
  type TextRun,
} from './types'

const SAVE_DELAY_MS = 300
const UNDO_LIMIT = 200

/** What the toolbar asks of the board on screen. */
export interface BoardHandle {
  openInsertMenu: () => void
  addFiles: (files: File[]) => void
}

export type InsertKind = FreeformShape | 'text' | 'container'

/** The board that is open around its tile, and everything done to it. */
export const useFreeformStore = defineStore('freeform', () => {
  const doc = shallowRef<FreeformDoc | null>(null)
  const status = ref<'closed' | 'loading' | 'ready' | 'missing' | 'error'>('closed')
  const error = ref('')
  /** Set while the last save failed; the toolbar shows it until one succeeds. */
  const saveError = ref('')

  const selectedIds = shallowRef<ReadonlySet<string>>(new Set())
  const selectedArrowId = ref<string | null>(null)
  const editingId = ref<string | null>(null)
  /** The character that started the edit by being typed over an item. */
  const editingSeed = ref('')
  const undoStack = shallowRef<FreeformDoc[]>([])
  const redoStack = shallowRef<FreeformDoc[]>([])

  /** Set by the board while it is drawn; it lives inside its tile. */
  const board = shallowRef<BoardHandle | null>(null)

  // --- geometry -------------------------------------------------------------

  // Text sizes as the browser drew them. Kept beside the document, not in it:
  // they are a fact about this machine's fonts and must not become an edit.
  const natural = shallowRef(new Map<string, Size>())

  function setNatural(id: string, size: Size) {
    const known = natural.value.get(id)
    if (known && Math.abs(known.w - size.w) < 0.5 && Math.abs(known.h - size.h) < 0.5) {
      return
    }
    natural.value.set(id, size)
    triggerRef(natural)
  }

  // A box that did not change keeps its object, so dragging one item does not
  // re-render every other one on the board.
  const boxes = computed<Map<string, Rect>>((previous) => {
    const next = doc.value ? layoutBoxes(doc.value.items, natural.value) : new Map<string, Rect>()
    for (const [id, box] of next) {
      const before = previous?.get(id)
      if (before && before.x === box.x && before.y === box.y && before.w === box.w && before.h === box.h) {
        next.set(id, before)
      }
    }
    return next
  })
  /** Everything the paper has to hold, its own tile included. */
  const content = computed(() => {
    if (!doc.value) {
      return null
    }
    const tile = tileRect(doc.value.tile)
    return unionRects([tile, contentBounds(doc.value, boxes.value) ?? tile])
  })
  /** The paper as drawn: the stored one, already grown around a live edit. */
  const paper = computed<Rect>(() => doc.value ? grownCanvas(doc.value.canvas, content.value) : { x: 0, y: 0, w: 1, h: 1 })
  const itemsById = computed(() => new Map(doc.value?.items.map(item => [item.id, item]) ?? []))
  const selectedItems = computed(() => doc.value?.items.filter(item => selectedIds.value.has(item.id)) ?? [])
  const selectedArrow = computed(() => doc.value?.arrows.find(arrow => arrow.id === selectedArrowId.value) ?? null)

  /** The fill the user gave the item, or the container it is in, if any. */
  function fillBehind(item: FreeformItem | undefined): string | undefined {
    const seen = new Set<string>()
    while (item && !seen.has(item.id)) {
      if (item.fill && item.kind !== 'text') {
        return item.fill
      }
      // A shape covers what is behind it with the paper's own fill.
      if (item.kind === 'shape') {
        return undefined
      }
      seen.add(item.id)
      item = item.containerId ? itemsById.value.get(item.containerId) : undefined
    }
    return undefined
  }

  const backgroundOf = (item: FreeformItem | undefined) => fillBehind(item) ?? PAPER_FILL[doc.value?.paper ?? 'dark']

  // --- saving ---------------------------------------------------------------

  let saveTimer: ReturnType<typeof setTimeout> | undefined
  /** There are edits no save has taken yet, or the one that did failed. */
  let unsaved = false

  async function flush() {
    clearTimeout(saveTimer)
    const saving = doc.value
    if (!unsaved || !saving) {
      return
    }
    unsaved = false
    const failure = await writeDoc(saving)
    // The answer for a board that has since been closed is not about the one
    // on screen.
    const open = doc.value?.id === saving.id
    if (open || failure) {
      saveError.value = failure ?? ''
    }
    if (open && failure) {
      // Closing the note tries once more.
      unsaved = true
    }
  }

  function scheduleSave() {
    unsaved = true
    clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, SAVE_DELAY_MS)
  }

  // --- history --------------------------------------------------------------

  // The document as it was when a drag began. While this is set, edits only
  // replace the live document; the whole gesture is one undo step.
  let gestureStart: FreeformDoc | null = null

  /** Replace the document. Outside a gesture this is one undo step. */
  function commit(next: FreeformDoc) {
    const previous = doc.value
    if (!previous || next === previous) {
      return
    }
    doc.value = next
    if (!gestureStart) {
      keepPaper()
      remember(previous)
    }
  }

  /** Write down the paper as far as the items have pushed it. */
  function keepPaper() {
    if (doc.value && paper.value !== doc.value.canvas) {
      doc.value = { ...doc.value, canvas: paper.value }
    }
  }

  function remember(previous: FreeformDoc) {
    undoStack.value = [...undoStack.value.slice(1 - UNDO_LIMIT), previous]
    redoStack.value = []
    scheduleSave()
  }

  function beginGesture() {
    gestureStart ??= doc.value
  }

  /** The document the gesture started from: every move is computed from it. */
  function gestureBase(): FreeformDoc | null {
    return gestureStart ?? doc.value
  }

  function endGesture(keep = true) {
    const start = gestureStart
    gestureStart = null
    if (!start || doc.value === start) {
      return
    }
    if (!keep) {
      doc.value = start
      return
    }
    // The paper grows live but is only written down once the drag ends, so
    // crossing the edge and coming back leaves it as it was.
    keepPaper()
    remember(start)
  }

  function step(from: typeof undoStack, to: typeof undoStack) {
    const target = from.value[from.value.length - 1]
    if (!target || !doc.value || gestureStart) {
      return
    }
    from.value = from.value.slice(0, -1)
    to.value = [...to.value, doc.value]
    doc.value = target
    editingId.value = null
    const alive = new Set(target.items.map(item => item.id))
    selectedIds.value = new Set([...selectedIds.value].filter(id => alive.has(id)))
    if (!target.arrows.some(arrow => arrow.id === selectedArrowId.value)) {
      selectedArrowId.value = null
    }
    scheduleSave()
  }

  function undo() {
    commitTyping()
    step(undoStack, redoStack)
  }

  function redo() {
    commitTyping()
    step(redoStack, undoStack)
  }

  // --- open and close -------------------------------------------------------

  // Reading a board takes a moment, and another tile can be clicked meanwhile:
  // only the newest request may put a board on screen.
  let ticket = 0

  function clearSession() {
    doc.value = null
    natural.value = new Map()
    selectedIds.value = new Set()
    selectedArrowId.value = null
    editingId.value = null
    undoStack.value = []
    redoStack.value = []
    gestureStart = null
    unsaved = false
  }

  async function open(id: string) {
    const mine = ++ticket
    await flush()
    if (mine !== ticket) {
      return
    }
    clearSession()
    saveError.value = ''
    status.value = 'loading'
    const result = await readDoc(id)
    if (mine !== ticket) {
      return
    }
    if (result.kind === 'ok') {
      doc.value = result.doc
      status.value = 'ready'
    }
    else {
      status.value = result.kind
      error.value = result.kind === 'error' ? result.error : ''
    }
  }

  /** Put an empty board where a chart's one is missing, under the same id. */
  async function startOver(id: string) {
    const failure = await writeDoc(createDoc(id))
    if (failure) {
      status.value = 'error'
      error.value = failure
      return
    }
    await open(id)
  }

  async function close() {
    ticket++
    endGesture()
    // Clears the session only after the write has taken its copy of the doc.
    const saved = flush()
    clearSession()
    status.value = 'closed'
    await saved
  }

  // --- selection ------------------------------------------------------------

  function select(ids: Iterable<string>, additive = false) {
    const next = new Set(additive ? selectedIds.value : [])
    for (const id of ids) {
      // Shift+click on something selected takes it back out.
      if (additive && next.has(id)) {
        next.delete(id)
      }
      else {
        next.add(id)
      }
    }
    selectedIds.value = next
    selectedArrowId.value = null
  }

  function selectArrow(id: string) {
    selectedIds.value = new Set()
    selectedArrowId.value = id
  }

  function clearSelection() {
    selectedIds.value = new Set()
    selectedArrowId.value = null
  }

  function selectAll() {
    select(doc.value?.items.map(item => item.id) ?? [])
  }

  // --- text -----------------------------------------------------------------

  function startEdit(id: string, seed = '') {
    const item = itemsById.value.get(id)
    if (!item || item.kind === 'picture') {
      return
    }
    select([id])
    editingSeed.value = seed
    editingId.value = id
  }

  /**
   * Put an open text edit into the board. What is being typed is only in the
   * editor until it loses focus, and the buttons around the board do not take
   * the focus, so whatever ends an edit from outside has to ask for this.
   */
  function commitTyping() {
    if (editingId.value) {
      (document.activeElement as HTMLElement | null)?.blur()
    }
  }

  /**
   * Finish an edit. Text left empty has no outline to click on and could never
   * be found again, so it goes; a shape or a Tab child without words stays.
   *
   * A new item is added and typed into as one gesture (see `insert`), so it is
   * one undo step, and one that was abandoned empty is none.
   */
  function finishEdit(runs: TextRun[] | null) {
    const id = editingId.value
    const item = id ? itemsById.value.get(id) : undefined
    editingId.value = null
    if (item && doc.value) {
      if (item.kind === 'text' && !item.treeParentId && isBlank(runs ?? item.runs)) {
        if (gestureStart) {
          endGesture(false)
        }
        else {
          commit(removeItems(doc.value, [item.id]))
        }
        clearSelection()
      }
      else if (runs && JSON.stringify(runs) !== JSON.stringify(item.runs)) {
        commit(updateItems(doc.value, new Set([item.id]), () => ({ runs })))
      }
    }
    endGesture()
  }

  // --- adding ---------------------------------------------------------------

  /** The innermost container under a point, for things dropped or inserted there. */
  function containerAt(p: Pt, ignore: ReadonlySet<string> = new Set()): string | undefined {
    const hits = (doc.value?.items ?? []).filter((item) => {
      const box = boxes.value.get(item.id)
      return item.kind === 'container' && !ignore.has(item.id) && box
        && p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h
    })
    const area = (item: FreeformItem) => {
      const box = boxes.value.get(item.id)!
      return box.w * box.h
    }
    return hits.sort((a, b) => area(a) - area(b))[0]?.id
  }

  const backgroundAt = (p: Pt) => backgroundOf(itemsById.value.get(containerAt(p) ?? ''))

  /** Add an item at a point; `from` also draws an arrow to it (a dropped arrow). */
  function insert(kind: InsertKind, at: Pt, from?: ArrowEnd) {
    commitTyping()
    if (!doc.value) {
      return
    }
    const item = kind === 'text' ? makeText(at) : kind === 'container' ? makeContainer(at) : makeShape(kind, at)
    item.containerId = containerAt(at)
    let next = addItems(doc.value, [item])
    if (from) {
      next = addArrow(next, from, { itemId: item.id }).doc
    }
    beginGesture()
    commit(next)
    startEdit(item.id)
  }

  function insertTextBlock(runs: TextRun[], at: Pt) {
    if (!doc.value || isBlank(runs)) {
      return
    }
    const item = makeText(at)
    item.runs = runs
    const longest = Math.max(...runs.map(run => run.text).join('').split('\n').map(line => line.length))
    // About eight pixels a character: past this the line would not fit the
    // reading width anyway.
    if (longest > PASTE_TEXT_WIDTH / 8) {
      item.w = PASTE_TEXT_WIDTH
    }
    item.containerId = containerAt(at)
    commit(addItems(doc.value, [item]))
    select([item.id])
  }

  /** Place picture files at a point: into the shape there, or on the paper. */
  async function insertPictures(files: Blob[], at: Pt, onto?: string) {
    const target = doc.value?.id
    for (const [index, file] of files.entries()) {
      let stored
      try {
        stored = await storeImage(file)
      }
      catch (failure) {
        saveError.value = failure instanceof Error ? failure.message : 'This picture could not be added'
        continue
      }
      // The board may have been closed while the file was being read.
      if (!doc.value || doc.value.id !== target) {
        return
      }
      const host = onto ? itemsById.value.get(onto) : undefined
      if (host && host.kind === 'shape' && index === 0) {
        const { w } = shapeSize(host.shape!)
        const width = Math.min(stored.width, PICTURE_DEFAULT_W)
        commit(updateItems(doc.value, new Set([host.id]), item => ({
          image: { id: stored.id, ratio: stored.ratio, w: width },
          // A starting-size shape opens up to the picture instead of shrinking
          // it to a stamp.
          w: (item.w ?? w) <= w ? width + 24 : item.w,
        })))
        select([host.id])
        continue
      }
      const image = { id: stored.id, ratio: stored.ratio, w: Math.min(stored.width, PICTURE_DEFAULT_W) }
      const point = { x: at.x + index * 24, y: at.y + index * 24 }
      const item = makePicture(image, point)
      item.containerId = containerAt(point)
      commit(addItems(doc.value, [item]))
      select([item.id])
    }
  }

  // --- structure ------------------------------------------------------------

  /** Tab: a child beside the item. The selection stays, so Tab again adds another. */
  function addChild() {
    const [item] = selectedItems.value
    if (doc.value && item && item.kind !== 'container') {
      commit(addTreeChild(doc.value, item.id).doc)
    }
  }

  /** Enter: a sibling in a tree, otherwise a copy of the shape below, ready to type in. */
  function addSibling() {
    const [item] = selectedItems.value
    if (!doc.value || !item) {
      return
    }
    if (item.treeParentId) {
      const { doc: next, id } = addTreeSibling(doc.value, item.id)
      beginGesture()
      commit(next)
      startEdit(id)
      return
    }
    const box = boxes.value.get(item.id)
    if (!box || item.kind === 'picture') {
      return
    }
    const copy: FreeformItem = { ...item, id: newId(), runs: [], image: undefined, y: box.y + box.h + 30 }
    beginGesture()
    commit(addItems(doc.value, [copy]))
    startEdit(copy.id)
  }

  function remove() {
    if (!doc.value) {
      return
    }
    if (selectedArrowId.value) {
      commit(removeArrows(doc.value, new Set([selectedArrowId.value])))
    }
    else if (selectedIds.value.size) {
      commit(removeItems(doc.value, selectedIds.value))
    }
    clearSelection()
  }

  function patchSelected(edit: (item: FreeformItem) => Partial<FreeformItem>) {
    if (doc.value && selectedIds.value.size) {
      commit(updateItems(doc.value, selectedIds.value, edit))
    }
  }

  /**
   * Colour whatever is selected, the way r-node's topic menu does: the box
   * where there is one, otherwise the words or the line. Undefined goes back
   * to the paper's own colours.
   */
  function colorSelected(color: string | undefined) {
    if (selectedArrowId.value) {
      patchArrow({ color })
    }
    else {
      patchSelected((item) => {
        if (item.kind === 'text') {
          return { color, runs: item.runs.map(({ color: _color, ...run }) => run) }
        }
        return item.kind === 'picture' ? {} : { fill: color }
      })
    }
    if (color) {
      addRecentColor(color)
    }
  }

  function patchArrow(patch: Partial<FreeformArrow>) {
    if (doc.value && selectedArrowId.value) {
      commit(updateArrows(doc.value, new Set([selectedArrowId.value]), patch))
    }
  }

  function connect(from: ArrowEnd, to: ArrowEnd) {
    if (doc.value) {
      const result = addArrow(doc.value, from, to)
      commit(result.doc)
      if (result.id) {
        selectArrow(result.id)
      }
    }
  }

  const resizeText = (factor: number) => patchSelected(item => scaleText(item, factor))

  function reorder(to: 'front' | 'back') {
    if (doc.value) {
      commit(reorderItems(doc.value, selectedIds.value, to))
    }
  }

  function align(how: Alignment) {
    if (doc.value) {
      commit(alignItems(doc.value, selectedIds.value, boxes.value, how))
    }
  }

  function detach() {
    if (doc.value) {
      commit(detachFromTree(doc.value, selectedIds.value, boxes.value))
    }
  }

  function nudge(dx: number, dy: number) {
    if (doc.value && selectedIds.value.size) {
      commit(moveItems(doc.value, selectedIds.value, dx, dy))
    }
  }

  // --- copy and paste -------------------------------------------------------

  function copy(): FreeformClip | null {
    return doc.value && selectedIds.value.size ? copyItems(doc.value, selectedIds.value, boxes.value) : null
  }

  /** Paste with its middle at `at`, or a step away from the original. */
  function paste(clip: FreeformClip, at?: Pt) {
    if (!doc.value || !clip.items.length) {
      return
    }
    let dx = 20
    let dy = 20
    if (at) {
      const clipBoxes = layoutBoxes(clip.items, new Map([...natural.value].filter(([id]) => clip.items.some(item => item.id === id))))
      const bounds = contentBounds({ items: clip.items }, clipBoxes)!
      dx = at.x - bounds.x - bounds.w / 2
      dy = at.y - bounds.y - bounds.h / 2
    }
    const pasted = pasteClip(doc.value, clip, dx, dy)
    commit(pasted.doc)
    select(pasted.ids)
  }

  function duplicate() {
    const clip = copy()
    if (clip) {
      paste(clip)
    }
  }

  // --- paper ----------------------------------------------------------------

  function togglePaper() {
    if (doc.value) {
      commit({ ...doc.value, paper: doc.value.paper === 'dark' ? 'light' : 'dark' })
    }
  }

  function setCanvas(canvas: Rect) {
    const base = gestureBase()
    if (base) {
      commit({ ...base, canvas })
    }
  }

  return {
    doc,
    status,
    error,
    saveError,
    selectedIds,
    selectedArrowId,
    editingId,
    editingSeed,
    undoStack,
    redoStack,
    board,
    boxes,
    content,
    paper,
    itemsById,
    selectedItems,
    selectedArrow,
    setNatural,
    flush,
    commit,
    beginGesture,
    gestureBase,
    endGesture,
    undo,
    redo,
    open,
    startOver,
    close,
    select,
    selectArrow,
    clearSelection,
    selectAll,
    startEdit,
    commitTyping,
    finishEdit,
    containerAt,
    insert,
    insertTextBlock,
    insertPictures,
    addChild,
    addSibling,
    remove,
    patchSelected,
    patchArrow,
    connect,
    colorSelected,
    fillBehind,
    backgroundOf,
    backgroundAt,
    resizeText,
    reorder,
    align,
    detach,
    nudge,
    copy,
    paste,
    duplicate,
    togglePaper,
    setCanvas,
  }
})
