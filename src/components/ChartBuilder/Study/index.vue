<script setup lang="ts">
import { computed } from 'vue'
import { useStudyStore } from '../../../study/store'
import FlashcardWindow from './FlashcardWindow.vue'
import GroupMenu from './GroupMenu.vue'
import QuizWindow from './QuizWindow.vue'

const study = useStudyStore()

// A window without its group (undone, or another chart opened) is not drawn.
const quizGroup = computed(() => study.groupById(study.quiz?.groupId))
const deckGroup = computed(() => study.groupById(study.deck?.groupId))
</script>

<template>
  <GroupMenu />
  <QuizWindow v-if="study.quiz && quizGroup" :key="study.quiz.quizId" :group="quizGroup" :quiz-id="study.quiz.quizId" />
  <FlashcardWindow v-if="study.deck && deckGroup" :key="study.deck.deckId" :group="deckGroup" :deck-id="study.deck.deckId" />
</template>

<style>
.study-window {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #1c1c1e;
  border: 1px solid #4b4b53;
  border-radius: 12px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.7);
  color: #dcdce2;
  outline: none;
}

.study-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 10px 10px 16px;
  border-bottom: 1px solid #36363c;
  user-select: none;
}

.study-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: var(--accent);
  font-size: 14px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.study-count,
.study-note {
  color: #9a9aa4;
  font-size: 12px;
}

.study-body {
  padding: 18px;
  overflow-y: auto;
}

.study-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}

.study-quiet,
.study-primary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 11px;
  border: 1px solid #45454c;
  border-radius: 7px;
  background: none;
  color: #dcdce2;
  font-size: 13px;
  cursor: pointer;
}

.study-quiet:hover {
  background: #34343a;
}

.study-primary {
  border-color: var(--accent);
  background: var(--accent);
  color: #1c1c1e;
  font-weight: 700;
}

.study-result {
  text-align: center;
}

.study-result p {
  margin: 4px 0;
}

.study-result .study-score {
  color: #ffffff;
  font-size: 44px;
  font-weight: 700;
}
</style>
