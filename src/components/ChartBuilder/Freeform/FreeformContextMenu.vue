<script setup lang="ts">
import type { Alignment } from '../../../freeform/ops'
import type { Pt } from '../../../freeform/types'
import { computed, onMounted, ref } from 'vue'
import { useFreeformStore } from '../../../freeform/store'
import { TEXT_PRESETS } from '../../../freeform/types'

const props = defineProps<{ at: Pt }>()
const emit = defineEmits<{ done: [] }>()

const store = useFreeformStore()
const menu = ref<HTMLElement | null>(null)
const size = ref({ w: 190, h: 0 })

onMounted(() => {
  size.value = { w: menu.value!.offsetWidth, h: menu.value!.offsetHeight }
})

const style = computed(() => ({
  left: `${Math.max(8, Math.min(props.at.x, store.viewport.w - size.value.w - 8))}px`,
  top: `${Math.max(8, Math.min(props.at.y, store.viewport.h - size.value.h - 8))}px`,
}))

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

function act(action: () => void) {
  action()
  emit('done')
}

function applyPreset(preset: typeof TEXT_PRESETS[number]) {
  store.patchSelected(() => ({ fontSize: preset.fontSize, fontWeight: preset.fontWeight }))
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
      <button type="button" @mousedown.prevent @click="act(store.fit)">
        Fit the paper in view <kbd>Ctrl 0</kbd>
      </button>
      <button type="button" @mousedown.prevent @click="act(store.togglePaper)">
        {{ store.doc?.paper === 'light' ? 'Dark paper' : 'Light paper' }}
      </button>
    </template>
    <button v-if="count || store.selectedArrow" type="button" class="ff-danger" @mousedown.prevent @click="act(store.remove)">
      Delete <kbd>Del</kbd>
    </button>
  </div>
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

.ff-context .ff-danger {
  color: #ff8f8f;
}
</style>
