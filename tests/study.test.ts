import type { FreeformDoc, FreeformItem } from '../src/freeform/types'
import type { TileGroup } from '../src/study/types'
import type { Chart, ChartItem } from '../src/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDoc } from '../src/freeform/ops'
import { useStore } from '../src/store'
import { deckRunOrder, parseDeck } from '../src/study/flashcards'
import { areaBetween, clipArea, normalizeGroups, tileIdsIn } from '../src/study/groups'
import { boardTexts, studyOutline, studyTiles } from '../src/study/outline'
import { validDeckProgress, validQuizProgress } from '../src/study/progress'
import { FLASHCARDS_PROMPT, QUIZ_PROMPT } from '../src/study/prompts'
import { parseQuiz, quizAnswerOrder, quizHasMistakes, quizMistakeIds, scoredQuiz } from '../src/study/quiz'

const tile = (id: string, more: Partial<ChartItem> = {}): ChartItem => ({ id, title: id.toUpperCase(), coverURL: 'x', ...more })

function chartOf(coordinates: Record<string, ChartItem>, more: Partial<Chart> = {}): Chart {
  return { ...useStore().chart, size: { x: 4, y: 4 }, coordinates, ...more }
}

const group = (more: Partial<TileGroup> = {}): TileGroup => ({ id: 'g', area: { x: 1, y: 1, w: 2, h: 2 }, color: '#5ddb8f', ...more })
const item = (id: string, text: string, more: Partial<FreeformItem> = {}): FreeformItem => ({ id, kind: 'shape', x: 0, y: 0, runs: text ? [{ text }] : [], ...more })
const board = (items: FreeformItem[], arrows: FreeformDoc['arrows'] = []): FreeformDoc => ({ ...createDoc('doc'), items, arrows })

const question = (more = {}) => ({ q: 'Why?', answers: ['a', 'b', 'c', 'd'], correct: 2, ...more })
const quizJson = (questions: unknown[], app = 'thoughtslibrary') => JSON.stringify({ app, kind: 'quiz', name: 'Q', questions })

beforeEach(() => setActivePinia(createPinia()))

describe('what an AI sends back', () => {
  it('reads the very format each prompt asks for', () => {
    const example = (prompt: string) => prompt.slice(prompt.indexOf('Format:\n') + 8, prompt.lastIndexOf('}') + 1)
    expect(parseQuiz(example(QUIZ_PROMPT))?.questions).toHaveLength(1)
    expect(parseDeck(example(FLASHCARDS_PROMPT))?.cards).toHaveLength(1)
  })

  it('takes a fenced answer, and one made for r-node', () => {
    expect(parseQuiz(`Here you go:\n\`\`\`json\n${quizJson([question()])}\n\`\`\`\nEnjoy!`)?.name).toBe('Q')
    expect(parseQuiz(quizJson([question()], 'r-node'))).not.toBeNull()
  })

  it('refuses a quiz with one bad question, and anything that is not one', () => {
    expect(parseQuiz(quizJson([question(), question({ answers: ['a', 'b'] })]))).toBeNull()
    expect(parseQuiz(quizJson([question({ correct: 4 })]))).toBeNull()
    expect(parseQuiz(quizJson([]))).toBeNull()
    expect(parseQuiz('hello')).toBeNull()
    expect(parseQuiz(quizJson([question()], 'other'))).toBeNull()
    expect(parseDeck(quizJson([question()]))).toBeNull()
    expect(parseDeck(JSON.stringify({ app: 'thoughtslibrary', kind: 'flashcards', cards: [{ term: 'a' }] }))).toBeNull()
  })

  it('keeps a quiz whose sources make no sense', () => {
    expect(parseQuiz(quizJson([question({ sourceNodeIds: 'nope' })]))?.questions[0]).not.toHaveProperty('sourceNodeIds')
  })
})

