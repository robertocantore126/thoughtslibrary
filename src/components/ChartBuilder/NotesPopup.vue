<script setup lang="ts">
import {
  BIconLink45deg,
  BIconListOl,
  BIconListUl,
  BIconQuote,
  BIconSubtract,
  BIconTextIndentLeft,
  BIconTextIndentRight,
  BIconTypeBold,
  BIconTypeItalic,
  BIconTypeStrikethrough,
  BIconTypeUnderline,
} from 'bootstrap-icons-vue'
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { onChartScrollbar, panFromLayer, reserveChartRoom, revealOnChart } from '../../composables/useChartPan'
import { useChartZoom } from '../../composables/useChartZoom'
import { TILE_SIZE } from '../../freeform/types'
import { useStore } from '../../store'
import DiaryBook from './DiaryBook.vue'
import NoteEditor from './NoteEditor.vue'

/**
 * The text note or diary of a tile, drawn by that tile beside its cover, so it
 * is moved and zoomed with the chart.
 */

const store = useStore()
const { zoom } = useChartZoom()

const GAP = 12

const popupEl = ref<HTMLElement | null>(null)
/** The text the toolbar works on: the one written in last. */
const editorEl = shallowRef<HTMLElement | null>(null)

const diary = computed(() => store.activeTile?.item.itemType === 'diary' ? store.activeTile.item : null)

// The chart's CSS zoom is undone and applied again as a transform: text then
// wraps the same at every zoom, which CSS zoom does not promise.
const placeStyle = computed(() => ({
  zoom: 1 / zoom.value,
  left: `${(TILE_SIZE + GAP) * zoom.value}px`,
  transform: `scale(${zoom.value})`,
}))

// --- formatting -------------------------------------------------------------

/** Where the toolbar floats, in the note's own pixels: above the selected text. */
const toolbarTop = ref<number | null>(null)
/** The system's colour picker is open, which takes the selection away. */
let picking = false

function onSelectionchange() {
  const selection = window.getSelection()
  const popup = popupEl.value
  const inside = !!selection?.rangeCount && !!editorEl.value?.contains(selection.anchorNode)
  if (!popup || (picking && !inside)) {
    return
  }
  picking = false
  if (!inside || selection.isCollapsed) {
    toolbarTop.value = null
    return
  }
  const rect = popup.getBoundingClientRect()
  toolbarTop.value = (selection.getRangeAt(0).getBoundingClientRect().top - rect.top) / (rect.width / popup.offsetWidth)
}

const toolbarStyle = computed(() => ({ top: `${toolbarTop.value}px`, transform: `scale(${1 / zoom.value}) translateY(calc(-100% - 6px))` }))

function exec(command: string, value?: string) {
  editorEl.value?.focus()
  document.execCommand(command, false, value)
}

function toggleHeading() {
  const selection = window.getSelection()
  let block: HTMLElement | null = selection?.anchorNode?.nodeType === Node.ELEMENT_NODE
    ? selection.anchorNode as HTMLElement
    : (selection?.anchorNode?.parentElement || null)

  while (block && !['P', 'H1', 'H2', 'H3', 'H4', 'DIV', 'BLOCKQUOTE', 'LI'].includes(block.tagName)) {
    block = block.parentElement
  }

  const isHeading = !!block && /^H[1-6]$/.test(block.tagName)
  exec('formatBlock', isHeading ? 'P' : 'H2')
}

function addLink() {
  // eslint-disable-next-line no-alert
  const url = window.prompt('Link URL', 'https://')
  if (url) {
    exec('createLink', url)
  }
}

// Opening the native color picker wipes the document selection, so capture the
// editor's range before the picker shows and restore it when a color is picked.
const savedColorRange = ref<Range | null>(null)

function captureSelectionForColor() {
  picking = true
  const selection = window.getSelection()
  const editor = editorEl.value
  if (!selection || !editor || selection.rangeCount === 0) {
    savedColorRange.value = null
    return
  }

  const range = selection.getRangeAt(0)
  if (editor.contains(range.commonAncestorContainer)) {
    savedColorRange.value = range.cloneRange()
  }
  else {
    savedColorRange.value = null
  }
}

function applyColor(event: Event, command: 'foreColor' | 'hiliteColor') {
  const value = (event.target as HTMLInputElement).value
  const editor = editorEl.value
  if (!editor) {
    return
  }

  if (savedColorRange.value) {
    editor.focus()
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(savedColorRange.value)
    savedColorRange.value = null
  }

  exec(command, value)
}

// --- opening and closing ----------------------------------------------------

function onWindowKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    store.closeNotesPopup()
  }
}

// Mousedown fires before the click that selects a tile, so clicking another
// tile closes this note and then opens that one's. Only the left button: the
// others drag the chart, and so do its scrollbars and zoom buttons.
function onWindowMousedown(event: MouseEvent) {
  const target = event.target as Element
  if (event.button === 0 && !popupEl.value?.contains(target) && !target.closest('.zoom-control') && !onChartScrollbar(event)) {
    store.closeNotesPopup()
  }
}

function onWheel(event: WheelEvent) {
  const text = (event.target as Element).closest('.notes-editor')
  if (!text || text.scrollHeight <= text.clientHeight) {
    panFromLayer(event)
  }
}

let observer: ResizeObserver | null = null

onMounted(() => {
  const el = popupEl.value!
  reserveChartRoom(el)
  revealOnChart(el)
  observer = new ResizeObserver(() => reserveChartRoom(el))
  observer.observe(el)
  el.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('keydown', onWindowKeydown)
  window.addEventListener('mousedown', onWindowMousedown)
  document.addEventListener('selectionchange', onSelectionchange)
})

