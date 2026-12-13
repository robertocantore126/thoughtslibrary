<script setup lang="ts">
import type { FlashcardRating, TileGroup } from '../../../study/types'
import { BIconX } from 'bootstrap-icons-vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { deckCounts, deckRunOrder, RATINGS } from '../../../study/flashcards'
import { groupName } from '../../../study/groups'
import { clearProgress, loadProgress, saveProgress, validDeckProgress } from '../../../study/progress'
import { useStudyStore } from '../../../study/store'

/**
 * One card at a time: turn it, say how well you knew it, and the next one
 * comes. Ratings are kept at once; the order of a run is fixed when it starts,
 * so that no card jumps while it is being rated.
 */

const props = defineProps<{ group: TileGroup, deckId: string }>()

const study = useStudyStore()

const LABELS: Record<FlashcardRating, string> = { red: 'Don\'t know', yellow: 'Partly', green: 'Know it' }

const deck = computed(() => props.group.flashcards?.find(entry => entry.id === props.deckId))
const saved = deck.value ? validDeckProgress(loadProgress(props.deckId), deck.value.cards.length) : null

const redFirst = ref(saved?.redFirst ?? false)
const order = ref(saved?.order ?? (deck.value ? deckRunOrder(deck.value, false) : []))
const position = ref(saved?.position ?? 0)
const flipped = ref(false)

const card = computed(() => deck.value?.cards[order.value[position.value]])
const done = computed(() => position.value >= order.value.length)
const counts = computed(() => deckCounts(deck.value!))

watch([order, position], () => {
  if (done.value) {
    clearProgress(props.deckId)
  }
  else {
    saveProgress(props.deckId, { order: order.value, position: position.value, redFirst: redFirst.value })
  }
})

function restart(red = redFirst.value) {
  redFirst.value = red
  order.value = deckRunOrder(deck.value!, red)
  position.value = 0
  flipped.value = false
}

function rate(rating: FlashcardRating) {
  study.rateCard(props.group.id, props.deckId, order.value[position.value], rating)
  position.value++
  flipped.value = false
}

function step(by: number) {
  position.value = Math.max(0, Math.min(order.value.length - 1, position.value + by))
  flipped.value = false
}

function close() {
  study.deck = null
}

function onKeydown(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return
  }
  const rating = RATINGS[Number(event.key) - 1]
  if (event.key === 'Escape') {
    close()
  }
  else if (done.value) {
    return
  }
  else if (event.key === ' ' || event.key === 'Enter') {
    flipped.value = !flipped.value
  }
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    step(event.key === 'ArrowLeft' ? -1 : 1)
  }
  else if (rating) {
    rate(rating)
  }
  else {
    return
  }
  event.preventDefault()
  event.stopPropagation()
}

// Capture: nothing behind this window may act on the same key.
onMounted(() => window.addEventListener('keydown', onKeydown, true))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown, true))
</script>

<template>
  <div v-if="deck" class="deck-backdrop" @mousedown.self="close">
    <div class="study-window deck-window" role="dialog" aria-modal="true" :aria-label="deck.name ?? 'Flashcards'">
      <header class="study-head">
        <span class="study-title">{{ deck.name ?? groupName(group) }}</span>
        <span class="study-count">{{ done ? 'Done' : `Card ${position + 1} / ${order.length}` }}</span>
        <button v-if="!done && position" type="button" class="study-quiet" @click="restart()">
          Start over
        </button>
        <button type="button" class="study-quiet" title="Close (Esc)" aria-label="Close" @click="close">
          <BIconX />
        </button>
      </header>

      <div v-if="!done && card" class="study-body">
        <div class="deck-stage">
          <button type="button" class="deck-step" title="Previous card (←)" aria-label="Previous card" :disabled="!position" @click="step(-1)">
            ‹
          </button>
          <button type="button" class="deck-card" :class="[flipped && 'flipped', card.rating && `rated-${card.rating}`]" @click="flipped = !flipped">
            <span v-if="card.topic" class="deck-topic">{{ card.topic }}</span>
            <span :class="flipped ? 'deck-definition' : 'deck-term'">{{ flipped ? card.definition : card.term }}</span>
            <small>{{ flipped ? 'Click for the term' : 'Click or press Space to turn' }}</small>
          </button>
          <button type="button" class="deck-step" title="Next card (→)" aria-label="Next card" :disabled="position >= order.length - 1" @click="step(1)">
            ›
          </button>
        </div>
        <footer class="study-actions deck-actions">
          <button
            v-for="(rating, i) in RATINGS"
            :key="rating"
            type="button"
            class="deck-rate"
            :class="[`rate-${rating}`, card.rating === rating && 'current']"
            :title="`Key ${i + 1}`"
            @click="rate(rating)"
          >
            {{ LABELS[rating] }}
          </button>
          <button type="button" class="study-quiet" :aria-pressed="redFirst" title="Start over in the other order" @click="restart(!redFirst)">
            {{ redFirst ? 'Order: red first' : 'Order: as written' }}
          </button>
        </footer>
      </div>

      <div v-else class="study-body study-result">
        <p class="study-score">
          {{ counts.green }} / {{ deck.cards.length }}
        </p>
        <p>cards you know</p>
        <p class="study-note">
          {{ counts.red }} don't know, {{ counts.yellow }} partly{{ counts.none ? `, ${counts.none} not rated` : '' }}
        </p>
        <footer class="study-actions deck-actions">
          <button type="button" class="study-quiet" @click="restart(true)">
            Again, red first
          </button>
          <button type="button" class="study-quiet" @click="restart(false)">
            Again
          </button>
          <button type="button" class="study-primary" @click="close">
            Close
          </button>
        </footer>
      </div>
    </div>
  </div>
</template>

<style scoped>
.deck-backdrop {
  position: fixed;
  z-index: 55;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.6);
}

.deck-window {
  width: min(620px, 100%);
  max-height: 100%;
}

.deck-stage {
  display: flex;
  align-items: center;
  gap: 8px;
}

.deck-step {
  flex: none;
  width: 34px;
  height: 60px;
  padding: 0;
  border: 1px solid #45454c;
  border-radius: 8px;
  background: none;
  color: #b9b9c2;
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}

.deck-step:disabled {
  opacity: 0.3;
  cursor: default;
}

.deck-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-width: 0;
  min-height: 240px;
  padding: 22px 18px;
  border: 1px solid #45454c;
  border-top: 4px solid #55555e;
  border-radius: 10px;
  background: #26262a;
  color: #ffffff;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.deck-card.flipped {
  background: #2f2f36;
}

.deck-card.rated-red {
  border-top-color: #ef4444;
}

.deck-card.rated-yellow {
  border-top-color: #eab308;
}

.deck-card.rated-green {
  border-top-color: #22c55e;
}

.deck-topic {
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
}

.deck-term {
  font-size: 23px;
  font-weight: 700;
  line-height: 1.3;
}

.deck-definition {
  font-size: 16px;
  line-height: 1.5;
  white-space: pre-wrap;
}

.deck-card small {
  color: #8e8e98;
  font-size: 12px;
}

.study-actions.deck-actions {
  justify-content: center;
}

.deck-rate {
  padding: 8px 14px;
  border: 1px solid var(--rate);
  border-radius: 7px;
  background: none;
  color: var(--rate);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.deck-rate:hover,
.deck-rate.current {
  background: var(--rate);
  color: #16161a;
}

.rate-red {
  --rate: #ff7b7b;
}

.rate-yellow {
  --rate: #eac23a;
}

.rate-green {
  --rate: #4fd884;
}
</style>
