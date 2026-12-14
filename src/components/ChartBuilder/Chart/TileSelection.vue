<script setup lang="ts">
import type { Box } from '../../../composables/useCellGrid'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { styleOf, useCellGrid } from '../../../composables/useCellGrid'
import { onChartScrollbar } from '../../../composables/useChartPan'
import { followMouse } from '../../../helpers/followMouse'
import { useStore } from '../../../store'

/**
 * Several tiles at once: Alt+drag picks every tile the rectangle touches,
 * Alt+click adds or takes away one, and dragging any of them moves them all.
 */

const store = useStore()

const root = ref<HTMLElement | null>(null)
const { grid, measure, pointOf } = useCellGrid(root)

/** By id, so that the tiles stay picked wherever a move or an undo puts them. */
const pickedIds = ref<ReadonlySet<string>>(new Set())
const marquee = ref<Box | null>(null)
const move = ref<{
  /** How far the mouse has gone, in chart pixels. */
  offset: { x: number, y: number }
  /** How far the tiles would go, in cells. */
  by: { x: number, y: number }
  allowed: boolean
  pictures: Map<string, string>
} | null>(null)

interface PlacedTile { id: string, x: number, y: number, box: Box }

/** The cover of a tile in a cell: square, whatever its title adds below. */
function boxAt(x: number, y: number): Box | null {
  const column = grid.value.columns[x - 1]
  const row = grid.value.rows[y - 1]
  return column && row
    ? { left: column.start, top: row.start, width: column.end - column.start, height: column.end - column.start }
    : null
}

const tiles = computed<PlacedTile[]>(() => Object.entries(store.chart.coordinates ?? {}).flatMap(([key, item]) => {
  const [x, y] = key.split(',').map(Number)
  const box = boxAt(x, y)
  return box ? [{ id: item.id, x, y, box }] : []
}))

const picked = computed(() => tiles.value.filter(tile => pickedIds.value.has(tile.id)))

const targets = computed(() => {
  const by = move.value?.by
  return by
    ? picked.value.flatMap(({ id, x, y }) => {
        const box = boxAt(x + by.x, y + by.y)
        return box ? [{ id, box }] : []
      })
    : []
})

const ghosts = computed(() => {
  const { offset, pictures } = move.value ?? {}
  return offset
    ? picked.value.map(({ id, box }) => ({
        id,
        url: pictures?.get(id),
        box: { ...box, left: box.left + offset.x, top: box.top + offset.y },
      }))
    : []
})

// --- picking ----------------------------------------------------------------

let stop: (() => void) | null = null

/** Ctrl+Z after this is about the chart, not the text field left behind. */
function leaveTextField() {
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body) {
    active.blur()
  }
}

function toggle(id: string) {
  const ids = new Set(pickedIds.value)
  if (!ids.delete(id)) {
    ids.add(id)
  }
  pickedIds.value = ids
}

function drawMarquee(event: MouseEvent, tileId: string | undefined) {
  const from = pointOf(event)
  const before = pickedIds.value
  stop = followMouse(event, {
    move(at) {
      const to = pointOf(at)
      const box = {
        left: Math.min(from.x, to.x),
        top: Math.min(from.y, to.y),
        width: Math.abs(to.x - from.x),
        height: Math.abs(to.y - from.y),
      }
      marquee.value = box
      pickedIds.value = new Set(tiles.value
        .filter(tile => tile.box.left <= box.left + box.width && tile.box.left + tile.box.width >= box.left
          && tile.box.top <= box.top + box.height && tile.box.top + tile.box.height >= box.top)
        .map(tile => tile.id))
    },
    drop() {
      marquee.value = null
    },
    click() {
      if (tileId) {
        toggle(tileId)
      }
      return true
    },
    clear() {
      // Still there: given up, not let go.
      if (marquee.value) {
        marquee.value = null
        pickedIds.value = before
      }
    },
  })
}

// --- moving -----------------------------------------------------------------

function nearest(cells: { start: number }[], at: number): number {
  return cells.reduce((best, cell, i) => Math.abs(cell.start - at) < Math.abs(cells[best].start - at) ? i : best, 0) + 1
}

