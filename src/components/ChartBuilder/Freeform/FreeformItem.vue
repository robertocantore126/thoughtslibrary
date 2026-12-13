<script setup lang="ts">
import type { FreeformItem, Rect } from '../../../freeform/types'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { pastedRuns } from '../../../freeform/clipboard'
import { inkOn } from '../../../freeform/colors'
import { paintRuns, readRuns, trimRuns } from '../../../freeform/editorDom'
import { labelArea } from '../../../freeform/layout'
import { isBlank } from '../../../freeform/ops'
import { plainToRuns, runStyle } from '../../../freeform/richtext'
import { shapePath } from '../../../freeform/shapes'
import { imageUrl } from '../../../freeform/storage'
import { useFreeformStore } from '../../../freeform/store'
import { DEFAULT_FONT_SIZE, PASTE_TEXT_WIDTH } from '../../../freeform/types'

const props = defineProps<{
  item: FreeformItem
  box: Rect
  editing: boolean
  /** An arrow or a dragged Tab child would land here. */
  target?: boolean
  /** Live drag distance of a Tab child, which has no position of its own. */
  offset?: { x: number, y: number } | null
}>()

const store = useFreeformStore()

const rootStyle = computed(() => {
  const { box, item, offset } = props
  return {
    left: `${box.x + (offset?.x ?? 0)}px`,
    top: `${box.y + (offset?.y ?? 0)}px`,
    width: `${box.w}px`,
    height: `${box.h}px`,
    transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
  }
})

const outline = computed(() => props.item.kind === 'shape' ? shapePath(props.item.shape!, props.box.w, props.box.h) : null)
const area = computed(() => labelArea(props.item, props.box))
const areaStyle = computed(() => ({
  left: `${area.value.x}px`,
  top: `${area.value.y}px`,
  width: `${area.value.w}px`,
  height: `${area.value.h}px`,
}))

const backdrop = computed(() => store.fillBehind(props.item))

const autoWidth = computed(() => props.item.kind === 'text' && props.item.w === undefined)
const contentStyle = computed(() => {
  const { item } = props
  const stretch = item.scaleX ?? 1
  return {
    fontSize: `${item.fontSize ?? DEFAULT_FONT_SIZE}px`,
    fontWeight: item.fontWeight,
    // On a fill the user chose, the paper's own ink may not be readable.
    color: item.color ?? (backdrop.value && inkOn(backdrop.value)),
    textAlign: item.align ?? (item.kind === 'shape' ? 'center' as const : 'left' as const),
    width: autoWidth.value ? 'max-content' : `${area.value.w / stretch}px`,
    // As wide as its longest line, but only up to a comfortable reading width:
    // a pasted paragraph is one line until something makes it wrap.
    maxWidth: autoWidth.value ? `${Math.round(PASTE_TEXT_WIDTH * Math.max(1, (item.fontSize ?? DEFAULT_FONT_SIZE) / DEFAULT_FONT_SIZE))}px` : undefined,
    whiteSpace: 'pre-wrap' as const,
    transform: stretch === 1 ? undefined : `scaleX(${stretch})`,
  }
})

const blank = computed(() => isBlank(props.item.runs))

// --- picture ----------------------------------------------------------------

const source = ref('')
watch(() => props.item.image?.id, async (id) => {
  const url = id ? await imageUrl(id) : ''
  if (id === props.item.image?.id) {
    source.value = url
  }
}, { immediate: true })

const imageStyle = computed(() => {
  const { image } = props.item
  return image ? { width: `${image.w}px`, aspectRatio: String(image.ratio) } : {}
})

// --- measuring --------------------------------------------------------------

// What the text needs is asked of the browser rather than computed: it is the
// one drawing it, at whatever font and zoom this machine has.
const content = ref<HTMLElement | null>(null)
let observer: ResizeObserver | null = null

onMounted(() => {
  if (!content.value) {
    return
  }
  observer = new ResizeObserver(([entry]) => {
    const size = entry.borderBoxSize[0]
    store.setNatural(props.item.id, { w: Math.ceil(size.inlineSize), h: Math.ceil(size.blockSize) })
  })
  observer.observe(content.value)
})

onBeforeUnmount(() => observer?.disconnect())

// --- editing ----------------------------------------------------------------

const editor = ref<HTMLElement | null>(null)

watch(() => props.editing, async (editing) => {
  if (!editing) {
    return
  }
  await nextTick()
  const el = editor.value
  if (!el) {
    return
  }
  paintRuns(el, store.editingSeed ? plainToRuns(store.editingSeed) : props.item.runs)
  el.focus({ preventScroll: true })
  const selection = window.getSelection()
  selection?.selectAllChildren(el)
  selection?.collapseToEnd()
}, { immediate: true })

function finish(save: boolean) {
  if (props.editing && editor.value) {
    store.finishEdit(save ? trimRuns(readRuns(editor.value)) : null)
  }
}

