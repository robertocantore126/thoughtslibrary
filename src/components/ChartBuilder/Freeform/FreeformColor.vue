<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { addRecentColor } from '../../../freeform/colors'

defineProps<{ label: string, value?: string, disabled?: boolean }>()
const emit = defineEmits<{ pick: [color: string | undefined] }>()

const SWATCHES = ['#ffffff', '#b9b9c2', '#6d6d76', '#1d1d20', '#ff8f8f', '#ff9b3d', '#ffd95a', '#5ddb8f', '#63ecff', '#7aa7ff', '#b17bff', '#ff8bd0']

const root = ref<HTMLElement | null>(null)
const open = ref(false)

function pick(color: string | undefined) {
  emit('pick', color)
  if (color) {
    addRecentColor(color)
  }
  open.value = false
}

function closeOutside(event: Event) {
  if (!root.value?.contains(event.target as Node)) {
    open.value = false
  }
}

onMounted(() => window.addEventListener('pointerdown', closeOutside, true))
onBeforeUnmount(() => window.removeEventListener('pointerdown', closeOutside, true))
</script>

<template>
  <!-- mousedown is cancelled throughout so that picking a colour does not take
       the focus, and with it the text selection, out of an open editor. -->
  <span ref="root" class="ff-color">
    <button type="button" :title="label" :aria-label="label" :aria-expanded="open" :disabled="disabled" @mousedown.prevent @click="open = !open">
      <slot />
      <span class="ff-color-bar" :style="{ background: value || 'linear-gradient(90deg, #8e8e98, #d5d5dc)' }" />
    </button>
    <span v-if="open" class="ff-color-menu">
      <button type="button" class="ff-color-auto" @mousedown.prevent @click="pick(undefined)">Automatic</button>
      <button
        v-for="color in SWATCHES"
        :key="color"
        type="button"
        class="ff-swatch"
        :style="{ background: color }"
        :title="color"
        :aria-label="color"
        @mousedown.prevent
        @click="pick(color)"
      />
      <label class="ff-color-custom">
        Custom
        <input type="color" :value="value?.startsWith('#') ? value : '#5ddb8f'" @change="pick(($event.target as HTMLInputElement).value)">
      </label>
    </span>
  </span>
</template>

<style scoped>
.ff-color {
  position: relative;
  display: inline-flex;
}

.ff-color > button {
  flex-direction: column;
  gap: 2px;
}

.ff-color-bar {
  width: 15px;
  height: 3px;
  border-radius: 1px;
}

.ff-color-menu {
  position: absolute;
  z-index: 5;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: repeat(6, 20px);
  gap: 5px;
  padding: 8px;
  background: #26262a;
  border: 1px solid #45454c;
  border-radius: 8px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.6);
}

.ff-color-menu .ff-swatch {
  width: 20px;
  min-width: 0;
  height: 20px;
  padding: 0;
  border: 1px solid rgba(255, 255, 255, 0.25);
  border-radius: 4px;
  cursor: pointer;
}

.ff-color-auto,
.ff-color-custom {
  grid-column: 1 / -1;
  font-size: 12px;
  color: #dcdce2;
}

.ff-color-custom {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ff-color-custom input {
  width: 46px;
  height: 20px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
}
</style>
