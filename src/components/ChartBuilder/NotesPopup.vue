<script setup lang="ts">
import {
  BIconBoundingBoxCircles,
  BIconJournalText,
  BIconLink45deg,
  BIconListOl,
  BIconListUl,
  BIconQuote,
  BIconSticky,
  BIconSubtract,
  BIconTextIndentLeft,
  BIconTextIndentRight,
  BIconTypeBold,
  BIconTypeItalic,
  BIconTypeStrikethrough,
  BIconTypeUnderline,
  BIconX,
} from 'bootstrap-icons-vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { cssZoomOf, useChartZoom } from '../../composables/useChartZoom'
import { useStore } from '../../store'
import DiaryBook from './DiaryBook.vue'
import NoteEditor from './NoteEditor.vue'

const store = useStore()

const popupEl = ref<HTMLElement | null>(null)
/** The text the toolbar works on: the one written in last. */
const editorEl = shallowRef<HTMLElement | null>(null)
const pos = reactive({ left: 0, top: 0 })

const visible = computed(() => store.notesPopupVisible)
const note = computed(() => store.activeTileNote)
const diary = computed(() => store.activeTile?.item.itemType === 'diary' ? store.activeTile.item : null)
const tileTitle = computed(() => {
  const active = store.activeTile
  if (!active) {
    return ''
  }

  return active.item.title || `Tile (${active.x}, ${active.y})`
})

function positionPopup() {
  if (!popupEl.value || !visible.value) {
    return
  }

  const active = store.activeTile
  if (!active) {
    return
  }

  const index = (active.y - 1) * store.chart.size.x + (active.x - 1)
  const tileEl = document.querySelector(`.item[data-index="${index}"]`) as HTMLElement | null
  const host = popupEl.value.offsetParent as HTMLElement | null
  if (!tileEl || !host) {
    return
  }

  // Screen pixels to the panel's own.
  const scale = cssZoomOf(host)
  const tile = tileEl.getBoundingClientRect()
  const area = host.getBoundingClientRect()
  const tileRect = { left: tile.left / scale, top: tile.top / scale, width: tile.width / scale }
  const hostRect = { left: area.left / scale, top: area.top / scale, width: area.width / scale, height: area.height / scale }
  const gap = 12
  const popupWidth = popupEl.value.offsetWidth
  const popupHeight = popupEl.value.offsetHeight

  let left = tileRect.left - hostRect.left + tileRect.width + gap
  if (left + popupWidth > hostRect.width - 8) {
    left = tileRect.left - hostRect.left - popupWidth - gap
  }
  left = Math.max(8, Math.min(left, hostRect.width - popupWidth - 8))

  const top = Math.max(8, Math.min(tileRect.top - hostRect.top, hostRect.height - popupHeight - 8))

  pos.left = left
  pos.top = top
}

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

watch([visible, note, () => store.activeTile?.item.id], () => nextTick(positionPopup))

watch(useChartZoom().zoom, () => nextTick(positionPopup))

function handleWindowKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && store.notesPopupVisible) {
    store.closeNotesPopup()
  }
}

// Click anywhere outside the popup to dismiss it. This runs on mousedown, which
// fires before the click that selects a tile - so clicking a different tile
// closes this popup first and then opens that tile's own note, rather than the
// two fighting over which one wins.
function handleWindowPointerDown(event: MouseEvent) {
  if (!store.notesPopupVisible) {
    return
  }

  const target = event.target as Node | null
  if (target && popupEl.value?.contains(target)) {
    return
  }

  store.closeNotesPopup()
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown)
  window.addEventListener('mousedown', handleWindowPointerDown)
  window.addEventListener('scroll', positionPopup, true)
  window.addEventListener('resize', positionPopup)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleWindowKeydown)
  window.removeEventListener('mousedown', handleWindowPointerDown)
  window.removeEventListener('scroll', positionPopup, true)
  window.removeEventListener('resize', positionPopup)
})
</script>

<template>
  <div
    v-if="visible"
    ref="popupEl"
    class="notes-popup"
    :class="{ 'diary-popup': diary }"
    :style="{ left: `${pos.left}px`, top: `${pos.top}px` }"
    data-html2canvas-ignore
  >
    <div class="notes-popup-header">
      <span class="notes-popup-icon" aria-hidden="true"><BIconJournalText v-if="diary" /><BIconSticky v-else /></span>
      <span class="notes-popup-title">{{ tileTitle }}</span>
      <button
        v-if="store.activeFreeformId"
        class="notes-popup-close notes-popup-freeform"
        type="button"
        title="Open the freeform note"
        aria-label="Open the freeform note"
        @click="store.openFreeformNote"
      >
        <BIconBoundingBoxCircles />
      </button>
      <button
        class="notes-popup-close"
        type="button"
        title="Close notes"
        aria-label="Close notes"
        @click="store.closeNotesPopup"
      >
        <BIconX />
      </button>
    </div>
    <div class="notes-toolbar" role="toolbar" aria-label="Note formatting">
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
      :text="note"
      placeholder="Write notes... (Tab indents, Shift+Tab outdents)"
      @update="store.setActiveTileNote"
      @focus-editor="el => editorEl = el"
    />
  </div>
</template>

<style scoped>
.notes-popup {
  position: absolute;
  width: 500px;
  max-width: calc(100% - 24px);
  max-height: calc(72vh / var(--ui-zoom));
  display: flex;
  flex-direction: column;
  z-index: 50;
  background: #1c1c1e;
  border: 1px solid rgba(255, 127, 80, 0.6);
  border-radius: 12px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.65);
  overflow: hidden;
  animation: notes-popup-in 0.16s ease-out;
}

@keyframes notes-popup-in {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.notes-popup-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(255, 127, 80, 0.12);
  border-bottom: 1px solid rgba(255, 127, 80, 0.3);
}

.notes-popup-icon {
  display: inline-flex;
  color: var(--accent);
}

.notes-popup-title {
  flex: 1;
  min-width: 0;
  font-size: 0.85rem;
  font-weight: 700;
  color: var(--accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notes-popup-close {
  appearance: none;
  border: none;
  background: transparent;
  color: #cccccc;
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  padding: 0;
}

.notes-popup-freeform {
  color: #5ddb8f;
}

.notes-popup-close:hover {
  cursor: pointer;
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.notes-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  padding: 6px 8px;
  background: #17171a;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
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

.notes-popup.diary-popup {
  width: 900px;
  border-color: rgba(240, 189, 98, 0.6);
}

@media screen and (max-width: 1000px) {
  .notes-popup {
    width: auto;
    left: 8px !important;
    right: 8px;
    top: 8px !important;
    max-width: none;
  }
}
</style>