function dragPicked(event: MouseEvent, grabbedId: string) {
  const from = pointOf(event)
  const grabbed = picked.value.find(tile => tile.id === grabbedId)!
  const xs = picked.value.map(tile => tile.x)
  const ys = picked.value.map(tile => tile.y)
  // As far as they can go together: at the edge of the chart they all stop.
  const within = (by: number, cells: number[], size: number) =>
    Math.max(1 - Math.min(...cells), Math.min(size - Math.max(...cells), by))
  const ids = picked.value.map(tile => tile.id)
  const pictures = new Map(Array.from(
    root.value!.parentElement!.querySelectorAll<HTMLElement>('.cover-frame[data-item-id]'),
    cover => [cover.dataset.itemId!, cover.querySelector<HTMLImageElement>('.item-img')?.src ?? ''],
  ))

  stop = followMouse(event, {
    move(at) {
      if (!move.value) {
        // Both are drawn inside their tile and would hang over the move.
        store.closeNotesPopup()
        store.closeFreeformNote()
      }
      const to = pointOf(at)
      const offset = { x: to.x - from.x, y: to.y - from.y }
      const by = {
        x: within(nearest(grid.value.columns, grabbed.box.left + offset.x) - grabbed.x, xs, store.chart.size.x),
        y: within(nearest(grid.value.rows, grabbed.box.top + offset.y) - grabbed.y, ys, store.chart.size.y),
      }
      move.value = { offset, by, allowed: store.canMoveTiles(ids, by), pictures }
    },
    drop() {
      if (move.value) {
        store.moveTiles(ids, move.value.by)
      }
    },
    click() {
      if (event.altKey) {
        toggle(grabbedId)
        return true
      }
      // A plain click is the tile's own, as ever.
      pickedIds.value = new Set()
      return false
    },
    clear() {
      move.value = null
    },
  })
}

// --- the mouse and the keyboard ---------------------------------------------

function onMousedown(event: MouseEvent) {
  const target = event.target as Element
  // Ctrl+drag makes a group and Shift+drag an arrow.
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey
    || !target.closest('.chart-viewport')
    || target.closest('.ff-board, .ff-menu, .notes-popup, .tile-groups, button, input, textarea')
    || onChartScrollbar(event)) {
    return
  }
  stop?.()
  measure()
  const tileId = target.closest<HTMLElement>('.cover-frame[data-item-id]')?.dataset.itemId
  if (tileId && pickedIds.value.has(tileId)) {
    leaveTextField()
    dragPicked(event, tileId)
  }
  else if (event.altKey) {
    leaveTextField()
    drawMarquee(event, tileId)
  }
  else {
    pickedIds.value = new Set()
  }
}

let altUsed = false

function onMousedownWithAlt(event: MouseEvent) {
  altUsed = event.altKey
  onMousedown(event)
}

function onKeyup(event: KeyboardEvent) {
  // Alt let go on its own would put the keyboard in the browser's menu.
  if (event.key === 'Alt' && altUsed) {
    altUsed = false
    event.preventDefault()
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && !event.defaultPrevented && pickedIds.value.size) {
    pickedIds.value = new Set()
  }
}

onMounted(() => {
  window.addEventListener('mousedown', onMousedownWithAlt, true)
  window.addEventListener('keyup', onKeyup, true)
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  stop?.()
  window.removeEventListener('mousedown', onMousedownWithAlt, true)
  window.removeEventListener('keyup', onKeyup, true)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="root" class="tile-selection" data-html2canvas-ignore>
    <div v-for="{ id, box } in picked" :key="id" class="tile-picked" :class="{ 'tile-leaving': move }" :style="styleOf(box)" />
    <div
      v-for="{ id, box } in targets"
      :key="`to-${id}`"
      class="tile-target"
      :class="{ 'tile-target-refused': !move?.allowed }"
      :style="styleOf(box)"
    />
    <div v-for="{ id, url, box } in ghosts" :key="`ghost-${id}`" class="tile-ghost" :style="styleOf(box)">
      <img v-if="url" :src="url" alt="">
    </div>
    <div v-if="marquee" class="tile-marquee" :style="styleOf(marquee)" />
  </div>
</template>

<style scoped>
.tile-selection {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 6;
  /* Only drawn: the tiles underneath take the mouse. */
  pointer-events: none;
}

.tile-selection > div {
  position: absolute;
  box-sizing: border-box;
}

.tile-picked {
  border: 3px solid #4da3ff;
  background: rgba(77, 163, 255, 0.22);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6);
}

.tile-picked.tile-leaving {
  border-style: dashed;
  background: rgba(0, 0, 0, 0.6);
}

.tile-target {
  border: 3px solid #5ddb8f;
  background: rgba(93, 219, 143, 0.25);
}

.tile-target-refused {
  border-color: #ff5c5c;
  background: rgba(255, 92, 92, 0.3);
}

.tile-ghost {
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.8;
}

.tile-ghost img {
  max-width: 100%;
  max-height: 100%;
}

.tile-marquee {
  border: 1px solid #4da3ff;
  background: rgba(77, 163, 255, 0.15);
}
</style>
