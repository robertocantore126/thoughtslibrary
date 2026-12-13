<script setup lang="ts">
import type { ArrowHead, ConnectorStyle, FreeformItem, TextAlign } from '../../../freeform/types'
import {
  BIconBorderWidth,
  BIconFonts,
  BIconImage,
  BIconPaintBucket,
  BIconPlusSquare,
  BIconTextCenter,
  BIconTextLeft,
  BIconTextRight,
  BIconTrash,
  BIconTypeBold,
  BIconTypeItalic,
  BIconTypeStrikethrough,
  BIconTypeUnderline,
} from 'bootstrap-icons-vue'
import { computed, ref } from 'vue'
import { scaleText } from '../../../freeform/ops'
import { type Mark, runsToPlain, toggleMark } from '../../../freeform/richtext'
import { useFreeformStore } from '../../../freeform/store'
import { DEFAULT_ARROW_WIDTH, DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from '../../../freeform/types'
import FreeformColor from './FreeformColor.vue'

const emit = defineEmits<{ add: [], pictures: [files: File[]] }>()

const store = useFreeformStore()
const fileInput = ref<HTMLInputElement | null>(null)

const first = computed<FreeformItem | undefined>(() => store.selectedItems[0])
const textItems = computed(() => store.selectedItems.filter(item => item.kind !== 'picture'))
const boxed = computed(() => store.selectedItems.some(item => item.kind === 'shape' || item.kind === 'container'))
const arrow = computed(() => store.selectedArrow)

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  emit('pictures', Array.from(input.files ?? []))
  // Choosing the same file twice in a row must still fire.
  input.value = ''
}

// --- text -------------------------------------------------------------------

const MARKS: { mark: Mark, command: string, label: string, icon: any }[] = [
  { mark: 'bold', command: 'bold', label: 'Bold', icon: BIconTypeBold },
  { mark: 'italic', command: 'italic', label: 'Italic', icon: BIconTypeItalic },
  { mark: 'underline', command: 'underline', label: 'Underline', icon: BIconTypeUnderline },
  { mark: 'strike', command: 'strikeThrough', label: 'Strikethrough', icon: BIconTypeStrikethrough },
]

/** While typing, a mark goes to the selected words; otherwise to whole items. */
function applyMark({ mark, command }: typeof MARKS[number]) {
  if (store.editingId) {
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand(command)
    return
  }
  store.patchSelected(item => ({ runs: toggleMark(item.runs, 0, runsToPlain(item.runs).length, mark) }))
}

function applyTextColor(color: string | undefined) {
  if (store.editingId && color && !window.getSelection()?.isCollapsed) {
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand('foreColor', false, color)
    return
  }
  store.patchSelected(item => ({ color, runs: item.runs.map(({ color: _color, ...run }) => run) }))
}

const fontSize = computed(() => first.value ? Math.round((first.value.fontSize ?? DEFAULT_FONT_SIZE) * 10) / 10 : '')

function onFontSize(event: Event) {
  const size = Number((event.target as HTMLInputElement).value)
  if (size >= MIN_FONT_SIZE && size <= MAX_FONT_SIZE) {
    store.patchSelected(item => scaleText(item, size / (item.fontSize ?? DEFAULT_FONT_SIZE)))
  }
}

const ALIGNS: { align: TextAlign, label: string, icon: any }[] = [
  { align: 'left', label: 'Align text left', icon: BIconTextLeft },
  { align: 'center', label: 'Centre text', icon: BIconTextCenter },
  { align: 'right', label: 'Align text right', icon: BIconTextRight },
]

const currentAlign = computed(() => first.value?.align ?? (first.value?.kind === 'shape' ? 'center' : 'left'))

// --- arrows -----------------------------------------------------------------

const CONNECTORS: { value: ConnectorStyle, label: string }[] = [
  { value: 'straight', label: 'Straight' },
  { value: 'curved', label: 'Curved' },
  { value: 'elbow', label: 'Elbow' },
]
const HEADS: { value: ArrowHead, label: string }[] = [
  { value: 'none', label: 'No head' },
  { value: 'triangle', label: 'Triangle' },
  { value: 'open', label: 'Open' },
  { value: 'circle', label: 'Circle' },
  { value: 'diamond', label: 'Diamond' },
]
const WIDTHS = [1, DEFAULT_ARROW_WIDTH, 2.5, 4, 6]

const valueOf = (event: Event) => (event.target as HTMLSelectElement).value
</script>

