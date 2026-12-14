import type { Chart, ChartItem } from '../src/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useStore } from '../src/store'

const tile = (id: string): ChartItem => ({ id, title: id, coverURL: 'x' })

/** A chart drawn as text, one letter for each tile. */
function load(rows: string[], more: Partial<Chart> = {}) {
  const store = useStore()
  const coordinates = Object.fromEntries(rows.flatMap((row, y) =>
    [...row].flatMap((id, x) => id === '.' ? [] : [[`${x + 1},${y + 1}`, tile(id)]])))
  store.chart = { ...store.chart, size: { x: rows[0].length, y: rows.length }, coordinates, ...more }
  store.syncItemsFromCoordinates()
  // The list is one and the same for every store.
  store.chartUndoStack = []
  return store
}

function drawn(store = useStore()): string[] {
  const { x: width, y: height } = store.chart.size
  const items = store.chart.items.map(item => item?.id ?? '.')
  return Array.from({ length: height }, (_, y) => items.slice(y * width, (y + 1) * width).join(''))
}

beforeEach(() => setActivePinia(createPinia()))

describe('moving tiles together', () => {
  it('moves them into empty cells, also over their own', () => {
    const store = load(['ab.', 'cd.', '...'])
    store.moveTiles(['a', 'b', 'c', 'd'], { x: 1, y: 1 })
    expect(drawn()).toEqual(['...', '.ab', '.cd'])
  })

  it('puts the tiles in the way where the others were', () => {
    const store = load(['ab', 'cd', 'xy'])
    store.moveTiles(['a', 'b', 'c', 'd'], { x: 0, y: 1 })
    expect(drawn()).toEqual(['xy', 'ab', 'cd'])
  })

  it('never loses a tile, whatever is picked and wherever it goes', () => {
    const all = 'abcdefghijkl'
    for (let mask = 1; mask < 2 ** all.length; mask += 7) {
      const ids = [...all].filter((_, i) => mask & (1 << i))
      for (const [x, y] of [[1, 0], [-1, 1], [0, 2], [2, -1], [-2, 0]]) {
        const store = load(['abc.d', 'ef.gh', '.ijkl'])
        const allowed = store.canMoveTiles(ids, { x, y })
        store.moveTiles(ids, { x, y })
        expect(drawn().join('').replaceAll('.', '').split('').sort().join('')).toBe(all)
        expect(store.chartUndoStack).toHaveLength(allowed ? 1 : 0)
      }
    }
  })

  it('does nothing when a tile or its layer would leave the chart', () => {
    const store = load(['ab.', '...'], { relatedLayers: { b: { '0,1': tile('l') } } })
    store.moveTiles(['a', 'b'], { x: 2, y: 0 })
    store.moveTiles(['a', 'b'], { x: 0, y: 1 })
    store.moveTiles(['a', 'b'], { x: 0, y: 0 })
    expect(drawn()).toEqual(['ab.', '...'])
    expect(store.chartUndoStack).toHaveLength(0)
  })

  it('is one undo step, and the selection stays on its tile', () => {
    const store = load(['ab', 'xy'])
    store.selectTile({ x: 1, y: 2 })
    store.moveTiles(['a', 'b'], { x: 0, y: 1 })
    expect(store.activeTile?.item.id).toBe('x')
    store.undoChartChange()
    expect(drawn()).toEqual(['ab', 'xy'])
  })
})