describe('runs', () => {
  const quiz = { id: 'q', questions: [question({ sourceNodeIds: ['a'] }), question({ sourceNodeIds: ['gone'] }), question({ sourceNodeIds: ['b'] })] }

  it('shuffles the answers the same way for the same run', () => {
    expect(quizAnswerOrder(5, 1)).toEqual(quizAnswerOrder(5, 1))
    expect([...quizAnswerOrder(5, 1)].sort()).toEqual([0, 1, 2, 3])
    const first = new Set(Array.from({ length: 40 }, (_, seed) => quizAnswerOrder(seed, 0)[0]))
    expect(first.size).toBe(4)
  })

  it('scores a run and keeps the best', () => {
    const once = scoredQuiz(quiz, [2, 2, 0])
    expect(once.score).toEqual({ last: 2, best: 2, attempts: 1 })
    expect(quizHasMistakes(once)).toBe(true)
    const twice = scoredQuiz(once, [0, 0, 0])
    expect(twice.score).toEqual({ last: 0, best: 2, attempts: 2 })
    expect(quizHasMistakes(scoredQuiz(quiz, [2, 2, 2]))).toBe(false)
  })

  it('marks the tiles missed, or the whole group for a question without one', () => {
    const inGroup = new Set(['a', 'b'])
    expect([...quizMistakeIds([scoredQuiz(quiz, [0, 2, 2])], inGroup)]).toEqual(['a'])
    expect([...quizMistakeIds([scoredQuiz(quiz, [2, 0, 2])], inGroup)]).toEqual(['a', 'b'])
    expect(quizMistakeIds([quiz], inGroup).size).toBe(0)
  })

  it('goes through the cards you do not know first', () => {
    const cards = ['green', undefined, 'red', 'yellow', 'red'].map(rating => ({ term: 't', definition: 'd', rating }))
    expect(deckRunOrder({ id: 'd', cards } as never, true)).toEqual([2, 4, 1, 3, 0])
  })

  it('resumes only what still fits', () => {
    expect(validQuizProgress({ index: 1, answers: [0], seed: 3 }, 3)).toEqual({ index: 1, answers: [0], seed: 3 })
    expect(validQuizProgress({ index: 2, answers: [0], seed: 3 }, 3)).toBeNull()
    expect(validQuizProgress({ index: 1, answers: [0], seed: 3 }, 1)).toBeNull()
    expect(validDeckProgress({ order: [1, 0], position: 1 }, 2)).not.toBeNull()
    expect(validDeckProgress({ order: [1, 1], position: 1 }, 2)).toBeNull()
  })
})

describe('the block of cells', () => {
  const grid = { columns: [{ start: 10, end: 110 }, { start: 120, end: 220 }], rows: [{ start: 10, end: 110 }, { start: 130, end: 230 }] }

  it('takes the cells a drag touches, in any direction', () => {
    expect(areaBetween(grid, { x: 200, y: 140 }, { x: 50, y: 50 })).toEqual({ x: 1, y: 1, w: 2, h: 2 })
    expect(areaBetween(grid, { x: 150, y: 150 }, { x: 900, y: 900 })).toEqual({ x: 2, y: 2, w: 1, h: 1 })
    expect(areaBetween(grid, { x: 112, y: 50 }, { x: 118, y: 50 })).toBeNull()
    expect(areaBetween(grid, { x: 300, y: 50 }, { x: 400, y: 50 })).toBeNull()
  })

  it('holds whatever tiles are in it, on the part of it that is on the chart', () => {
    const chart = chartOf({ '1,1': tile('a'), '2,2': tile('b'), '3,1': tile('c') })
    expect(tileIdsIn(chart, { x: 1, y: 1, w: 2, h: 2 })).toEqual(['a', 'b'])
    expect(clipArea({ x: 3, y: 3, w: 9, h: 9 }, { x: 4, y: 4 })).toEqual({ x: 3, y: 3, w: 2, h: 2 })
    expect(clipArea({ x: 5, y: 1, w: 1, h: 1 }, { x: 4, y: 4 })).toBeNull()
  })
})

