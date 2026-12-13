import type { Chart } from '../types'
import type { CellArea, FlashcardDeck, Quiz, TileGroup } from './types'
import { normalizeDeck, RATINGS } from './flashcards'
import { asRecord, normalizeQuiz, QUIZ_ANSWER_COUNT, trimmed } from './quiz'

export const GROUP_COLORS = ['#5ddb8f', '#63ecff', '#7aa7ff', '#b17bff', '#ff8bd0', '#ff8f8f', '#ff9b3d', '#ffd95a', '#ffffff']

/** New groups walk through the colours, so that neighbours differ. */
export function nextGroupColor(groups: readonly TileGroup[] = []): string {
  return GROUP_COLORS.slice(0, -1).find(color => !groups.some(group => group.color === color))
    ?? GROUP_COLORS[groups.length % (GROUP_COLORS.length - 1)]
}

export function groupName(group: Pick<TileGroup, 'label'>): string {
  return group.label || 'Group'
}

/** Where the cells are on the chart, in its own pixels. */
export interface CellGrid {
  columns: { start: number, end: number }[]
  rows: { start: number, end: number }[]
}

/** The cells a drag from one point to another touches, or null between cells. */
export function areaBetween(grid: CellGrid, a: { x: number, y: number }, b: { x: number, y: number }): CellArea | null {
  const span = (cells: CellGrid['rows'], from: number, to: number) => {
    const first = cells.findIndex(cell => cell.end >= Math.min(from, to))
    const last = cells.findLastIndex(cell => cell.start <= Math.max(from, to))
    return first < 0 || last < first ? null : { at: first + 1, count: last - first + 1 }
  }
  const x = span(grid.columns, a.x, b.x)
  const y = span(grid.rows, a.y, b.y)
  return x && y && { x: x.at, y: y.at, w: x.count, h: y.count }
}

/** The part of an area that is on the chart: the grid may have been made smaller. */
export function clipArea(area: CellArea, size: { x: number, y: number }): CellArea | null {
  const w = Math.min(area.w, size.x - area.x + 1)
  const h = Math.min(area.h, size.y - area.y + 1)
  return w > 0 && h > 0 ? { ...area, w, h } : null
}

export function areaHas(area: CellArea, x: number, y: number): boolean {
  return x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h
}

/** The ids of the tiles in an area, in reading order. */
export function tileIdsIn(chart: Pick<Chart, 'coordinates' | 'size'>, area: CellArea): string[] {
  const clipped = clipArea(area, chart.size) ?? { ...area, w: 0, h: 0 }
  const ids: string[] = []
  for (let y = clipped.y; y < clipped.y + clipped.h; y++) {
    for (let x = clipped.x; x < clipped.x + clipped.w; x++) {
      const item = chart.coordinates?.[`${x},${y}`]
      if (item) {
        ids.push(item.id)
      }
    }
  }
  return ids
}

/**
 * Undo swaps a whole earlier chart in. The scores and ratings made since then
 * are not what is being undone, so they are carried over.
 */
export function keepStudyResults(groups: TileGroup[] | undefined, current: TileGroup[] | undefined): TileGroup[] | undefined {
  return groups?.map((group) => {
    const now = current?.find(other => other.id === group.id)
    if (!now) {
      return group
    }
    const newest = <T extends { id: string }>(list: T[] | undefined, from: T[] | undefined) =>
      list?.map(entry => from?.find(other => other.id === entry.id) ?? entry)
    const quizzes = newest(group.quizzes, now.quizzes)
    const flashcards = newest(group.flashcards, now.flashcards)
    return { ...group, ...(quizzes ? { quizzes } : {}), ...(flashcards ? { flashcards } : {}) }
  })
}

// --- groups out of a file ----------------------------------------------------

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0
}

function storedQuiz(value: unknown): Quiz | null {
  const raw = asRecord(value)
  const seed = normalizeQuiz(raw)
  const id = trimmed(raw?.id)
  if (!raw || !seed || !id) {
    return null
  }
  const score = asRecord(raw.score)
  const answers = raw.lastAnswers
  return {
    id,
    ...seed,
    ...(score && isCount(score.last) && isCount(score.best) && isCount(score.attempts)
      ? { score: { last: score.last, best: score.best, attempts: score.attempts } }
      : {}),
    ...(Array.isArray(answers) && answers.length === seed.questions.length && answers.every(answer => isCount(answer) && answer < QUIZ_ANSWER_COUNT)
      ? { lastAnswers: answers as number[] }
      : {}),
  }
}

function storedDeck(value: unknown): FlashcardDeck | null {
  const raw = asRecord(value)
  const seed = normalizeDeck(raw)
  const id = trimmed(raw?.id)
  if (!raw || !seed || !id) {
    return null
  }
  const cards = seed.cards.map((card, i) => {
    const rating = RATINGS.find(known => known === asRecord((raw.cards as unknown[])[i])?.rating)
    return rating ? { ...card, rating } : card
  })
  return { id, ...seed, cards }
}

/** Groups as a chart file or an older build may have left them. */
export function normalizeGroups(value: unknown): TileGroup[] {
  return (Array.isArray(value) ? value : []).flatMap((entry): TileGroup[] => {
    const raw = asRecord(entry)
    const area = asRecord(raw?.area)
    const id = trimmed(raw?.id)
    if (!raw || !area || !id || ![area.x, area.y, area.w, area.h].every(side => isCount(side) && side > 0)) {
      return []
    }
    const label = trimmed(raw.label)
    const color = trimmed(raw.color)
    const list = (from: unknown): unknown[] => Array.isArray(from) ? from : []
    const quizzes = list(raw.quizzes).map(storedQuiz).filter(quiz => quiz !== null)
    const flashcards = list(raw.flashcards).map(storedDeck).filter(deck => deck !== null)
    return [{
      id,
      area: { x: area.x, y: area.y, w: area.w, h: area.h } as CellArea,
      color: /^#[0-9a-f]{6}$/i.test(color) ? color : GROUP_COLORS[0],
      ...(label ? { label } : {}),
      ...(quizzes.length ? { quizzes } : {}),
      ...(flashcards.length ? { flashcards } : {}),
      ...(raw.showQuizMistakes === true ? { showQuizMistakes: true } : {}),
    }]
  })
}
