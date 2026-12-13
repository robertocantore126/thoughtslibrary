/**
 * Where an unfinished run stopped, so that a window closed halfway reopens on
 * the same card. A convenience of this browser and not part of the chart: no
 * undo step, and an entry that no longer fits is ignored.
 */

const PREFIX = 'thoughtslibrary-study:'

export function loadProgress(id: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + id) ?? 'null')
  }
  catch {
    return null
  }
}

export function saveProgress(id: string, value: QuizProgress | DeckProgress) {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify(value))
  }
  catch {
    // Full storage only costs the remembered place.
  }
}

export function clearProgress(id: string) {
  localStorage.removeItem(PREFIX + id)
}

function isIndex(value: unknown, length: number): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < length
}

export interface DeckProgress {
  order: number[]
  position: number
  redFirst: boolean
}

export function validDeckProgress(value: unknown, cards: number): DeckProgress | null {
  const saved = value as Partial<DeckProgress> | null
  if (!saved || !Array.isArray(saved.order) || saved.order.length !== cards || new Set(saved.order).size !== cards
    || !saved.order.every(i => isIndex(i, cards)) || !isIndex(saved.position, cards)) {
    return null
  }
  return { order: saved.order, position: saved.position, redFirst: !!saved.redFirst }
}

export interface QuizProgress {
  index: number
  answers: number[]
  seed: number
}

export function validQuizProgress(value: unknown, questions: number): QuizProgress | null {
  const saved = value as Partial<QuizProgress> | null
  if (!saved || !Array.isArray(saved.answers) || !isIndex(saved.index, questions) || !Number.isInteger(saved.seed)
    || saved.answers.length < saved.index || saved.answers.length > saved.index + 1
    || !saved.answers.every(answer => isIndex(answer, 4))) {
    return null
  }
  return { index: saved.index, answers: saved.answers, seed: saved.seed as number }
}
