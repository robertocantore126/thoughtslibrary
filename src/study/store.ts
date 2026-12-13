import type { FreeformDoc } from '../freeform/types'
import type { OutlineMode } from './outline'
import type { FlashcardRating, TileGroup } from './types'
import { defineStore } from 'pinia'
import { v4 as uuidv4 } from 'uuid'
import { readDoc, settlePendingSave } from '../freeform/storage'
import { useStore } from '../store'
import { parseDeck } from './flashcards'
import { studyOutline, studyTiles } from './outline'
import { clearProgress } from './progress'
import { studyPrompt } from './prompts'
import { parseQuiz, scoredQuiz } from './quiz'

/** What is open on top of the chart, and the work behind the group menu. */

interface State {
  /** Where the group menu is, in screen pixels. */
  menu: { groupId: string, x: number, y: number } | null
  quiz: { groupId: string, quizId: string } | null
  deck: { groupId: string, deckId: string } | null
  /** Tiles pointed out on the chart for a moment. */
  shownTileIds: string[]
}

export interface Outcome {
  ok: boolean
  message: string
}

let showTimer: ReturnType<typeof setTimeout> | undefined

const plural = (count: number, thing: string) => `${count} ${thing}${count === 1 ? '' : 's'}`

/** The list without one entry, or undefined once it is empty. */
function without<T extends { id: string }>(list: T[] | undefined, id: string): T[] | undefined {
  const rest = list?.filter(entry => entry.id !== id)
  return rest?.length ? rest : undefined
}

export const useStudyStore = defineStore('study', {
  state: (): State => ({ menu: null, quiz: null, deck: null, shownTileIds: [] }),
  getters: {
    groupById: () => (id: string | undefined): TileGroup | undefined => useStore().chart.groups?.find(group => group.id === id),
  },
  actions: {
    openQuiz(groupId: string, quizId: string) {
      this.menu = null
      this.deck = null
      this.quiz = { groupId, quizId }
    },
    openDeck(groupId: string, deckId: string) {
      this.menu = null
      this.quiz = null
      this.deck = { groupId, deckId }
    },
    removeQuiz(groupId: string, quizId: string) {
      useStore().updateTileGroup(groupId, group => ({ ...group, quizzes: without(group.quizzes, quizId) }))
      clearProgress(quizId)
      if (this.quiz?.quizId === quizId) {
        this.quiz = null
      }
    },
    removeDeck(groupId: string, deckId: string) {
      useStore().updateTileGroup(groupId, group => ({ ...group, flashcards: without(group.flashcards, deckId) }))
      clearProgress(deckId)
      if (this.deck?.deckId === deckId) {
        this.deck = null
      }
    },
    scoreQuiz(groupId: string, quizId: string, answers: readonly number[]) {
      useStore().updateTileGroup(groupId, group => ({
        ...group,
        quizzes: group.quizzes?.map(quiz => quiz.id === quizId ? scoredQuiz(quiz, answers) : quiz),
      }), { undoable: false })
    },
    rateCard(groupId: string, deckId: string, index: number, rating: FlashcardRating) {
      useStore().updateTileGroup(groupId, group => ({
        ...group,
        flashcards: group.flashcards?.map(deck => deck.id === deckId
          ? { ...deck, cards: deck.cards.map((card, i) => i === index ? { ...card, rating } : card) }
          : deck),
      }), { undoable: false })
    },
    showMistakes(groupId: string, shown: boolean) {
      useStore().updateTileGroup(groupId, group => ({ ...group, showQuizMistakes: shown || undefined }), { undoable: false })
    },
    showTiles(ids: string[]) {
      clearTimeout(showTimer)
      this.shownTileIds = [...ids]
      showTimer = setTimeout(() => (this.shownTileIds = []), 2600)
    },

    /** Copies the group's text with the instructions for an AI. */
    async copyPrompt(groupId: string, mode: OutlineMode): Promise<Outcome> {
      // The note that is open may still have an edit on its way to storage.
      await settlePendingSave()
      const chart = useStore().chart
      const group = this.groupById(groupId)
      const tiles = group ? studyTiles(chart, group) : []
      if (!group || !tiles.length) {
        return { ok: false, message: 'There are no tiles in this group yet.' }
      }
      const boards = new Map<string, FreeformDoc>()
      let unread = 0
      await Promise.all(tiles.map(async (item) => {
        const docId = chart.freeformNotes?.[item.id]
        const result = docId ? await readDoc(docId) : null
        if (result?.kind === 'ok') {
          boards.set(item.id, result.doc)
        }
        else if (result) {
          unread++
        }
      }))
      try {
        await navigator.clipboard.writeText(studyPrompt(studyOutline(chart, group, boards, mode), mode))
      }
      catch (error) {
        console.error(error)
        return { ok: false, message: 'The browser did not let this page use the clipboard.' }
      }
      const copied = `Copied the text of ${plural(tiles.length, 'tile')} and ${plural(boards.size, 'freeform note')}.`
      const missing = unread ? ` ${plural(unread, 'freeform note')} could not be read and ${unread === 1 ? 'is' : 'are'} not in it.` : ''
      return { ok: !unread, message: `${copied}${missing} Paste it to an AI, copy its answer, then press +.` }
    },

    /** Adds a quiz or a deck, whichever the text holds. Says what it was, or null. */
    addFromText(groupId: string, text: string): string | null {
      const quiz = parseQuiz(text)
      if (quiz) {
        useStore().updateTileGroup(groupId, group => ({ ...group, quizzes: [...group.quizzes ?? [], { id: uuidv4(), ...quiz }] }))
        return `Added a quiz with ${plural(quiz.questions.length, 'question')}.`
      }
      const deck = parseDeck(text)
      if (deck) {
        useStore().updateTileGroup(groupId, group => ({ ...group, flashcards: [...group.flashcards ?? [], { id: uuidv4(), ...deck }] }))
        return `Added ${plural(deck.cards.length, 'flashcard')}.`
      }
      return null
    },
    async addFromClipboard(groupId: string): Promise<Outcome> {
      let text: string
      try {
        text = await navigator.clipboard.readText()
      }
      catch {
        return { ok: false, message: 'The browser did not let this page read the clipboard. Press Ctrl+V instead.' }
      }
      const added = this.addFromText(groupId, text)
      return added
        ? { ok: true, message: added }
        : { ok: false, message: 'The clipboard does not hold a quiz or flashcards. Copy the whole answer of the AI and try again.' }
    },
  },
})
