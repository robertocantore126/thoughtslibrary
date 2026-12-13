<script setup lang="ts">
import type { OutlineMode } from '../../../study/outline'
import type { Outcome } from '../../../study/store'
import type { Quiz } from '../../../study/types'
import { BIconCardText, BIconClipboard, BIconX } from 'bootstrap-icons-vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cssZoomOf } from '../../../composables/useChartZoom'
import { useStore } from '../../../store'
import { deckCounts } from '../../../study/flashcards'
import { GROUP_COLORS } from '../../../study/groups'
import { quizHasMistakes } from '../../../study/quiz'
import { useStudyStore } from '../../../study/store'

const store = useStore()
const study = useStudyStore()

const menu = ref<HTMLElement | null>(null)
const status = ref<Outcome | null>(null)
const busy = ref(false)
const place = ref({ left: '0', top: '0' })

const group = computed(() => study.groupById(study.menu?.groupId))
const quizzes = computed(() => group.value?.quizzes ?? [])
const decks = computed(() => group.value?.flashcards ?? [])

/** At the pointer, but always whole on screen: it grows as things are added. */
async function keepOnScreen() {
  await nextTick()
  const el = menu.value
  if (el && study.menu) {
    const scale = cssZoomOf(el)
    const fit = (at: number, size: number, room: number) => `${Math.max(6, Math.min(at, room - size - 6)) / scale}px`
    const { width, height } = el.getBoundingClientRect()
    place.value = { left: fit(study.menu.x, width, window.innerWidth), top: fit(study.menu.y, height, window.innerHeight) }
  }
}

watch(() => study.menu, () => (status.value = null))
watch([() => study.menu, group, status], keepOnScreen)

function percent(quiz: Quiz): string {
  return quiz.score ? `${Math.round(quiz.score.last / quiz.questions.length * 100)}%` : 'new'
}

function rename(event: Event) {
  const label = (event.target as HTMLInputElement).value.trim()
  if (group.value && label !== (group.value.label ?? '')) {
    store.updateTileGroup(group.value.id, current => ({ ...current, label: label || undefined }))
  }
}

function recolor(color: string) {
  if (group.value && color !== group.value.color) {
    store.updateTileGroup(group.value.id, current => ({ ...current, color }))
  }
}

async function run(action: () => Promise<Outcome>) {
  const opened = study.menu
  busy.value = true
  try {
    const result = await action()
    if (study.menu === opened) {
      status.value = result
    }
  }
  finally {
    busy.value = false
  }
}

const copy = (mode: OutlineMode) => run(() => study.copyPrompt(group.value!.id, mode))
const add = () => run(() => study.addFromClipboard(group.value!.id))

/** Leaving the name field is what saves it, so that goes first. */
function close() {
  if (menu.value?.contains(document.activeElement)) {
    (document.activeElement as HTMLElement).blur()
  }
  study.menu = null
}

function ungroup() {
  store.removeTileGroup(group.value!.id)
  study.menu = null
}

/** Ctrl+V works anywhere in the menu, for a browser that keeps its clipboard to itself. */
function onPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  const added = group.value && study.addFromText(group.value.id, text)
  if (added) {
    event.preventDefault()
    status.value = { ok: true, message: added }
  }
}

