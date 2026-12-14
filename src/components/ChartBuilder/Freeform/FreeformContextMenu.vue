<script setup lang="ts">
import type { Alignment } from '../../../freeform/ops'
import type { Pt, Rect } from '../../../freeform/types'
import { computed, onMounted, ref, watch } from 'vue'
import { recentColors, SOFT_COLORS, TOPIC_COLORS } from '../../../freeform/colors'
import { scaleText } from '../../../freeform/ops'
import { useFreeformStore } from '../../../freeform/store'
import { DEFAULT_FONT_SIZE, TEXT_PRESETS } from '../../../freeform/types'
import FreeformColorWheel from './FreeformColorWheel.vue'

const props = defineProps<{ at: Pt, within: Rect }>()
const emit = defineEmits<{ done: [] }>()

const store = useFreeformStore()
const menu = ref<HTMLElement | null>(null)
const size = ref({ w: 190, h: 0 })

const wheel = ref<InstanceType<typeof FreeformColorWheel> | null>(null)
const wheelSize = ref({ w: 204, h: 0 })
const WHEEL_GAP = 8

function measure() {
  size.value = { w: menu.value!.offsetWidth, h: menu.value!.offsetHeight }
  const panel = wheel.value?.$el as HTMLElement | undefined
  if (panel) {
    wheelSize.value = { w: panel.offsetWidth, h: panel.offsetHeight }
  }
}
onMounted(measure)

const place = computed(() => ({
  x: Math.max(props.within.x, Math.min(props.at.x, props.within.x + props.within.w - size.value.w)),
  y: Math.max(props.within.y, Math.min(props.at.y, props.within.y + props.within.h - size.value.h)),
}))
const style = computed(() => ({ left: `${place.value.x}px`, top: `${place.value.y}px` }))

/** Beside the menu: on its right, or on its left where the right has no room. */
const wheelStyle = computed(() => {
  const { within } = props
  const { w, h } = wheelSize.value
  const right = place.value.x + size.value.w + WHEEL_GAP
  const left = place.value.x - w - WHEEL_GAP
  const last = within.x + within.w - w
  const x = right <= last ? right : left >= within.x ? left : Math.max(within.x, last)
  return { left: `${x}px`, top: `${Math.max(within.y, Math.min(place.value.y, within.y + within.h - h))}px` }
})

const items = computed(() => store.selectedItems)
const count = computed(() => items.value.length)
const hasText = computed(() => items.value.some(item => item.kind !== 'picture'))
const inTree = computed(() => items.value.some(item => item.treeParentId))

const ALIGNMENTS: { how: Alignment, label: string, text: string }[] = [
  { how: 'left', label: 'Align left', text: 'Left' },
  { how: 'centre', label: 'Align centres', text: 'Centre' },
  { how: 'right', label: 'Align right', text: 'Right' },
  { how: 'top', label: 'Align top', text: 'Top' },
  { how: 'middle', label: 'Align middles', text: 'Middle' },
  { how: 'bottom', label: 'Align bottom', text: 'Bottom' },
]

// --- colour -----------------------------------------------------------------

const boxed = computed(() => items.value.some(item => item.kind === 'shape' || item.kind === 'container'))
const recent = ref(recentColors())
const colorRows = computed(() => {
  if (!hasText.value && !store.selectedArrow) {
    return []
  }
  return [
    { label: 'Color', colors: TOPIC_COLORS },
    { label: 'Soft', colors: boxed.value ? SOFT_COLORS[store.doc?.paper ?? 'dark'] : [] },
    { label: 'Recent', colors: recent.value },
  ].filter(row => row.colors.length)
})
const currentColor = computed(() => {
  const color = store.selectedArrow
    ? store.selectedArrow.color
    : boxed.value ? items.value.find(item => item.fill)?.fill : items.value[0]?.color
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : TOPIC_COLORS[0]
})

// The first colour from the wheel adds the Recent row while the menu is open.
watch(() => colorRows.value.length, measure, { flush: 'post' })

function pickFromWheel(color: string) {
  store.colorSelected(color)
  recent.value = recentColors()
}

function act(action: () => void) {
  action()
  emit('done')
}

function applyPreset(preset: typeof TEXT_PRESETS[number]) {
  store.patchSelected(item => ({
    ...scaleText(item, preset.fontSize / (item.fontSize ?? DEFAULT_FONT_SIZE)),
    fontWeight: preset.fontWeight,
  }))
}
</script>