onUnmounted(() => {
  observer?.disconnect()
  window.removeEventListener('keydown', onWindowKeydown)
  window.removeEventListener('mousedown', onWindowMousedown)
  document.removeEventListener('selectionchange', onSelectionchange)
})
</script>

<template>
  <!-- It is inside its tile, which has uses of its own for clicks and drops. -->
  <div
    ref="popupEl"
    class="notes-popup"
    :class="{ 'diary-popup': diary }"
    :style="placeStyle"
    data-html2canvas-ignore
    @click.stop
    @dragover.stop
    @drop.stop
  >
    <div v-if="toolbarTop !== null" class="notes-toolbar" :style="toolbarStyle" role="toolbar" aria-label="Note formatting">
      <button type="button" title="Bold" aria-label="Bold" @mousedown.prevent @click="exec('bold')">
        <BIconTypeBold />
      </button>
      <button type="button" title="Italic" aria-label="Italic" @mousedown.prevent @click="exec('italic')">
        <BIconTypeItalic />
      </button>
      <button type="button" title="Underline" aria-label="Underline" @mousedown.prevent @click="exec('underline')">
        <BIconTypeUnderline />
      </button>
      <button type="button" title="Strikethrough" aria-label="Strikethrough" @mousedown.prevent @click="exec('strikeThrough')">
        <BIconTypeStrikethrough />
      </button>
      <span class="toolbar-divider" aria-hidden="true" />
      <button type="button" title="Heading" aria-label="Heading" @mousedown.prevent @click="toggleHeading">
        H2
      </button>
      <button type="button" title="Bulleted list" aria-label="Bulleted list" @mousedown.prevent @click="exec('insertUnorderedList')">
        <BIconListUl />
      </button>
      <button type="button" title="Numbered list" aria-label="Numbered list" @mousedown.prevent @click="exec('insertOrderedList')">
        <BIconListOl />
      </button>
      <button type="button" title="Quote" aria-label="Quote" @mousedown.prevent @click="exec('formatBlock', 'BLOCKQUOTE')">
        <BIconQuote />
      </button>
      <span class="toolbar-divider" aria-hidden="true" />
      <button type="button" title="Indent" aria-label="Indent" @mousedown.prevent @click="exec('indent')">
        <BIconTextIndentRight />
      </button>
      <button type="button" title="Outdent" aria-label="Outdent" @mousedown.prevent @click="exec('outdent')">
        <BIconTextIndentLeft />
      </button>
      <span class="toolbar-divider" aria-hidden="true" />
      <button type="button" title="Link" aria-label="Link" @mousedown.prevent @click="addLink">
        <BIconLink45deg />
      </button>
      <button type="button" title="Horizontal rule" aria-label="Horizontal rule" @mousedown.prevent @click="exec('insertHorizontalRule')">
        <BIconSubtract />
      </button>
      <span class="toolbar-divider" aria-hidden="true" />
      <label class="color-control" title="Text color" @mousedown="captureSelectionForColor">
        <input
          type="color"
          value="#ffffff"
          aria-label="Text color"
          @change="(event) => applyColor(event, 'foreColor')"
        >
      </label>
      <label class="color-control" title="Highlight (background) color" @mousedown="captureSelectionForColor">
        <input
          type="color"
          value="#ffff00"
          aria-label="Highlight color"
          @change="(event) => applyColor(event, 'hiliteColor')"
        >
      </label>
    </div>
    <DiaryBook
      v-if="diary"
      :key="diary.id"
      :pages="diary.diary ?? []"
      @write="store.writeActiveDiaryPage"
      @focus-editor="el => editorEl = el"
    />
    <NoteEditor
      v-else
      :key="store.activeTile?.item.id"
      :text="store.activeTileNote"
      placeholder="Write notes... (Tab indents, Shift+Tab outdents)"
      @update="store.setActiveTileNote"
      @focus-editor="el => editorEl = el"
    />
  </div>
</template>

<style scoped>
.notes-popup {
  position: absolute;
  top: 0;
  width: 500px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  transform-origin: 0 0;
  background: #1c1c1e;
  border: 1px solid rgba(255, 127, 80, 0.6);
  border-radius: 10px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.65);
  /* Not the chart's own lettering. */
  color: #ececf0;
  font-family: "Nunito", sans-serif;
  text-shadow: none;
}

.notes-popup.diary-popup {
  width: 440px;
  border-color: rgba(240, 189, 98, 0.6);
}

.notes-toolbar {
  position: absolute;
  z-index: 1;
  left: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 8px;
  background: #222226;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.6);
  transform-origin: 0 0;
}

.notes-toolbar button {
  appearance: none;
  border: none;
  background: transparent;
  color: #cccccc;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0;
}

.notes-toolbar button:hover {
  cursor: pointer;
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.toolbar-divider {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.15);
  margin: 0 4px;
}

.color-control {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  cursor: pointer;
}

.color-control:hover {
  background: rgba(255, 255, 255, 0.12);
}

.color-control input[type='color'] {
  appearance: none;
  -webkit-appearance: none;
  border: none;
  padding: 0;
  width: 20px;
  height: 20px;
  border-radius: 4px;
  background: transparent;
  cursor: pointer;
}

.color-control input[type='color']::-webkit-color-swatch-wrapper {
  padding: 0;
}

.color-control input[type='color']::-webkit-color-swatch {
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 4px;
}
</style>
