<script setup lang="ts">
import type { DiaryPage } from '../../types'
import { BIconChevronLeft, BIconChevronRight } from 'bootstrap-icons-vue'
import { computed, nextTick, ref } from 'vue'
import { formatStamp, laterStamp } from '../../helpers/iconTiles'
import NoteEditor from './NoteEditor.vue'

/** A diary open on one page, dated by when it was written. */
const props = defineProps<{ pages: DiaryPage[] }>()
const emit = defineEmits<{ write: [index: number, text: string], focusEditor: [el: HTMLElement] }>()

const root = ref<HTMLElement | null>(null)
// It opens where the writing stopped.
const index = ref(Math.max(0, props.pages.length - 1))

const page = computed(() => {
  const { text, startedAt, editedAt } = props.pages[index.value] ?? { text: '' }
  return { text, started: startedAt && formatStamp(startedAt), later: laterStamp({ text, startedAt, editedAt }) }
})

/** There is always one blank page after the last written one. */
const isLast = computed(() => index.value >= props.pages.length)

async function turn(by: number) {
  if (by < 0 ? index.value === 0 : isLast.value) {
    return
  }
  index.value += by
  await nextTick()
  root.value?.querySelector<HTMLElement>('.notes-editor')?.focus({ preventScroll: true })
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    void turn(event.key === 'PageUp' ? -1 : 1)
  }
}
</script>

<template>
  <section ref="root" class="diary-page" :aria-label="`Page ${index + 1}`" @keydown="onKeydown">
    <header>
      <template v-if="page.started">
        <time>{{ page.started }}</time>
        <span v-if="page.later">last written {{ page.later }}</span>
      </template>
      <span v-else>Blank page</span>
    </header>
    <NoteEditor
      :key="index"
      :text="page.text"
      placeholder="Write... the date and time are added for you"
      @update="value => emit('write', index, value)"
      @focus-editor="el => emit('focusEditor', el)"
    />
    <footer>
      <button type="button" title="Previous page (Page Up)" aria-label="Previous page" :disabled="index === 0" @mousedown.prevent @click="turn(-1)">
        <BIconChevronLeft />
      </button>
      <span>{{ index + 1 }}</span>
      <button type="button" title="Next page (Page Down)" aria-label="Next page" :disabled="isLast" @mousedown.prevent @click="turn(1)">
        <BIconChevronRight />
      </button>
    </footer>
  </section>
</template>

<style scoped>
.diary-page {
  display: flex;
  flex-direction: column;
  height: 560px;
}

header {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 10px;
  margin: 0 18px;
  padding: 14px 0 8px;
  border-bottom: 1px solid rgba(240, 189, 98, 0.35);
  color: #8a8a90;
  font-size: 0.72rem;
}

header time {
  color: #f0bd62;
  font-weight: 600;
}

.diary-page :deep(.notes-editor) {
  min-height: 0;
  max-height: none;
  padding: 12px 18px;
}

footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 4px 0 8px;
  color: #8a8a90;
  font-size: 0.75rem;
}

footer button {
  display: inline-flex;
  padding: 4px 8px;
  border: none;
  background: none;
  color: #cccccc;
  font-size: 0.9rem;
  cursor: pointer;
}

footer button:hover:not(:disabled) {
  color: #f0bd62;
}

footer button:disabled {
  opacity: 0.2;
  cursor: default;
}
</style>