describe('the text of a group', () => {
  const doc = board([
    item('low', 'second', { y: 50 }),
    item('top', 'first', { y: 0 }),
    item('child', 'under first', { treeParentId: 'top' }),
    item('pic', '', { y: 10 }),
    item('box', 'a box', { kind: 'container', y: 90 }),
    item('in', 'in the box', { containerId: 'box', y: 95 }),
  ], [
    { id: 'r', from: { itemId: 'low' }, to: { itemId: 'top' }, label: 'because' },
    { id: 's', from: { itemId: 'low' }, to: { itemId: 'pic' } },
  ])

  it('reads a board from top to bottom, with what hangs from each text', () => {
    expect(boardTexts(doc)).toEqual([
      { text: 'first', depth: 0 },
      { text: 'under first', depth: 1 },
      { text: 'second', depth: 0 },
      { text: 'a box', depth: 0 },
      { text: 'in the box', depth: 1 },
    ])
  })

  it('loses no text of a board tied in a circle', () => {
    expect(boardTexts(board([item('a', 'A', { treeParentId: 'b' }), item('b', 'B', { treeParentId: 'a' })]))).toHaveLength(2)
  })

  it('copies every tile with its notes, its board, its arrows and its layer', () => {
    const chart = chartOf(
      { '1,1': tile('a', { creator: 'Someone', notes: 'a "note"\nof two lines' }), '2,1': tile('b'), '4,4': tile('out', { notes: 'not in the group' }) },
      { relatedLayers: { a: { '1,0': tile('kid', { notes: 'kid note' }) } }, links: [{ from: 'a', to: 'b' }, { from: 'a', to: 'out' }] },
    )
    const boards = new Map([['a', doc], ['kid', board([item('k', 'kid board')])]])
    expect(studyTiles(chart, group()).map(entry => entry.id)).toEqual(['a', 'kid', 'b'])
    expect(studyOutline(chart, group({ label: 'Names' }), boards, 'quiz').split('\n')).toEqual([
      '[group] "Names"',
      '[topic "a"] "A — Someone"',
      '  [note] "a \\"note\\"\\nof two lines"',
      '  [freeform] "first"',
      '    [freeform] "under first"',
      '  [freeform] "second"',
      '  [freeform] "a box"',
      '    [freeform] "in the box"',
      '  [arrow] "second → first: because"',
      '  [arrow] "A → B"',
      '  [topic "kid"] "KID"',
      '    [note] "kid note"',
      '    [freeform] "kid board"',
      '[topic "b"] "B"',
    ])
    expect(studyOutline(chart, group(), boards, 'flashcards')).toContain('  (note) a "note"\n  (note) of two lines\n  (freeform) first')
  })
})

describe('groups in the chart', () => {
  const area = { x: 1, y: 1, w: 2, h: 1 }
  const quiz = { id: 'q', questions: [question()] }

  it('are undone like any other change, without losing the results since', () => {
    const store = useStore()
    const id = store.addTileGroup(area)
    store.updateTileGroup(id, current => ({ ...current, quizzes: [quiz] }))
    store.updateTileGroup(id, current => ({ ...current, color: '#ffffff' }))
    store.updateTileGroup(id, current => ({ ...current, quizzes: current.quizzes!.map(entry => scoredQuiz(entry, [2])) }), { undoable: false })
    store.undoChartChange()
    expect(store.chart.groups![0].color).not.toBe('#ffffff')
    expect(store.chart.groups![0].quizzes![0].score?.attempts).toBe(1)
    store.undoChartChange()
    expect(store.chart.groups![0].quizzes).toBeUndefined()
    store.undoChartChange()
    expect(store.chart.groups).toBeUndefined()
  })

  it('leave no trace once the last is gone, and come back with undo', () => {
    const store = useStore()
    const id = store.addTileGroup(area)
    store.removeTileGroup(id)
    expect(store.chart).not.toHaveProperty('groups')
    store.undoChartChange()
    expect(store.chart.groups).toHaveLength(1)
  })

  it('get different colours', () => {
    const store = useStore()
    store.addTileGroup(area)
    store.addTileGroup(area)
    expect(new Set(store.chart.groups!.map(entry => entry.color)).size).toBe(2)
  })

  it('survive a save and a load whole, and a damaged file in part', () => {
    const full = group({
      label: 'Names',
      showQuizMistakes: true,
      quizzes: [scoredQuiz({ ...quiz, name: 'One' }, [0])],
      flashcards: [{ id: 'd', cards: [{ term: 't', definition: 'd', topic: 'x', rating: 'red' }, { term: 'u', definition: 'e' }] }],
    })
    expect(normalizeGroups(JSON.parse(JSON.stringify([full])))).toEqual([full])
    expect(normalizeGroups('x')).toEqual([])
    expect(normalizeGroups([null, { id: 'a' }, { ...full, area: { x: 0, y: 1, w: 1, h: 1 } }])).toEqual([])
    expect(normalizeGroups([{ ...full, color: 'url(x)', quizzes: [{ id: 'q', questions: [] }], flashcards: 3 }])[0])
      .toEqual({ id: 'g', area: full.area, label: 'Names', color: '#5ddb8f', showQuizMistakes: true })
    const store = useStore()
    store.setEntireChart({ ...store.chart, groups: [full] })
    expect(store.chart.groups).toEqual([full])
  })
})
