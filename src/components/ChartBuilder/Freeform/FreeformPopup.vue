<script setup lang="ts">
import {
  BIconArrowClockwise,
  BIconArrowCounterclockwise,
  BIconArrowsAngleContract,
  BIconArrowsAngleExpand,
  BIconBoundingBoxCircles,
  BIconCircleHalf,
  BIconDash,
  BIconPlus,
  BIconSticky,
  BIconX,
} from 'bootstrap-icons-vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { setPendingSave } from '../../../freeform/storage'
import { useFreeformStore } from '../../../freeform/store'
import { useStore } from '../../../store'
import FreeformBoard from './FreeformBoard.vue'
import FreeformToolbar from './FreeformToolbar.vue'

const SIZE_KEY = 'thoughtslibrary-freeform-popup'
const MIN_W = 460
const MIN_H = 320

const store = useStore()
const freeform = useFreeformStore()

const popup = ref<HTMLElement | null>(null)
const board = ref<InstanceType<typeof FreeformBoard> | null>(null)
const place = reactive({ left: 8, top: 8 })
const size = reactive({ w: 800, h: 620 })
const expanded = ref(false)

const visible = computed(() => store.freeformVisible)
const docId = computed(() => visible.value ? store.activeFreeformId : null)
const title = computed(() => {
  const active = store.activeTile
  return active ? active.item.title || `Tile (${active.x}, ${active.y})` : ''
})

// The size is remembered for every board: it is about this screen, not the note.
try {
  const saved = JSON.parse(localStorage.getItem(SIZE_KEY) ?? '{}')
  size.w = Number(saved.w) || size.w
  size.h = Number(saved.h) || size.h
  expanded.value = !!saved.expanded
}
catch {
  // Unreadable: the defaults above stand.
}

function rememberSize() {
  try {
    localStorage.setItem(SIZE_KEY, JSON.stringify({ ...size, expanded: expanded.value }))
  }
  catch {
    // Full storage only costs the remembered size.
  }
}

/** The panel's parent, and how many screen pixels one of its own is. */
function host() {
  const el = popup.value?.offsetParent as HTMLElement | null
  return el && { w: el.offsetWidth, h: el.offsetHeight, rect: el.getBoundingClientRect(), scale: el.getBoundingClientRect().width / el.offsetWidth || 1 }
}

const shown = reactive({ w: size.w, h: size.h })

/** Beside its tile when there is room, and always inside the chart area. */
function position() {
  const area = host()
  const active = store.activeTile
  if (!area || !active) {
    return
  }
  shown.w = Math.min(size.w, area.w - 16)
  shown.h = Math.min(size.h, area.h - 16)
  const index = (active.y - 1) * store.chart.size.x + (active.x - 1)
  const tile = document.querySelector(`.item[data-index="${index}"]`)?.getBoundingClientRect()
  let left = (area.w - shown.w) / 2
  let top = (area.h - shown.h) / 2
  if (tile) {
    const right = (tile.right - area.rect.left) / area.scale + 12
    const before = (tile.left - area.rect.left) / area.scale - 12 - shown.w
    left = right + shown.w <= area.w - 8 ? right : before >= 8 ? before : area.w - shown.w - 8
    top = (tile.top - area.rect.top) / area.scale
  }
  place.left = Math.max(8, Math.min(left, area.w - shown.w - 8))
  place.top = Math.max(8, Math.min(top, area.h - shown.h - 8))
}

const panelStyle = computed(() => expanded.value
  ? { left: '8px', top: '8px', right: '8px', bottom: '8px' }
  : { left: `${place.left}px`, top: `${place.top}px`, width: `${shown.w}px`, height: `${shown.h}px` })

