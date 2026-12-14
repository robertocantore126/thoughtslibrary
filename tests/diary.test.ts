import type { ChartItem } from '../src/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { formatStamp, laterStamp, tilePicture, writeDiaryPage, writtenText } from '../src/helpers/iconTiles'
import { useStore } from '../src/store'

beforeEach(() => setActivePinia(createPinia()))

const morning = new Date('2026-12-13T08:00:00Z')
const evening = new Date('2026-12-13T20:30:00Z')
const diary: ChartItem = { id: 'd', title: 'Diary', coverURL: '', itemType: 'diary' }

describe('a diary page', () => {
  it('is dated by its first word and remembers the last', () => {
    const [page] = writeDiaryPage(writeDiaryPage([], 0, 'a', morning), 0, 'ab', evening)
    expect(page).toEqual({ text: 'ab', startedAt: morning.toISOString(), editedAt: evening.toISOString() })
    expect(laterStamp(page)).not.toBeNull()
    expect(laterStamp(writeDiaryPage([], 0, 'a', morning)[0])).toBeNull()
  })

  it('keeps its place when pages before it are blank, and is blank again once emptied', () => {
    const pages = writeDiaryPage([], 3, 'x', morning)
    expect(pages.map(page => page.text)).toEqual(['', '', '', 'x'])
    expect(writeDiaryPage(pages, 3, '', evening)).toEqual([])
  })

  it('does not count looking at a page as writing', () => {
    const pages = writeDiaryPage([], 0, 'a', morning)
    expect(writeDiaryPage(pages, 0, 'a', evening)).toEqual(pages)
  })
})

describe('a diary on a tile', () => {
  it('opens on a click, is written on and reads out with its dates', () => {
    const store = useStore()
    store.addItem({ item: diary, index: 0 })
    store.selectTile({ x: 1, y: 1 })
    expect(store.notesPopupVisible).toBe(true)
    store.writeActiveDiaryPage(1, 'hello')
    const item = store.chart.coordinates!['1,1']
    expect(writtenText(item)).toBe(`### ${formatStamp(item.diary![1].startedAt!)}\n\nhello`)
    expect(store.chart.items[0]).toEqual(item)
  })

  it('shows the picture dropped on it and keeps its pages', () => {
    const store = useStore()
    store.addItem({ item: diary, index: 0 })
    expect(tilePicture(store.chart.coordinates!['1,1'])).toBe('/diary_tile.svg')
    store.selectTile({ x: 1, y: 1 })
    store.writeActiveDiaryPage(0, 'hello')
    store.addItem({ item: { id: 'n', title: 'N', coverURL: 'new.png' }, index: 0 })
    expect(tilePicture(store.chart.coordinates!['1,1'])).toBe('new.png')
    expect(store.chart.coordinates!['1,1'].diary![0].text).toBe('hello')
    store.setActiveTileAttachment('')
    expect(tilePicture(store.chart.coordinates!['1,1'])).toBe('/diary_tile.svg')
  })
})

it('keeps what was written since when a move is undone', () => {
  const store = useStore()
  store.addItem({ item: diary, index: 0 })
  store.addItem({ item: { id: 'b', title: 'B', coverURL: 'b.png' }, index: 1 })
  store.moveItem({ oldIndex: 0, newIndex: 2 })
  store.selectTile({ x: 3, y: 1 })
  store.writeActiveDiaryPage(0, 'hello')
  store.selectTile({ x: 2, y: 1 })
  store.setActiveTileNote('note')
  store.undoChartChange()
  expect(store.chart.coordinates!['1,1'].diary![0].text).toBe('hello')
  expect(store.chart.coordinates!['2,1'].notes).toBe('note')
  expect(store.chart.items[0]!.diary![0].text).toBe('hello')
})