function onOutside(event: Event) {
  if (study.menu && !menu.value?.contains(event.target as Node)) {
    close()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && group.value) {
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

onMounted(() => {
  window.addEventListener('mousedown', onOutside, true)
  window.addEventListener('wheel', onOutside, { capture: true, passive: true })
  window.addEventListener('keydown', onKeydown, true)
  window.addEventListener('paste', onPaste)
})

onBeforeUnmount(() => {
  window.removeEventListener('mousedown', onOutside, true)
  window.removeEventListener('wheel', onOutside, true)
  window.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('paste', onPaste)
})
</script>

<template>
  <div v-if="group" ref="menu" class="group-menu" :style="place" role="dialog" aria-label="Group" @contextmenu.prevent>
    <input
      :key="group.id"
      class="group-name"
      type="text"
      :value="group.label ?? ''"
      placeholder="Name this group"
      aria-label="Group name"
      maxlength="80"
      @change="rename"
      @keydown.enter="close"
    >
    <div class="group-colors" role="group" aria-label="Colour">
      <button
        v-for="color in GROUP_COLORS"
        :key="color"
        type="button"
        :class="{ current: color === group.color }"
        :style="{ background: color }"
        :title="color"
        :aria-label="`Colour ${color}`"
        @click="recolor(color)"
      />
      <input
        type="color"
        title="Any other colour"
        aria-label="Any other colour"
        :value="group.color"
        @change="recolor(($event.target as HTMLInputElement).value)"
      >
    </div>

    <h3>Quizzes</h3>
    <div class="group-strip">
      <span v-for="quiz in quizzes" :key="quiz.id" class="group-chip">
        <button type="button" class="chip-open" :title="`${quiz.name ?? 'Quiz'}: ${quiz.questions.length} questions`" @click="study.openQuiz(group.id, quiz.id)">
          <span class="chip-box">?</span>
          <small>{{ percent(quiz) }}</small>
        </button>
        <button type="button" class="chip-delete" :title="`Delete ${quiz.name ?? 'the quiz'}`" :aria-label="`Delete ${quiz.name ?? 'the quiz'}`" @click="study.removeQuiz(group.id, quiz.id)">
          ×
        </button>
      </span>
      <button type="button" class="chip-add" title="Add the quiz you copied from the AI" aria-label="Add a quiz from the clipboard" :disabled="busy" @click="add">
        +
      </button>
      <button
        v-if="group.showQuizMistakes || quizzes.some(quizHasMistakes)"
        type="button"
        class="chip-mistakes"
        :aria-pressed="!!group.showQuizMistakes"
        title="Red arrows on the tiles you got wrong in the last run"
        @click="study.showMistakes(group.id, !group.showQuizMistakes)"
      >
        {{ group.showQuizMistakes ? 'Hide mistakes' : 'Show mistakes' }}
      </button>
    </div>
    <button type="button" class="group-action" :disabled="busy" @click="copy('quiz')">
      <BIconClipboard /> Copy quiz prompt
    </button>

    <h3>Flashcards</h3>
    <div class="group-strip">
      <span v-for="deck in decks" :key="deck.id" class="group-chip">
        <button type="button" class="chip-open" :title="`${deck.name ?? 'Flashcards'}: ${deck.cards.length} cards`" @click="study.openDeck(group.id, deck.id)">
          <span class="chip-box"><BIconCardText /></span>
          <span class="chip-bar">
            <template v-for="(count, rating) in deckCounts(deck)" :key="rating">
              <i v-if="count" :class="`rated-${rating}`" :style="{ flexGrow: count }" />
            </template>
          </span>
        </button>
        <button type="button" class="chip-delete" :title="`Delete ${deck.name ?? 'the flashcards'}`" :aria-label="`Delete ${deck.name ?? 'the flashcards'}`" @click="study.removeDeck(group.id, deck.id)">
          ×
        </button>
      </span>
      <button type="button" class="chip-add" title="Add the flashcards you copied from the AI" aria-label="Add flashcards from the clipboard" :disabled="busy" @click="add">
        +
      </button>
    </div>
    <button type="button" class="group-action" :disabled="busy" @click="copy('flashcards')">
      <BIconClipboard /> Copy flashcards prompt
    </button>

    <p v-if="status" class="group-status" :class="{ failed: !status.ok }" role="status">
      {{ status.message }}
    </p>
    <hr>
    <button type="button" class="group-action danger" @click="ungroup">
      <BIconX /> Ungroup
    </button>
  </div>
</template>

<style scoped>
.group-menu {
  position: fixed;
  z-index: 60;
  width: 270px;
  padding: 10px;
  background: #26262a;
  border: 1px solid #45454c;
  border-radius: 10px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.65);
  color: #e4e4ea;
  font-size: 13px;
}

.group-menu button {
  border: none;
  color: inherit;
  cursor: pointer;
}

.group-menu button:disabled {
  opacity: 0.5;
  cursor: default;
}

.group-menu h3 {
  margin: 12px 2px 7px;
  color: #9a9aa4;
  font-size: 12px;
  font-weight: 700;
}

.group-menu hr {
  margin: 8px 2px;
  border: none;
  border-top: 1px solid #3d3d44;
}

.group-name {
  width: 100%;
  padding: 7px 9px;
  background: #17171a;
  border: 1px solid #45454c;
  color: #ffffff;
}

.group-colors {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}

.group-colors button {
  width: 19px;
  height: 19px;
  padding: 0;
  border-radius: 50%;
}

.group-colors .current {
  outline: 2px solid #ffffff;
  outline-offset: 2px;
}

.group-colors input {
  width: 26px;
  height: 21px;
  padding: 0;
  background: none;
  cursor: pointer;
}

.group-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 9px;
  padding: 2px 2px 4px;
}

.group-chip {
  position: relative;
  display: inline-flex;
}

.chip-open {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 34px;
  padding: 0;
  background: none;
}

.chip-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 1.5px solid #726ed6;
  border-radius: 8px;
  background: #33313d;
  color: #f3f3f6;
  font-size: 17px;
  font-weight: 700;
}

.chip-open:hover .chip-box {
  filter: brightness(1.25);
}

.chip-open small {
  color: #9a9aa4;
  font-size: 11px;
  line-height: 1;
}

.chip-bar {
  display: flex;
  width: 30px;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
}

.rated-red {
  background: #ef4444;
}

.rated-yellow {
  background: #eab308;
}

.rated-green {
  background: #22c55e;
}

.rated-none {
  background: #55555e;
}

.group-menu .chip-delete {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 1px solid #55555e;
  border-radius: 50%;
  background: #26262a;
  color: #b9b9c2;
  font-size: 11px;
  line-height: 1;
}

.group-menu .chip-delete:hover {
  border-color: #ef4444;
  background: #ef4444;
  color: #ffffff;
}

.group-menu .chip-add {
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px dashed #6d6d76;
  border-radius: 8px;
  background: none;
  color: #b9b9c2;
  font-size: 18px;
}

.group-menu .chip-add:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.group-menu .chip-mistakes {
  height: 32px;
  margin-left: auto;
  padding: 0 9px;
  border-radius: 8px;
  background: none;
  color: #ff8f8f;
  font-size: 12px;
}

.group-menu .chip-mistakes:hover,
.group-menu .chip-mistakes[aria-pressed='true'] {
  background: rgba(229, 56, 59, 0.25);
}

.group-action {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border-radius: 6px;
  background: none;
  font-size: 13px;
  text-align: left;
}

.group-action:hover:not(:disabled) {
  background: #3a3a41;
}

.group-menu .danger {
  color: #ff8f8f;
}

.group-status {
  margin: 8px 2px 0;
  padding: 7px 9px;
  border-radius: 6px;
  background: rgba(93, 219, 143, 0.14);
  color: #a9edc4;
  font-size: 12px;
  line-height: 1.4;
}

.group-status.failed {
  background: rgba(255, 155, 61, 0.15);
  color: #ffcb96;
}
</style>
