<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { hexToHsl, hslToHex, inkOn } from '../../../freeform/colors'

/**
 * r-node's colour wheel: hue and saturation on the disc, lightness on the ring
 * around it (dark at the top, pale at the bottom), and the colours that go
 * with the one picked. A drag commits once, when it ends.
 */
const props = defineProps<{ color: string }>()
const emit = defineEmits<{ pick: [color: string], close: [] }>()

const WHEEL = 166
const RING = 11
const GAP = 5
const DISC_R = WHEEL / 2 - RING - GAP
const RING_R = (WHEEL - RING) / 2
const MIN_L = 10
const MAX_L = 92

const HARMONIES = {
  analogous: { label: 'Analogous', turns: [-30, 0, 30] },
  complementary: { label: 'Complementary', turns: [0, 180] },
  triadic: { label: 'Triadic', turns: [0, 120, 240] },
  split: { label: 'Split', turns: [0, 150, 210] },
}

const hsl = ref(hexToHsl(props.color))
const mode = ref<keyof typeof HARMONIES>('analogous')
const hex = computed(() => hslToHex(hsl.value))
const harmony = computed(() => HARMONIES[mode.value].turns.map((turn) => {
  const h = (hsl.value.h + turn + 360) % 360
  return { turn, h, hex: hslToHex({ ...hsl.value, h }) }
}))

function pick(color: string) {
  hsl.value = hexToHsl(color)
  emit('pick', color)
}

function pickRandom() {
  pick(hslToHex({ h: Math.random() * 360, s: 48 + Math.random() * 36, l: 46 + Math.random() * 20 }))
}

// --- dragging ---------------------------------------------------------------

const stage = ref<HTMLElement | null>(null)
let dragging: 'disc' | 'ring' | null = null

/** The pointer from the wheel's centre, in the wheel's own pixels at any zoom. */
function fromCentre(event: PointerEvent) {
  const box = stage.value!.getBoundingClientRect()
  const scale = box.width / WHEEL
  return {
    x: (event.clientX - box.left) / scale - WHEEL / 2,
    y: (event.clientY - box.top) / scale - WHEEL / 2,
  }
}

function follow(event: PointerEvent) {
  if (!dragging) {
    return
  }
  const { x, y } = fromCentre(event)
  // Zero at the top, clockwise, like the gradients.
  const angle = Math.atan2(x, -y)
  if (dragging === 'ring') {
    hsl.value = { ...hsl.value, l: MIN_L + Math.abs(angle) / Math.PI * (MAX_L - MIN_L) }
  }
  else {
    hsl.value = {
      ...hsl.value,
      h: (angle * 180 / Math.PI + 360) % 360,
      s: Math.min(1, Math.hypot(x, y) / DISC_R) * 100,
    }
  }
}

function onPointerdown(event: PointerEvent) {
  if (event.button !== 0) {
    return
  }
  const { x, y } = fromCentre(event)
  dragging = Math.hypot(x, y) > DISC_R + GAP / 2 ? 'ring' : 'disc'
  stage.value!.setPointerCapture(event.pointerId)
  follow(event)
}

function onPointerup() {
  if (dragging) {
    dragging = null
    emit('pick', hex.value)
  }
}

// --- drawing ----------------------------------------------------------------

function at(degrees: number, radius: number) {
  const angle = degrees * Math.PI / 180
  return { left: `${WHEEL / 2 + Math.sin(angle) * radius}px`, top: `${WHEEL / 2 - Math.cos(angle) * radius}px` }
}

const ringGradient = computed(() => {
  const [dark, vivid, pale] = [MIN_L, 50, MAX_L].map(l => hslToHex({ ...hsl.value, l }))
  return `conic-gradient(${dark}, ${vivid}, ${pale}, ${vivid}, ${dark})`
})
const ringHandle = computed(() => {
  const share = (hsl.value.l - MIN_L) / (MAX_L - MIN_L)
  return at(Math.max(0, Math.min(1, share)) * 180, RING_R)
})
const shade = computed(() => {
  const { l } = hsl.value
  return l >= 50 ? `rgba(255, 255, 255, ${(l - 50) / 50 * 0.72})` : `rgba(0, 0, 0, ${(50 - l) / 50 * 0.78})`
})

// --- hex --------------------------------------------------------------------

const draft = ref('')
watch(hex, value => draft.value = value.slice(1).toUpperCase(), { immediate: true })

function applyDraft() {
  const typed = draft.value.trim().replace(/^#/, '').toLowerCase()
  const full = typed.length === 3 ? typed.replace(/./g, digit => digit + digit) : typed
  if (!/^[0-9a-f]{6}$/.test(full)) {
    draft.value = hex.value.slice(1).toUpperCase()
  }
  else if (`#${full}` !== hex.value) {
    pick(`#${full}`)
  }
}

/** The board's shortcuts must not see what is typed or chosen here. */
function onKeydown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}
</script>

