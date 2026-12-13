<script setup lang="ts">
import type { DiaryPage } from '../../types'
import { BIconChevronLeft, BIconChevronRight } from 'bootstrap-icons-vue'
import { computed, ref } from 'vue'
import { formatStamp, laterStamp } from '../../helpers/iconTiles'
import NoteEditor from './NoteEditor.vue'

/** A diary lying open: two pages at a time, each dated by when it was written. */
const props = defineProps<{ pages: DiaryPage[] }>()
const emit = defineEmits<{ write: [index: number, text: string], focusEditor: [el: HTMLElement] }>()

/** The pair of pages with the last thing written. */
const lastSpread = computed(() => Math.floor(Math.max(0, props.pages.length - 1) / 2))
// It opens where the writing stopped.
const spread = ref(lastSpread.value)
/** One blank pair past the last written one, so there is always room. */
const furthest = computed(() => Math.floor(props.pages.length / 2) + (props.pages.length % 2))

const open = computed(() => [0, 1].map((side) => {
  const index = spread.value * 2 + side
  const page = props.pages[index] ?? { text: '' }
  return { index, text: page.text, started: page.startedAt && formatStamp(page.startedAt), later: laterStamp(page) }
}))

function turn(by: number) {
  spread.value = Math.max(0, Math.min(furthest.value, spread.value + by))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    turn(event.key === 'PageUp' ? -1 : 1)
  }
}
</script>

<template>
  <div class="diary" @keydown="onKeydown">
    <button type="button" class="diary-turn" title="Previous pages (Page Up)" aria-label="Previous pages" :disabled="spread === 0" @mousedown.prevent @click="turn(-1)">
      <BIconChevronLeft />
    </button>
    <section v-for="{ index, text, started, later } in open" :key="index" class="diary-page" :aria-label="`Page ${index + 1}`">
      <header class="diary-date">
        <template v-if="started">
          <time>{{ started }}</time>
          <span v-if="later">last written {{ later }}</span>
        </template>
        <span v-else>Blank page</span>
      </header>
      <NoteEditor
        :text="text"
        placeholder="Write... the date and time are added for you"
        @update="value => emit('write', index, value)"
        @focus-editor="el => emit('focusEditor', el)"
      />
      <footer>{{ index + 1 }}</footer>
    </section>
    <button type="button" class="diary-turn" title="Next pages (Page Down)" aria-label="Next pages" :disabled="spread >= furthest" @mousedown.prevent @click="turn(1)">
      <BIconChevronRight />
    </button>
  </div>
</template>

<style scoped>
.diary {
  display: flex;
  flex: 1;
  min-height: 0;
  padding: 12px 4px;
}

.diary-page {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  height: min(440px, calc(72vh / var(--ui-zoom) - 120px));
  background: #242327;
}

/* The fold: both pages darken towards it. */
.diary-page:nth-of-type(1) {
  border-radius: 8px 0 0 8px;
  border-right: 1px solid #0e0e10;
  background: linear-gradient(to left, #18171a, #242327 34px);
}

.diary-page:nth-of-type(2) {
  border-radius: 0 8px 8px 0;
  background: linear-gradient(to right, #18171a, #242327 34px);
}

.diary-date {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  min-height: 1.2em;
  margin: 0 16px;
  padding: 10px 0 7px;
  border-bottom: 1px solid rgba(240, 189, 98, 0.35);
  color: #8a8a90;
  font-size: 0.72rem;
}

.diary-date time {
  color: #f0bd62;
  font-weight: 600;
}

.diary-page :deep(.notes-editor) {
  min-height: 0;
  max-height: none;
  padding: 10px 16px;
}

.diary-page footer {
  padding: 4px 16px 8px;
  color: #77777d;
  font-size: 0.7rem;
}

.diary-page:nth-of-type(2) footer {
  text-align: right;
}

.diary-turn {
  flex: none;
  width: 30px;
  padding: 0;
  border: none;
  background: none;
  color: #cccccc;
  font-size: 1rem;
  cursor: pointer;
}

.diary-turn:hover:not(:disabled) {
  color: #f0bd62;
}

.diary-turn:disabled {
  opacity: 0.2;
  cursor: default;
}
</style>