function drag(event: PointerEvent, move: (dx: number, dy: number) => void, done = () => {}) {
  if (event.button !== 0 || (event.target as HTMLElement).closest('button')) {
    return
  }
  event.preventDefault()
  const scale = host()?.scale ?? 1
  const onMove = (next: PointerEvent) => move((next.clientX - event.clientX) / scale, (next.clientY - event.clientY) / scale)
  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    done()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function startMove(event: PointerEvent) {
  const area = host()
  if (expanded.value || !area) {
    return
  }
  const from = { ...place }
  drag(event, (dx, dy) => {
    place.left = Math.max(8, Math.min(from.left + dx, area.w - shown.w - 8))
    place.top = Math.max(8, Math.min(from.top + dy, area.h - shown.h - 8))
  })
}

function startResize(event: PointerEvent) {
  const area = host()
  if (!area) {
    return
  }
  const from = { ...shown }
  drag(event, (dx, dy) => {
    shown.w = size.w = Math.max(MIN_W, Math.min(from.w + dx, area.w - place.left - 8))
    shown.h = size.h = Math.max(MIN_H, Math.min(from.h + dy, area.h - place.top - 8))
  }, rememberSize)
}

async function toggleExpanded() {
  expanded.value = !expanded.value
  rememberSize()
  await nextTick()
  position()
  // The board learns its new size from its observer, a frame later.
  requestAnimationFrame(() => requestAnimationFrame(freeform.fit))
}

/** Put an open text edit into the board before anything takes the board away. */
function commitTyping() {
  if (freeform.editingId) {
    (document.activeElement as HTMLElement | null)?.blur()
  }
}

function close() {
  commitTyping()
  store.closeFreeformNote()
}

function openTextNote() {
  commitTyping()
  store.openNotesPopup()
}

// Before the DOM update: the editor being removed must still be there to read.
watch(docId, (id) => {
  commitTyping()
  if (id) {
    void freeform.open(id)
    void nextTick(position)
  }
  else {
    void freeform.close()
  }
}, { flush: 'pre', immediate: true })

function onPointerDownOutside(event: MouseEvent) {
  // Same rule as the text note: mousedown, so that the click that follows can
  // open another tile's note without the two fighting.
  if (visible.value && !popup.value?.contains(event.target as Node)) {
    close()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && visible.value && !event.defaultPrevented) {
    close()
  }
}

function saveNow(): Promise<void> {
  commitTyping()
  return freeform.flush()
}

function onHidden() {
  if (document.visibilityState === 'hidden') {
    void saveNow()
  }
}

onMounted(() => {
  setPendingSave(saveNow)
  window.addEventListener('mousedown', onPointerDownOutside)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', position)
  window.addEventListener('beforeunload', saveNow)
  document.addEventListener('visibilitychange', onHidden)
})

onUnmounted(() => {
  setPendingSave(null)
  window.removeEventListener('mousedown', onPointerDownOutside)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', position)
  window.removeEventListener('beforeunload', saveNow)
  document.removeEventListener('visibilitychange', onHidden)
})
</script>

<template>
  <div v-if="visible" ref="popup" class="ff-popup" :style="panelStyle" role="dialog" aria-label="Freeform note" data-html2canvas-ignore>
    <div class="ff-header" @pointerdown="startMove" @dblclick="toggleExpanded">
      <span class="ff-header-icon" aria-hidden="true"><BIconBoundingBoxCircles /></span>
      <span class="ff-title">{{ title }}</span>
      <template v-if="freeform.status === 'ready'">
        <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" :disabled="!freeform.undoStack.length" @mousedown.prevent @click="freeform.undo">
          <BIconArrowCounterclockwise />
        </button>
        <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" :disabled="!freeform.redoStack.length" @mousedown.prevent @click="freeform.redo">
          <BIconArrowClockwise />
        </button>
        <button type="button" title="Zoom out (Ctrl+wheel)" aria-label="Zoom out" @mousedown.prevent @click="freeform.zoomBy(1 / 1.25)">
          <BIconDash />
        </button>
        <button type="button" class="ff-zoom" title="Fit the paper in view (Ctrl+0)" @mousedown.prevent @click="freeform.fit">
          {{ Math.round(freeform.camera.zoom * 100) }}%
        </button>
        <button type="button" title="Zoom in (Ctrl+wheel)" aria-label="Zoom in" @mousedown.prevent @click="freeform.zoomBy(1.25)">
          <BIconPlus />
        </button>
        <button type="button" title="Light or dark paper" aria-label="Light or dark paper" @mousedown.prevent @click="freeform.togglePaper">
          <BIconCircleHalf />
        </button>
      </template>
      <button v-if="store.activeTileNote.trim()" type="button" class="ff-to-text" title="Open the text note" aria-label="Open the text note" @click="openTextNote">
        <BIconSticky />
      </button>
      <button type="button" :title="expanded ? 'Smaller window' : 'Fill the chart area'" :aria-label="expanded ? 'Smaller window' : 'Fill the chart area'" @mousedown.prevent @click="toggleExpanded">
        <BIconArrowsAngleContract v-if="expanded" />
        <BIconArrowsAngleExpand v-else />
      </button>
      <button type="button" title="Close (Esc)" aria-label="Close" @click="close">
        <BIconX />
      </button>
    </div>

    <p v-if="freeform.saveError" class="ff-problem" role="alert">
      {{ freeform.saveError }}
    </p>

    <template v-if="freeform.status === 'ready'">
      <FreeformToolbar @add="board?.openInsertMenu()" @pictures="files => board?.addFiles(files)" />
      <FreeformBoard :key="freeform.doc?.id" ref="board" @close="close" />
    </template>
    <div v-else class="ff-message">
      <template v-if="freeform.status === 'missing'">
        <p>This note is not stored in this browser.</p>
        <button type="button" @click="docId && freeform.startOver(docId)">
          Start an empty one
        </button>
      </template>
      <p v-else-if="freeform.status === 'error'">
        The note could not be opened: {{ freeform.error }}. Nothing was changed.
      </p>
    </div>
    <span v-if="!expanded" class="ff-resize" title="Drag to resize" @pointerdown="startResize" />
  </div>
</template>

<style scoped>
.ff-popup {
  position: absolute;
  z-index: 50;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #18181b;
  border: 1px solid rgba(93, 219, 143, 0.6);
  border-radius: 12px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.65);
}

