<script setup lang="ts">
import type { InsertKind } from '../../../freeform/store'
import type { Pt, Rect } from '../../../freeform/types'
import { computed } from 'vue'
import { FREEFORM_SHAPES, shapePath } from '../../../freeform/shapes'

const props = defineProps<{ at: Pt, within: Rect }>()
const emit = defineEmits<{ pick: [kind: InsertKind] }>()

const WIDTH = 300
const HEIGHT = 330
const ICON_W = 34
const ICON_H = 22

const style = computed(() => ({
  left: `${Math.max(props.within.x, Math.min(props.at.x, props.within.x + props.within.w - WIDTH))}px`,
  top: `${Math.max(props.within.y, Math.min(props.at.y, props.within.y + props.within.h - HEIGHT))}px`,
  width: `${WIDTH}px`,
  maxHeight: `${Math.min(HEIGHT, props.within.h)}px`,
}))

// Each shape in miniature, at its own proportions.
const shapes = FREEFORM_SHAPES.map((entry) => {
  const scale = Math.min(ICON_W / entry.w, ICON_H / entry.h)
  const w = entry.w * scale
  const h = entry.h * scale
  return { ...entry, path: shapePath(entry.shape, w, h), viewBox: `${(w - ICON_W) / 2 - 1} ${(h - ICON_H) / 2 - 1} ${ICON_W + 2} ${ICON_H + 2}` }
})
</script>

<template>
  <div class="ff-menu ff-insert" :style="style" role="menu" aria-label="Add to the note">
    <button type="button" role="menuitem" title="Text" @mousedown.prevent @click="emit('pick', 'text')">
      <span class="ff-aa">Aa</span>
      <small>Text</small>
    </button>
    <button type="button" role="menuitem" title="Container: a titled box that holds other items" @mousedown.prevent @click="emit('pick', 'container')">
      <svg :viewBox="`0 0 ${ICON_W + 2} ${ICON_H + 2}`"><path d="M2 1 H34 V23 H2 Z M2 7 H34" /></svg>
      <small>Container</small>
    </button>
    <button
      v-for="{ shape, label, path, viewBox } in shapes"
      :key="shape"
      type="button"
      role="menuitem"
      :title="label"
      @mousedown.prevent
      @click="emit('pick', shape)"
    >
      <svg :viewBox="viewBox">
        <path :d="path.outline" />
        <path v-if="path.detail" :d="path.detail" />
      </svg>
      <small>{{ label.replace(/ \(.*/, '') }}</small>
    </button>
  </div>
</template>

<style scoped>
.ff-insert {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2px;
  padding: 6px;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #26262a;
  border: 1px solid #45454c;
  border-radius: 10px;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.6);
}

.ff-insert button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 7px 2px 5px;
  border: none;
  border-radius: 6px;
  background: none;
  color: #dcdce2;
  cursor: pointer;
}

.ff-insert button:hover,
.ff-insert button:focus-visible {
  background: #3a3a41;
}

.ff-insert svg {
  width: 36px;
  height: 24px;
}

.ff-insert path {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linejoin: round;
}

.ff-insert small {
  max-width: 100%;
  overflow: hidden;
  font-size: 10px;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #a9a9b2;
}

.ff-aa {
  height: 24px;
  font-size: 18px;
  line-height: 24px;
}
</style>
