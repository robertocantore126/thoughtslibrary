<script setup lang="ts">
import type { TileGroup } from '../../../study/types'
import { BIconSearch, BIconX } from 'bootstrap-icons-vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cssZoomOf } from '../../../composables/useChartZoom'
import { findItemById, useStore } from '../../../store'
import { groupName } from '../../../study/groups'
import { clearProgress, loadProgress, saveProgress, validQuizProgress } from '../../../study/progress'
import { countCorrect, newQuizSeed, quizAnswerOrder } from '../../../study/quiz'
import { useStudyStore } from '../../../study/store'

/**
 * One question at a time, right or wrong at once, then a score. The window
 * floats over a chart that stays usable: looking a thing up is half of
 * studying. Closed halfway, it goes on from the same question next time.
 */

const props = defineProps<{ group: TileGroup, quizId: string }>()

const store = useStore()
const study = useStudyStore()

const quiz = computed(() => props.group.quizzes?.find(entry => entry.id === props.quizId))
const questions = computed(() => quiz.value?.questions ?? [])

const saved = validQuizProgress(loadProgress(props.quizId), questions.value.length)
const index = ref(saved?.index ?? 0)
const answers = ref<number[]>(saved?.answers ?? [])
const seed = ref(saved?.seed ?? newQuizSeed())
const done = ref(false)

const question = computed(() => questions.value[index.value])
const picked = computed<number | undefined>(() => answers.value[index.value])
const answered = computed(() => picked.value !== undefined)
const right = computed(() => quiz.value ? countCorrect(quiz.value, answers.value) : 0)
const order = computed(() => quizAnswerOrder(seed.value, index.value))

/** The tiles the question is about, of those still on the chart. */
const sources = computed(() => (question.value?.sourceNodeIds ?? []).filter(id => findItemById(store.chart, id)))

watch([index, answers, done], () => {
  if (done.value || !answers.value.length) {
    clearProgress(props.quizId)
  }
  else {
    saveProgress(props.quizId, { index: index.value, answers: answers.value, seed: seed.value })
  }
})

const root = ref<HTMLElement | null>(null)

function answer(choice: number) {
  if (!answered.value) {
    answers.value = [...answers.value, choice]
    // The button goes dead and drops the focus, which the keys depend on.
    root.value?.focus()
  }
}

function next() {
  if (index.value < questions.value.length - 1) {
    index.value++
  }
  else {
    done.value = true
    study.scoreQuiz(props.group.id, props.quizId, answers.value)
  }
  root.value?.focus()
}

function restart() {
  index.value = 0
  answers.value = []
  seed.value = newQuizSeed()
  done.value = false
  root.value?.focus()
}

function close() {
  study.quiz = null
}

function showMistakes() {
  study.showMistakes(props.group.id, true)
  close()
}

/** Only with the focus in the window: outside of it the keys are the chart's. */
function onKeydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return
  }
  const choice = order.value[Number(event.key) - 1]
  if (event.key === 'Escape') {
    close()
  }
  else if (!done.value && choice !== undefined) {
    answer(choice)
  }
  else if (event.key === 'Enter' && !done.value && answered.value && event.target === root.value) {
    next()
  }
  else {
    return
  }
  event.preventDefault()
  event.stopPropagation()
}

// --- place ------------------------------------------------------------------

const place = ref<{ left: string, top: string, right: string, bottom: string }>()

function drag(event: PointerEvent) {
  if ((event.target as Element).closest('button')) {
    return
  }
  const el = root.value!
  const head = event.currentTarget as HTMLElement
  const scale = cssZoomOf(el)
  const from = el.getBoundingClientRect()
  head.setPointerCapture(event.pointerId)
  const move = (next: PointerEvent) => {
    // Enough of the title stays on screen to get hold of it again.
    const left = Math.max(90 - from.width, Math.min(from.left + next.clientX - event.clientX, window.innerWidth - 90))
    const top = Math.max(0, Math.min(from.top + next.clientY - event.clientY, window.innerHeight - 40))
    place.value = { left: `${left / scale}px`, top: `${top / scale}px`, right: 'auto', bottom: 'auto' }
  }
  const end = () => {
    head.removeEventListener('pointermove', move)
    head.removeEventListener('pointerup', end)
    head.removeEventListener('pointercancel', end)
  }
  head.addEventListener('pointermove', move)
  head.addEventListener('pointerup', end)
  head.addEventListener('pointercancel', end)
}