.ff-header {
  flex: none;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 7px 8px 7px 12px;
  background: linear-gradient(180deg, rgba(93, 219, 143, 0.2), rgba(93, 219, 143, 0.06));
  border-bottom: 1px solid rgba(93, 219, 143, 0.28);
  user-select: none;
  touch-action: none;
}

.ff-header-icon {
  display: inline-flex;
  color: #5ddb8f;
}

.ff-title {
  flex: 1;
  min-width: 0;
  margin-left: 6px;
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #f2f2f5;
}

.ff-header button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 27px;
  height: 27px;
  padding: 0 4px;
  border: none;
  border-radius: 6px;
  background: none;
  color: #dcdce2;
  font-size: 15px;
  cursor: pointer;
}

.ff-header button:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.12);
}

.ff-header button:disabled {
  opacity: 0.32;
  cursor: default;
}

.ff-header .ff-zoom {
  min-width: 46px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.ff-header .ff-to-text {
  color: coral;
}

.ff-problem {
  flex: none;
  margin: 0;
  padding: 6px 12px;
  background: #7a1f1f;
  color: #ffffff;
  font-size: 12px;
}

.ff-message {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #c9c9d0;
  font-size: 14px;
}

.ff-message p {
  margin: 0;
}

.ff-message button {
  padding: 7px 14px;
  border: 1px solid #5ddb8f;
  border-radius: 6px;
  background: none;
  color: #5ddb8f;
  cursor: pointer;
}

.ff-resize {
  position: absolute;
  z-index: 4;
  right: 0;
  bottom: 0;
  width: 16px;
  height: 16px;
  background: linear-gradient(135deg, transparent 55%, rgba(93, 219, 143, 0.7) 55%);
  cursor: nwse-resize;
  touch-action: none;
}
</style>