<template>
  <div class="ff-menu ff-wheel" role="dialog" aria-label="Colour wheel" @keydown="onKeydown" @copy.stop @cut.stop @paste.stop>
    <div
      ref="stage"
      class="ff-wheel-stage"
      :style="{ width: `${WHEEL}px`, height: `${WHEEL}px` }"
      @mousedown.prevent
      @pointerdown="onPointerdown"
      @pointermove="follow"
      @pointerup="onPointerup"
      @pointercancel="dragging = null"
    >
      <div class="ff-wheel-ring" :style="{ background: ringGradient }" />
      <div class="ff-wheel-disc" :style="{ inset: `${RING + GAP}px` }">
        <div :style="{ background: shade }" />
      </div>
      <span v-for="{ turn, h } in harmony.filter(entry => entry.turn)" :key="turn" class="ff-wheel-dot ff-wheel-sub" :style="at(h, hsl.s / 100 * DISC_R)" />
      <span class="ff-wheel-dot ff-wheel-main" :style="{ ...at(hsl.h, hsl.s / 100 * DISC_R), background: hex }" />
      <span class="ff-wheel-dot ff-wheel-light" :style="ringHandle" />
    </div>

    <div class="ff-wheel-row">
      <select v-model="mode" aria-label="Colour harmony">
        <option v-for="({ label }, key) in HARMONIES" :key="key" :value="key">
          {{ label }}
        </option>
      </select>
      <button type="button" class="ff-wheel-random" title="Random colour" @mousedown.prevent @click="pickRandom">
        Random
      </button>
    </div>

    <div class="ff-wheel-swatches" role="group" aria-label="Matching colours">
      <button
        v-for="entry in harmony"
        :key="entry.turn"
        type="button"
        :class="{ main: entry.turn === 0 }"
        :style="{ background: entry.hex, color: inkOn(entry.hex) }"
        :title="`Use ${entry.hex.toUpperCase()}`"
        @mousedown.prevent
        @click="pick(entry.hex)"
      >
        {{ entry.hex.slice(1).toUpperCase() }}
      </button>
    </div>

    <label class="ff-wheel-row ff-wheel-hex">
      <span class="ff-wheel-sample" :style="{ background: hex }" />
      #
      <input v-model="draft" type="text" aria-label="Hex colour" maxlength="7" spellcheck="false" @blur="applyDraft" @keydown.enter="applyDraft">
    </label>
  </div>
</template>

<style scoped>
.ff-wheel {
  position: absolute;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  box-sizing: border-box;
  width: 204px;
  padding: 14px 12px 12px;
  background: #26262a;
  border: 1px solid #45454c;
  border-radius: 12px;
  box-shadow: 0 8px 26px rgba(0, 0, 0, 0.6);
  color: #e4e4ea;
  font-size: 12px;
  user-select: none;
}

.ff-wheel-stage {
  position: relative;
  flex: none;
  border-radius: 50%;
  cursor: crosshair;
  touch-action: none;
}

.ff-wheel-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  mask: radial-gradient(farthest-side, transparent calc(100% - 11px), #000 calc(100% - 10px));
}

.ff-wheel-disc {
  position: absolute;
  overflow: hidden;
  border-radius: 50%;
  background:
    radial-gradient(circle, rgba(255, 255, 255, 0.92), rgba(255, 255, 255, 0) 70%),
    conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
}

.ff-wheel-disc div {
  width: 100%;
  height: 100%;
}

.ff-wheel-dot {
  position: absolute;
  box-sizing: border-box;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  transform: translate(-50%, -50%);
  pointer-events: none;
}

.ff-wheel-main {
  width: 18px;
  height: 18px;
}

.ff-wheel-sub {
  width: 12px;
  height: 12px;
}

.ff-wheel-light {
  width: 14px;
  height: 14px;
  border: 1.5px solid rgba(19, 19, 31, 0.45);
  background: #fff;
}

.ff-wheel-row {
  display: flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  width: 100%;
}

.ff-wheel-row select,
.ff-wheel-random,
.ff-wheel-hex {
  padding: 4px 7px;
  border: 1px solid #45454c;
  border-radius: 5px;
  background: #34343a;
  color: #e4e4ea;
  font: inherit;
}

.ff-wheel-row select {
  flex: 1;
  min-width: 0;
}

.ff-wheel-random {
  cursor: pointer;
}

.ff-wheel-random:hover {
  background: #45454c;
}

.ff-wheel-swatches {
  display: flex;
  overflow: hidden;
  width: 100%;
  border-radius: 7px;
}

.ff-wheel-swatches button {
  flex: 1;
  padding: 7px 2px;
  border: none;
  font: 600 10px ui-monospace, Consolas, monospace;
  cursor: pointer;
}

.ff-wheel-swatches .main {
  box-shadow: inset 0 -2px 0 rgba(255, 255, 255, 0.7);
}

.ff-wheel-hex {
  color: #8e8e98;
}

.ff-wheel-sample {
  width: 14px;
  height: 14px;
  border-radius: 50%;
}

.ff-wheel-hex input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: none;
  color: #e4e4ea;
  font: 12px ui-monospace, Consolas, monospace;
}
</style>