<template>
  <div class="ff-toolbar" role="toolbar" aria-label="Freeform note tools">
    <button type="button" class="ff-add" title="Add a shape, text or container (or double-click the paper)" @mousedown.prevent @click="emit('add')">
      <BIconPlusSquare /> Add
    </button>
    <button type="button" title="Add pictures from files" aria-label="Add pictures" @mousedown.prevent @click="fileInput?.click()">
      <BIconImage />
    </button>
    <input ref="fileInput" class="ff-file" type="file" accept="image/*" multiple tabindex="-1" aria-hidden="true" @change="onFiles">
    <span class="ff-divider" aria-hidden="true" />

    <template v-if="arrow">
      <select aria-label="Line shape" :value="arrow.connector ?? 'straight'" @change="store.patchArrow({ connector: valueOf($event) as ConnectorStyle })">
        <option v-for="{ value, label } in CONNECTORS" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
      <select aria-label="Arrow start" title="Start" :value="arrow.startHead ?? 'none'" @change="store.patchArrow({ startHead: valueOf($event) as ArrowHead })">
        <option v-for="{ value, label } in HEADS" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
      <select aria-label="Arrow end" title="End" :value="arrow.endHead ?? 'triangle'" @change="store.patchArrow({ endHead: valueOf($event) as ArrowHead })">
        <option v-for="{ value, label } in HEADS" :key="value" :value="value">
          {{ label }}
        </option>
      </select>
      <select aria-label="Line thickness" :value="arrow.width ?? DEFAULT_ARROW_WIDTH" @change="store.patchArrow({ width: Number(valueOf($event)) })">
        <option v-for="width in WIDTHS" :key="width" :value="width">
          {{ width }} px
        </option>
      </select>
      <button type="button" :class="{ active: arrow.dashed }" title="Dashed line" @mousedown.prevent @click="store.patchArrow({ dashed: !arrow.dashed || undefined })">
        - - -
      </button>
      <FreeformColor label="Line colour" :value="arrow.color" @pick="color => store.patchArrow({ color })">
        <BIconBorderWidth />
      </FreeformColor>
    </template>

    <template v-else>
      <button type="button" title="Smaller text" aria-label="Smaller text" :disabled="!textItems.length" @mousedown.prevent @click="store.resizeText(1 / 1.2)">
        A−
      </button>
      <input
        class="ff-size"
        type="number"
        aria-label="Text size"
        title="Text size"
        :min="MIN_FONT_SIZE"
        :max="MAX_FONT_SIZE"
        :value="fontSize"
        :disabled="!textItems.length"
        @change="onFontSize"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      >
      <button type="button" title="Larger text" aria-label="Larger text" :disabled="!textItems.length" @mousedown.prevent @click="store.resizeText(1.2)">
        A+
      </button>
      <span class="ff-divider" aria-hidden="true" />
      <button
        v-for="entry in MARKS"
        :key="entry.mark"
        type="button"
        :title="entry.label"
        :aria-label="entry.label"
        :disabled="!textItems.length"
        @mousedown.prevent
        @click="applyMark(entry)"
      >
        <component :is="entry.icon" />
      </button>
      <span class="ff-divider" aria-hidden="true" />
      <button
        v-for="{ align, label, icon } in ALIGNS"
        :key="align"
        type="button"
        :class="{ active: textItems.length && currentAlign === align }"
        :title="label"
        :aria-label="label"
        :disabled="!textItems.length"
        @mousedown.prevent
        @click="store.patchSelected(() => ({ align }))"
      >
        <component :is="icon" />
      </button>
      <span class="ff-divider" aria-hidden="true" />
      <FreeformColor label="Text colour" :value="first?.color" :disabled="!textItems.length" @pick="applyTextColor">
        <BIconFonts />
      </FreeformColor>
      <FreeformColor label="Fill colour" :value="first?.fill" :disabled="!boxed" @pick="fill => store.patchSelected(() => ({ fill }))">
        <BIconPaintBucket />
      </FreeformColor>
      <FreeformColor label="Outline colour" :value="first?.stroke" :disabled="!boxed" @pick="stroke => store.patchSelected(() => ({ stroke }))">
        <BIconBorderWidth />
      </FreeformColor>
    </template>

    <button type="button" class="ff-delete" title="Delete" aria-label="Delete" :disabled="!arrow && !first" @mousedown.prevent @click="store.remove">
      <BIconTrash />
    </button>
  </div>
</template>

<style scoped>
.ff-toolbar {
  position: relative;
  z-index: 4;
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
}

.ff-toolbar :deep(button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 6px;
  border: none;
  border-radius: 5px;
  background: none;
  color: #dcdce2;
  font-size: 13px;
  cursor: pointer;
}

.ff-toolbar :deep(button:hover:not(:disabled)) {
  background: #3a3a41;
}

.ff-toolbar :deep(button:disabled) {
  opacity: 0.32;
  cursor: default;
}

.ff-toolbar .active {
  background: rgba(93, 219, 143, 0.22);
  color: #8ff0b5;
}

.ff-toolbar .ff-add {
  gap: 6px;
  color: #5ddb8f;
  font-weight: 600;
}

.ff-toolbar .ff-delete {
  margin-left: 4px;
}

.ff-divider {
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: #43434a;
}

.ff-file {
  display: none;
}

.ff-size,
.ff-toolbar select {
  height: 26px;
  box-sizing: border-box;
  border: 1px solid #43434a;
  border-radius: 5px;
  background: #18181b;
  color: #dcdce2;
  font-size: 12px;
}

.ff-size {
  width: 50px;
  text-align: center;
  appearance: textfield;
}

.ff-size::-webkit-inner-spin-button {
  display: none;
}
</style>