/** A browser window made smaller must not leave this one outside of it. */
function comeBack() {
  place.value = undefined
}

onMounted(() => {
  root.value?.focus()
  window.addEventListener('resize', comeBack)
})
onBeforeUnmount(() => window.removeEventListener('resize', comeBack))
</script>

<template>
  <div v-if="quiz" ref="root" class="study-window quiz-float" :style="place" role="dialog" :aria-label="quiz.name ?? 'Quiz'" tabindex="-1" @keydown="onKeydown">
    <header class="study-head quiz-head" title="Drag to move" @pointerdown.left="drag">
      <span class="study-title">{{ quiz.name ?? groupName(group) }}</span>
      <span class="study-count">{{ done ? 'Result' : `Question ${index + 1} / ${questions.length}` }}</span>
      <button v-if="!done && answers.length" type="button" class="study-quiet" @click="restart">
        Start over
      </button>
      <button type="button" class="study-quiet" title="Close (Esc)" aria-label="Close" @click="close">
        <BIconX />
      </button>
    </header>

    <div v-if="!done" class="study-body">
      <p class="quiz-question">
        {{ question.q }}
      </p>
      <button
        v-for="(choice, slot) in order"
        :key="choice"
        type="button"
        class="quiz-answer"
        :class="{ right: answered && choice === question.correct, wrong: choice === picked && choice !== question.correct }"
        :disabled="answered"
        @click="answer(choice)"
      >
        <kbd>{{ slot + 1 }}</kbd>{{ question.answers[choice] }}
      </button>
      <p v-if="answered && question.explain" class="quiz-explain">
        {{ question.explain }}
      </p>
      <footer class="study-actions">
        <button v-if="sources.length" type="button" class="study-quiet quiz-find" title="Show the tile this question is about" @click="study.showTiles(sources)">
          <BIconSearch /> Show on chart
        </button>
        <button v-if="answered" type="button" class="study-primary" @click="next">
          {{ index < questions.length - 1 ? 'Next' : 'See result' }}
        </button>
      </footer>
    </div>

    <div v-else class="study-body study-result">
      <p class="study-score">
        {{ right }} / {{ questions.length }}
      </p>
      <p>{{ Math.round(right / questions.length * 100) }}% correct</p>
      <p v-if="quiz.score" class="study-note">
        Best {{ quiz.score.best }} / {{ questions.length }}, {{ quiz.score.attempts }} run{{ quiz.score.attempts === 1 ? '' : 's' }}
      </p>
      <footer class="study-actions">
        <button v-if="right < questions.length" type="button" class="study-quiet" @click="showMistakes">
          Show mistakes on chart
        </button>
        <button type="button" class="study-quiet" @click="restart">
          Try again
        </button>
        <button type="button" class="study-primary" @click="close">
          Close
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
/* Over the sidebar's corner rather than in the middle, where it would cover
   the very tiles a question is about. */
.quiz-float {
  position: fixed;
  z-index: 55;
  right: 24px;
  bottom: 24px;
  width: min(540px, calc(100vw / var(--ui-zoom) - 32px));
  max-height: calc(100vh / var(--ui-zoom) - 48px);
}

.quiz-head {
  cursor: move;
  touch-action: none;
}

.quiz-question {
  margin: 0 0 14px;
  color: #ffffff;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.quiz-answer {
  display: flex;
  align-items: baseline;
  gap: 10px;
  width: 100%;
  margin-bottom: 8px;
  padding: 10px 12px;
  border: 1px solid #45454c;
  border-radius: 8px;
  background: #26262a;
  color: #ededf2;
  font-size: 14px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.quiz-answer kbd {
  color: #8e8e98;
  font-family: inherit;
  font-size: 12px;
}

.quiz-answer:hover:not(:disabled) {
  border-color: var(--accent);
}

.quiz-answer:disabled {
  cursor: default;
}

.quiz-answer.right {
  border-color: #22c55e;
  background: rgba(34, 197, 94, 0.2);
}

.quiz-answer.wrong {
  border-color: #ef4444;
  background: rgba(239, 68, 68, 0.2);
}

.quiz-explain {
  margin: 12px 2px 0;
  color: #b9b9c2;
  font-size: 13px;
  line-height: 1.45;
}

.quiz-find {
  margin-right: auto;
}
</style>