<template>
  <div ref="menu" class="ff-menu ff-context" :style="style" role="menu">
    <template v-if="count">
      <template v-if="count === 1">
        <button v-if="hasText" type="button" @mousedown.prevent @click="act(() => store.startEdit(items[0].id))">
          Edit text <kbd>Space</kbd>
        </button>
        <button v-if="items[0].kind !== 'container'" type="button" @mousedown.prevent @click="act(store.addChild)">
          Add child <kbd>Tab</kbd>
        </button>
      </template>
      <div v-if="hasText" class="ff-context-row">
        <button v-for="preset in TEXT_PRESETS" :key="preset.label" type="button" @mousedown.prevent @click="act(() => applyPreset(preset))">
          {{ preset.label }}
        </button>
      </div>
      <template v-if="count > 1">
        <div class="ff-context-row">
          <button v-for="{ how, label, text } in ALIGNMENTS.slice(0, 3)" :key="how" type="button" :title="label" @mousedown.prevent @click="act(() => store.align(how))">
            {{ text }}
          </button>
        </div>
        <div class="ff-context-row">
          <button v-for="{ how, label, text } in ALIGNMENTS.slice(3)" :key="how" type="button" :title="label" @mousedown.prevent @click="act(() => store.align(how))">
            {{ text }}
          </button>
        </div>
        <template v-if="count > 2">
          <button type="button" @mousedown.prevent @click="act(() => store.align('distribute-x'))">
            Space evenly across
          </button>
          <button type="button" @mousedown.prevent @click="act(() => store.align('distribute-y'))">
            Space evenly down
          </button>
        </template>
      </template>
      <hr>
      <button type="button" @mousedown.prevent @click="act(() => store.reorder('front'))">
        Bring to front <kbd>Ctrl ]</kbd>
      </button>
      <button type="button" @mousedown.prevent @click="act(() => store.reorder('back'))">
        Send to back <kbd>Ctrl [</kbd>
      </button>
      <button type="button" @mousedown.prevent @click="act(store.duplicate)">
        Duplicate <kbd>Ctrl D</kbd>
      </button>
      <button v-if="inTree" type="button" @mousedown.prevent @click="act(store.detach)">
        Detach from parent
      </button>
    </template>
    <template v-else-if="!store.selectedArrow">
      <button type="button" @mousedown.prevent @click="act(store.selectAll)">
        Select all <kbd>Ctrl A</kbd>
      </button>
      <button type="button" @mousedown.prevent @click="act(store.togglePaper)">
        {{ store.doc?.paper === 'light' ? 'Dark paper' : 'Light paper' }}
      </button>
    </template>
    <div v-if="colorRows.length" class="ff-context-colors">
      <div v-for="{ label, colors } in colorRows" :key="label" class="ff-context-swatches" role="group" :aria-label="label">
        <span>{{ label }}</span>
        <button
          v-for="color in colors"
          :key="color"
          type="button"
          class="ff-context-swatch"
          :style="{ background: color }"
          :title="color"
          :aria-label="color"
          @mousedown.prevent
          @click="act(() => store.colorSelected(color))"
        />
      </div>
      <div class="ff-context-swatches">
        <label>
          Custom
          <input type="color" :value="currentColor" @change="act(() => store.colorSelected(($event.target as HTMLInputElement).value))">
        </label>
        <button type="button" class="ff-context-reset" @mousedown.prevent @click="act(() => store.colorSelected(undefined))">
          Reset
        </button>
      </div>
    </div>
    <button v-if="count || store.selectedArrow" type="button" class="ff-danger" @mousedown.prevent @click="act(store.remove)">
      Delete <kbd>Del</kbd>
    </button>
  </div>
  <!-- Stays open after a pick, to try colours one after the other. -->
  <FreeformColorWheel
    v-if="colorRows.length"
    ref="wheel"
    :style="wheelStyle"
    :color="currentColor"
    @pick="pickFromWheel"
    @close="emit('done')"
  />
</template>

<style scoped>
.ff-context {
  position: absolute;
  z-index: 3;
  min-width: 190px;
  padding: 5px;
  background: #26262a;
  border: 1px solid #45454c;
  border-radius: 8px;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.6);
}

.ff-context button {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 6px 9px;
  border: none;
  border-radius: 5px;
  background: none;
  color: #e4e4ea;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.ff-context button:hover {
  background: #3a3a41;
}

.ff-context-row {
  display: flex;
}

.ff-context-row button {
  justify-content: center;
  padding: 6px 4px;
}

.ff-context kbd {
  color: #8e8e98;
  font-family: inherit;
  font-size: 11px;
}

.ff-context hr {
  margin: 4px 6px;
  border: none;
  border-top: 1px solid #3d3d44;
}

.ff-context-colors {
  display: grid;
  gap: 6px;
  margin: 4px 0;
  padding: 7px 9px;
  border-top: 1px solid #3d3d44;
  border-bottom: 1px solid #3d3d44;
  color: #8e8e98;
  font-size: 11px;
}

.ff-context-swatches {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ff-context-swatches > span {
  width: 42px;
}

.ff-context .ff-context-swatch {
  flex: none;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 4px;
}

.ff-context .ff-context-swatch:hover {
  border-color: #fff;
}

.ff-context-swatches label {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 8px;
}

.ff-context-swatches input {
  width: 34px;
  height: 18px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
}

.ff-context .ff-context-reset {
  width: auto;
  padding: 3px 8px;
}

.ff-context .ff-danger {
  color: #ff8f8f;
}
</style>
