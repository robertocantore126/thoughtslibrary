/**
 * Tile groups and what is studied with them: quizzes and flashcards.
 * The counterpart of r-node's groups, kept in the chart itself.
 */

export interface QuizQuestion {
  q: string
  /** Always four. */
  answers: string[]
  /** 0-based index of the right one. */
  correct: number
  explain?: string
  /** Ids of the tiles the question is about. */
  sourceNodeIds?: string[]
}

export interface QuizScore {
  last: number
  best: number
  attempts: number
}

export interface Quiz {
  id: string
  name?: string
  questions: QuizQuestion[]
  score?: QuizScore
  /** The answers of the last finished run, by question. */
  lastAnswers?: number[]
}

export type FlashcardRating = 'red' | 'yellow' | 'green'

export interface Flashcard {
  term: string
  definition: string
  topic?: string
  rating?: FlashcardRating
}

export interface FlashcardDeck {
  id: string
  name?: string
  cards: Flashcard[]
}

/** A block of chart cells, 1-based like the chart's coordinates. */
export interface CellArea {
  x: number
  y: number
  w: number
  h: number
}

/**
 * A group is a block of the grid, not a list of tiles: what is drawn is
 * exactly what belongs to it. A tile put into the block joins it, and one
 * dragged out leaves it.
 */
export interface TileGroup {
  id: string
  area: CellArea
  label?: string
  color: string
  quizzes?: Quiz[]
  flashcards?: FlashcardDeck[]
  /** Mark the tiles missed in the last quiz runs. */
  showQuizMistakes?: boolean
}
