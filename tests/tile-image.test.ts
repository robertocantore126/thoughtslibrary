import type { ChartItem } from '../src/types'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useStore } from '../src/store'

const dropped: ChartItem = { id: 'new', title: 'New name', creator: 'New author', coverURL: 'new.png' }
const full: ChartItem = { id: 'a', title: 'Mine', coverURL: 'old.png', notes: 'my note', rating: 5 }

beforeEach(() => setActivePinia(createPinia()))

function storeWith(item: ChartItem) {
  const store = useStore()
  store.addItem({ item, index: 0 })
  store.addItem({ item: { id: 'b', title: 'B', coverURL: 'b.png' }, index: 1 })
  return store
}

describe('dropping on a full tile', () => {
  it('changes the picture and nothing else, and can be undone', () => {
    const store = storeWith(full)
    store.addTileLink({ from: 'a', to: 'b' })
    store.chart.freeformNotes = { a: 'doc' }
    store.addLayerTile({ parentId: 'a', fromOffset: '0,0', direction: 's' })
    const before = store.chart
    store.addItem({ item: dropped, index: 0 })
    expect(store.chart.coordinates!['1,1']).toEqual({ ...full, coverURL: 'new.png' })
    expect(store.chart.items[0]).toEqual({ ...full, coverURL: 'new.png' })
    expect(store.chart.relatedLayers).toEqual(before.relatedLayers)
    expect(store.chart.links).toEqual(before.links)
    expect(store.chart.freeformNotes).toEqual({ a: 'doc' })
    store.undoChartChange()
    expect(store.chart.coordinates!['1,1']).toEqual(full)
  })

  it('puts the picture on a thought, whose cover is its icon', () => {
    const store = storeWith({ id: 'a', title: 'T', coverURL: '/thought_tile.svg', itemType: 'thought', notes: 'n' })
    store.addItem({ item: dropped, index: 0 })
    expect(store.chart.coordinates!['1,1']).toMatchObject({ title: 'T', notes: 'n', coverURL: '/thought_tile.svg', attachmentURL: 'new.png' })
  })

  it('still removes a tile with all it holds', () => {
    const store = storeWith(full)
    store.addLayerTile({ parentId: 'a', fromOffset: '0,0', direction: 's' })
    store.addItem({ item: null, index: 0 })
    expect(store.chart.coordinates!['1,1']).toBeUndefined()
    expect(store.chart.relatedLayers).toBeUndefined()
  })

  it('works the same in a layer, where a new tile also takes the name', () => {
    const store = storeWith(full)
    store.addLayerTile({ parentId: 'a', fromOffset: '0,0', direction: 's' })
    const at = { parentId: 'a', offset: '0,1' }
    store.setLayerTileItem({ ...at, item: dropped })
    const tile = store.chart.relatedLayers!.a['0,1']
    expect(tile).toMatchObject({ title: 'New name', creator: 'New author', coverURL: 'new.png' })
    expect(tile.id).not.toBe('new')
    store.setLayerTileItem({ ...at, item: { ...dropped, title: 'Other', coverURL: 'third.png' } })
    expect(store.chart.relatedLayers!.a['0,1']).toEqual({ ...tile, coverURL: 'third.png' })
  })

  it('is not overwritten by the copy of the picture that was there before', () => {
    const store = storeWith(full)
    store.addItem({ item: dropped, index: 0 })
    store.replaceItemAsset({ itemId: 'a', field: 'coverURL', from: 'old.png', url: 'local-old' })
    expect(store.chart.coordinates!['1,1'].coverURL).toBe('new.png')
    store.replaceItemAsset({ itemId: 'a', field: 'coverURL', from: 'new.png', url: 'local-new' })
    expect(store.chart.coordinates!['1,1'].coverURL).toBe('local-new')
  })
})
