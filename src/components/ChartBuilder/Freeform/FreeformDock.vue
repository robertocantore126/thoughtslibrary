<script setup lang="ts">
import {
  BIconArrowClockwise,
  BIconArrowCounterclockwise,
  BIconCircleHalf,
  BIconSticky,
  BIconX,
} from 'bootstrap-icons-vue'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { cssZoomOf } from '../../../composables/useChartZoom'
import { setPendingSave } from '../../../freeform/storage'
import { useFreeformStore } from '../../../freeform/store'
import { useStore } from '../../../store'
import FreeformToolbar from './FreeformToolbar.vue'

/**
 * The tools of the open freeform note, and its opening, saving and closing.
 * The board itself is drawn by its tile (Item, LayerTile) as part of the map;
 * this bar stays put, at the same size, wherever the map is dragged or zoomed.
 */

const store = useStore()
const freeform = useFreeformStore()

const docId = computed(() => store.freeformVisible ? store.activeFreeformId : null)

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

// Sync: the tile that draws the board may re-render before this component's
// turn comes, and the editor must still be there to be read.
watch(docId, (id) => {
  commitTyping()
  void (id ? freeform.open(id) : freeform.close())
}, { flush: 'sync', immediate: true })

function onScrollbar(event: MouseEvent): boolean {
  const el = event.target as HTMLElement
  if (!el.matches?.('.chart-viewport')) {
    return false
  }
  const rect = el.getBoundingClientRect()
  const scale = cssZoomOf(el)
  return event.clientX > rect.left + el.clientWidth * scale || event.clientY > rect.top + el.clientHeight * scale
}

function onMousedownOutside(event: MouseEvent) {
  // Mousedown, like the text note, so that the click that follows can open
  // another tile's note without the two fighting. Only the left button: the
  // others drag the map, and so do its scrollbars and zoom buttons.
  if (event.button === 0 && docId.value
    && !(event.target as Element).closest('.ff-dock, .ff-board, .zoom-control')
    && !onScrollbar(event)) {
    close()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && docId.value && !event.defaultPrevented) {
    // The layer view listens here too, and would leave on the same press.
    event.stopImmediatePropagation()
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
  window.addEventListener('mousedown', onMousedownOutside)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('beforeunload', saveNow)
  document.addEventListener('visibilitychange', onHidden)
})

onUnmounted(() => {
  setPendingSave(null)
  window.removeEventListener('mousedown', onMousedownOutside)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('beforeunload', saveNow)
  document.removeEventListener('visibilitychange', onHidden)
})
</script>

<template>
  <div v-if="docId" class="ff-dock" data-html2canvas-ignore>
    <div class="ff-bar">
      <template v-if="freeform.status === 'ready'">
        <FreeformToolbar @add="freeform.board?.openInsertMenu()" @pictures="files => freeform.board?.addFiles(files)" />
        <span class="ff-split" aria-hidden="true" />
        <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo" :disabled="!freeform.undoStack.length" @mousedown.prevent @click="freeform.undo">
          <BIconArrowCounterclockwise />
        </button>
        <button type="button" title="Redo (Ctrl+Y)" aria-label="Redo" :disabled="!freeform.redoStack.length" @mousedown.prevent @click="freeform.redo">
          <BIconArrowClockwise />
        </button>
        <button type="button" title="Light or dark paper" aria-label="Light or dark paper" @mousedown.prevent @click="freeform.togglePaper">
          <BIconCircleHalf />
        </button>
      </template>
      <template v-else-if="freeform.status === 'missing'">
        <span>This note is not stored in this browser.</span>
        <button type="button" class="ff-start-over" @click="freeform.startOver(docId)">
          Start an empty one
        </button>
      </template>
      <span v-else-if="freeform.status === 'error'">
        The note could not be opened: {{ freeform.error }}. Nothing was changed.
      </span>
      <span v-else>Opening…</span>
      <button v-if="store.activeTileNote.trim()" type="button" class="ff-to-text" title="Open the text note" aria-label="Open the text note" @click="openTextNote">
        <BIconSticky />
      </button>
      <button type="button" title="Close (Esc)" aria-label="Close" @click="close">
        <BIconX />
      </button>
    </div>
    <p v-if="freeform.saveError" class="ff-problem" role="alert">
      {{ freeform.saveError }}
    </p>
  </div>
</template>

<style scoped>
.ff-dock {
  position: absolute;
  z-index: 50;
  /* Below the top bar (48px). */
  top: 56px;
  left: 8px;
  right: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  /* Only the bar itself is in the way of the chart. */
  pointer-events: none;
}

.ff-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  box-sizing: border-box;
  padding: 4px 6px;
  border: 1px solid rgba(93, 219, 143, 0.6);
  border-radius: 10px;
  background: #222226;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6);
  color: #dcdce2;
  font-size: 13px;
  pointer-events: auto;
}

.ff-bar > span {
  padding: 0 8px;
}

.ff-bar > .ff-split {
  flex: none;
  width: 1px;
  height: 18px;
  margin: 0 4px;
  padding: 0;
  background: #43434a;
}

.ff-bar > button {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 4px;
  border: none;
  border-radius: 5px;
  background: none;
  color: #dcdce2;
  font-size: 15px;
  cursor: pointer;
}

.ff-bar > button:hover:not(:disabled) {
  background: #3a3a41;
}

.ff-bar > button:disabled {
  opacity: 0.32;
  cursor: default;
}

.ff-bar > .ff-to-text {
  color: coral;
}

.ff-bar > .ff-start-over {
  padding: 0 10px;
  color: #5ddb8f;
  font-size: 13px;
}

.ff-problem {
  margin: 0;
  padding: 6px 12px;
  border-radius: 8px;
  background: #7a1f1f;
  color: #ffffff;
  font-size: 12px;
  pointer-events: auto;
}
</style>