function onKeydown(event: KeyboardEvent) {
  // The chart's zoom keys work while typing too, or the browser's would.
  if ((event.ctrlKey || event.metaKey) && ['+', '=', '-', '0'].includes(event.key)) {
    return
  }
  // The board's own shortcuts (Delete, Tab, arrows) must not see typing.
  event.stopPropagation()
  if (event.isComposing) {
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    finish(false)
  }
  else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    finish(true)
  }
  else if (event.key === 'Tab') {
    event.preventDefault()
    document.execCommand('insertText', false, '\t')
  }
}

function onPaste(event: ClipboardEvent) {
  event.preventDefault()
  event.stopPropagation()
  const html = event.clipboardData?.getData('text/html') ?? ''
  const plain = event.clipboardData?.getData('text/plain') ?? ''
  const runs = html
    ? pastedRuns(html, store.backgroundOf(props.item), props.item.fontSize)
    : plainToRuns(plain.replace(/\r\n?/g, '\n'))
  if (!runs.length) {
    return
  }
  // Built from runs, never from the pasted markup, so only text and
  // known styles can reach the page.
  const built = document.createElement('div')
  paintRuns(built, runs)
  document.execCommand('insertHTML', false, built.innerHTML)
}
</script>

<template>
  <div
    class="ff-item"
    :class="[`ff-kind-${item.kind}`, { 'ff-target': target, 'ff-editing': editing }]"
    :style="rootStyle"
    :data-item="item.id"
  >
    <svg v-if="outline" class="ff-outline" aria-hidden="true">
      <path
        :d="outline.outline"
        :style="{ fill: item.fill, stroke: item.stroke, strokeWidth: item.strokeWidth }"
      />
      <path
        v-if="outline.detail"
        :d="outline.detail"
        class="ff-detail"
        :style="{ stroke: item.stroke, strokeWidth: item.strokeWidth }"
      />
    </svg>
    <div
      v-else-if="item.kind === 'container'"
      class="ff-container-box"
      :style="{ background: item.fill, borderColor: item.stroke, borderWidth: item.strokeWidth && `${item.strokeWidth}px` }"
    />

    <template v-if="item.kind === 'picture'">
      <img v-if="source" class="ff-picture-image" :src="source" alt="" draggable="false">
      <span v-else class="ff-picture-missing">Picture</span>
    </template>

    <div v-else class="ff-area" :style="areaStyle">
      <div ref="content" class="ff-content" :style="contentStyle">
        <img
          v-if="item.image && source"
          class="ff-inner-image"
          :src="source"
          :style="imageStyle"
          alt=""
          draggable="false"
        >
        <!-- The editor and the drawn text are separate elements: a
             contenteditable and Vue cannot both own the same children. -->
        <div
          v-if="editing"
          ref="editor"
          class="ff-text ff-editor"
          contenteditable="true"
          spellcheck="false"
          @keydown="onKeydown"
          @paste="onPaste"
          @copy.stop
          @cut.stop
          @blur="finish(true)"
        />
        <div v-else-if="blank" class="ff-text ff-placeholder">
          {{ item.kind === 'text' ? 'Text' : item.kind === 'container' ? 'Container' : '' }}
        </div>
        <div v-else class="ff-text">
          <span v-for="(run, index) in item.runs" :key="index" :style="runStyle(run)">{{ run.text }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ff-item {
  position: absolute;
  color: var(--ff-ink);
  cursor: default;
  user-select: none;
}

.ff-outline {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.ff-outline path {
  fill: var(--ff-fill);
  stroke: var(--ff-line);
  stroke-width: 1.5;
  stroke-linejoin: round;
}

.ff-outline .ff-detail {
  fill: none;
}

.ff-container-box {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  border: 1.5px solid var(--ff-line-soft);
  border-radius: 8px;
  background: var(--ff-container);
}

.ff-area {
  position: absolute;
  display: flex;
  align-items: center;
}

.ff-text {
  min-height: 1.35em;
}

.ff-content {
  flex: none;
  box-sizing: border-box;
  line-height: 1.35;
  overflow-wrap: anywhere;
  tab-size: 4;
  transform-origin: 0 0;
}

.ff-kind-container .ff-content {
  font-weight: 600;
}

.ff-placeholder {
  opacity: 0.35;
}

.ff-editor {
  outline: none;
  cursor: text;
  user-select: text;
  min-width: 2px;
}

.ff-kind-text.ff-editing {
  box-shadow: 0 0 0 1px var(--ff-accent);
}

.ff-picture-image {
  display: block;
  width: 100%;
  height: 100%;
}

.ff-picture-missing {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: 1px dashed var(--ff-line-soft);
  opacity: 0.6;
  font-size: 12px;
}

.ff-inner-image {
  display: block;
  max-width: 100%;
  margin: 4px auto;
}

.ff-target {
  outline: 2px solid var(--ff-accent);
  outline-offset: 2px;
}
</style>
