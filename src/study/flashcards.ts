import type { Flashcard, FlashcardDeck, FlashcardRating } from './types'
import { asRecord, readStudyJson, studyPayload, trimmed } from './quiz'

/** Flashcards as an AI returns them, with the same all-or-nothing rule as a quiz. */

export interface DeckSeed {
  name?: string
  cards: Flashcard[]
}

export const RATINGS: FlashcardRating[] = ['red', 'yellow', 'green']

/** What you don't know first. An unrated card comes before a half-known one. */
const CRITICALITY: Record<FlashcardRating | 'none', number> = { red: 0, none: 1, yellow: 2, green: 3 }

function normalizeCard(value: unknown): Flashcard | null {
  const raw = asRecord(value)
  const term = trimmed(raw?.term)
  const definition = trimmed(raw?.definition)
  if (!term || !definition) {
    return null
  }
  const topic = trimmed(raw?.topic)
  return { term, definition, ...(topic ? { topic } : {}) }
}

/** Ratings are the user's, so they are never taken from a payload here. */
export function normalizeDeck(value: unknown): DeckSeed | null {
  const payload = asRecord(value)
  if (!payload || !Array.isArray(payload.cards) || !payload.cards.length) {
    return null
  }
  const cards = payload.cards.map(normalizeCard)
  if (cards.includes(null)) {
    return null
  }
  const name = trimmed(payload.name)
  return { ...(name ? { name } : {}), cards: cards as Flashcard[] }
}

export function parseDeck(text: string): DeckSeed | null {
  return normalizeDeck(studyPayload(readStudyJson(text), 'flashcards'))
}

/** Card indices for one run: the deck's order, or red, unrated, yellow, green. */
export function deckRunOrder(deck: FlashcardDeck, redFirst: boolean): number[] {
  const order = deck.cards.map((_, i) => i)
  const rank = (i: number) => CRITICALITY[deck.cards[i].rating ?? 'none']
  return redFirst ? order.sort((a, b) => rank(a) - rank(b) || a - b) : order
}

export function deckCounts(deck: FlashcardDeck): Record<FlashcardRating | 'none', number> {
  const counts = { red: 0, yellow: 0, green: 0, none: 0 }
  for (const card of deck.cards) {
    counts[card.rating ?? 'none']++
  }
  return counts
}
