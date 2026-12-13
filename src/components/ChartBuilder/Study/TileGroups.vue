<script setup lang="ts">
import type { CellGrid } from '../../../study/groups'
import type { CellArea, TileGroup } from '../../../study/types'
import { BIconCardText } from 'bootstrap-icons-vue'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { cssZoomOf } from '../../../composables/useChartZoom'
import { useStore } from '../../../store'
import { areaBetween, areaHas, clipArea, groupName, tileIdsIn } from '../../../study/groups'
import { studyTiles } from '../../../study/outline'
import { quizMistakeIds } from '../../../study/quiz'
import { useStudyStore } from '../../../study/store'

/**
 * The groups drawn on the grid, and the gestures that make them: Ctrl+drag
 * draws one, dragging a corner changes one, a right click opens its menu.
 * Like the arrows between tiles they are for the screen, not for the picture.
 */

const store = useStore()
const study = useStudyStore()

const DRAG_THRESHOLD = 5

const root = ref<HTMLElement | null>(null)
const grid = ref<CellGrid>({ columns: [], rows: [] })

// --- where the cells are ----------------------------------------------------

function measure() {
  const chart = root.value?.parentElement
  if (!chart) {
    return
  }
  const scale = cssZoomOf(chart)
  const origin = chart.getBoundingClientRect()
  const rows = Array.from(chart.querySelectorAll('.item-row'))
  grid.value = {
    columns: Array.from(rows[0]?.children ?? [], (cell) => {
      const { left, right } = cell.getBoundingClientRect()
      return { start: (left - origin.left) / scale, end: (right - origin.left) / scale }
    }),
    rows: rows.map((row) => {
      const { top, bottom } = row.getBoundingClientRect()
      return { start: (top - origin.top) / scale, end: (bottom - origin.top) / scale }
    }),
  }
}

/** Half the gap between tiles, so that two groups side by side can touch. */
const margin = computed(() => {
  const gaps = [grid.value.columns, grid.value.rows].flatMap(cells => cells.length > 1 ? [cells[1].start - cells[0].end] : [])
  return Math.max(3, Math.min(10, ...gaps.map(gap => gap / 2)))
})

interface Box { left: number, top: number, width: number, height: number }

function boxOf(area: CellArea): Box | null {
  const { columns, rows } = grid.value
  const clipped = clipArea(area, { x: columns.length, y: rows.length })
  if (!clipped) {
    return null
  }
  const left = columns[clipped.x - 1].start - margin.value
  const top = rows[clipped.y - 1].start - margin.value
  return {
    left,
    top,
    width: columns[clipped.x + clipped.w - 2].end + margin.value - left,
    height: rows[clipped.y + clipped.h - 2].end + margin.value - top,
  }
}

const styleOf = ({ left, top, width, height }: Box) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` })

const draft = ref<{ area: CellArea, groupId?: string } | null>(null)

/** Larger groups first, so that a group inside another stays in reach. */
const shown = computed(() => (store.chart.groups ?? [])
  .flatMap((group) => {
    const box = boxOf(draft.value?.groupId === group.id ? draft.value.area : group.area)
    return box ? [{ group, box }] : []
  })
  .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height))

const draftBox = computed(() => draft.value && !draft.value.groupId ? boxOf(draft.value.area) : null)

// --- marks on tiles ---------------------------------------------------------

/** The grid cell a tile is seen at: its parent's, for one in a layer. */
const cellByTile = computed(() => {
  const cells = new Map<string, CellArea>()
  for (const [key, item] of Object.entries(store.chart.coordinates ?? {})) {
    const [x, y] = key.split(',').map(Number)
    const cell = { x, y, w: 1, h: 1 }
    cells.set(item.id, cell)
    Object.values(store.chart.relatedLayers?.[item.id] ?? {}).forEach(child => cells.set(child.id, cell))
  }
  return cells
})

function marksOn(ids: Iterable<string>): { key: string, box: Box }[] {
  const cells = new Set(Array.from(ids, id => cellByTile.value.get(id)))
  return [...cells].flatMap((cell) => {
    const box = cell && boxOf(cell)
    return box ? [{ key: `${cell.x},${cell.y}`, box }] : []
  })
}

const missed = computed(() => marksOn((store.chart.groups ?? [])
  .filter(group => group.showQuizMistakes)
  .flatMap(group => [...quizMistakeIds(group.quizzes ?? [], new Set(studyTiles(store.chart, group).map(item => item.id)))])))

const pointedOut = computed(() => marksOn(study.shownTileIds))

watch(pointedOut, ([first], [before]) => {
  const viewport = root.value?.closest<HTMLElement>('.chart-viewport')
  const chart = root.value?.parentElement
  if (!first || first.key === before?.key || !viewport || !chart) {
    return
  }
  const scale = cssZoomOf(chart)
  const view = viewport.getBoundingClientRect()
  const origin = chart.getBoundingClientRect()
  viewport.scrollBy({
    left: (origin.left + (first.box.left + first.box.width / 2) * scale - view.left - view.width / 2) / cssZoomOf(viewport),
    top: (origin.top + (first.box.top + first.box.height / 2) * scale - view.top - view.height / 2) / cssZoomOf(viewport),
    behavior: 'smooth',
  })
})

// --- drawing and changing ---------------------------------------------------

let stop: (() => void) | null = null

function pointOf(event: MouseEvent) {
  const chart = root.value!.parentElement!
  const scale = cssZoomOf(chart)
  const origin = chart.getBoundingClientRect()
  return { x: (event.clientX - origin.left) / scale, y: (event.clientY - origin.top) / scale }
}

/** Follow the mouse from a fixed point, in chart pixels, to where it is let go. */
function follow(event: MouseEvent, from: { x: number, y: number }, group?: TileGroup) {
  // Also what keeps a tile from being picked up and text from being selected.
  event.preventDefault()
  stop?.()
  measure()
  let last = event
  let moved = false

  const update = () => {
    const area = moved ? areaBetween(grid.value, from, pointOf(last)) : null
    draft.value = area && { area, groupId: group?.id }
  }
  const onMove = (next: MouseEvent) => {
    if (!(next.buttons & 1)) {
      // Released outside the window, where nobody told us.
      stop?.()
      return
    }
    last = next
    moved ||= Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) >= DRAG_THRESHOLD
    update()
  }
  const onUp = (next: MouseEvent) => {
    if (next.button !== 0) {
      return
    }
    const area = draft.value?.area
    if (moved) {
      // The click that follows would delete the tile it lands on.
      const swallow = (click: MouseEvent) => {
        click.preventDefault()
        click.stopPropagation()
      }
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, true))
    }
    stop?.()
    if (area && !group) {
      store.addTileGroup(area)
    }
    else if (area && group && JSON.stringify(area) !== JSON.stringify(group.area)) {
      store.updateTileGroup(group.id, current => ({ ...current, area }))
    }
  }
  const onKey = (key: KeyboardEvent) => {
    if (key.key === 'Escape' && draft.value) {
      key.preventDefault()
      key.stopPropagation()
      // Not `stop`: the button is still down, and its click must not count.
      draft.value = null
      window.removeEventListener('mousemove', onMove, true)
      window.removeEventListener('scroll', update, true)
    }
  }
  stop = () => {
    window.removeEventListener('mousemove', onMove, true)
    window.removeEventListener('mouseup', onUp, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('scroll', update, true)
    draft.value = null
    stop = null
  }
  window.addEventListener('mousemove', onMove, true)
  window.addEventListener('mouseup', onUp, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('scroll', update, true)
}

function onScrollbar(event: MouseEvent): boolean {
  const viewport = event.target as HTMLElement
  return viewport.matches('.chart-viewport')
    && (event.offsetX >= viewport.clientWidth || event.offsetY >= viewport.clientHeight)
}

function onMousedown(event: MouseEvent) {
  const target = event.target as Element
  if (event.button === 0 && (event.ctrlKey || event.metaKey) && target.closest('.chart-viewport')
    && !target.closest('.ff-board, .ff-menu, button, input, textarea') && !onScrollbar(event)) {
    follow(event, pointOf(event))
  }
}

const CORNERS = ['tr', 'bl', 'br'] as const

function resize(event: MouseEvent, group: TileGroup, corner: typeof CORNERS[number]) {
  const { columns, rows } = grid.value
  const area = clipArea(group.area, { x: columns.length, y: rows.length })!
  const middle = (cell: { start: number, end: number }) => (cell.start + cell.end) / 2
  // The corner across stays where it is.
  follow(event, {
    x: middle(columns[corner === 'bl' ? area.x + area.w - 2 : area.x - 1]),
    y: middle(rows[corner === 'tr' ? area.y + area.h - 2 : area.y - 1]),
  }, group)
}

// --- the menu ---------------------------------------------------------------

function openMenu(event: MouseEvent, group: TileGroup) {
  study.menu = { groupId: group.id, x: event.clientX, y: event.clientY }
}

/** The "?" of a group: its quiz, or the menu when there is a choice to make. */
function openQuizOf(event: MouseEvent, group: TileGroup) {
  if (group.quizzes?.length === 1) {
    study.openQuiz(group.id, group.quizzes[0].id)
  }
  else {
    openMenu(event, group)
  }
}

function openDeckOf(event: MouseEvent, group: TileGroup) {
  if (group.flashcards?.length === 1) {
    study.openDeck(group.id, group.flashcards[0].id)
  }
  else {
    openMenu(event, group)
  }
}

/** A right click on a tile is the tile's own: anywhere else in a group is the group's. */
function onContextmenu(event: MouseEvent) {
  const target = event.target as Element
  if (!target.closest('#chart') || target.closest('[data-item-id], .item-title, .ff-board')) {
    return
  }
  const drawn = target.closest<HTMLElement>('.tile-group')?.dataset.groupId
  const { x, y } = pointOf(event)
  const hit = shown.value.find(({ group }) => group.id === drawn)
    ?? shown.value.findLast(({ box }) => x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height)
  if (hit) {
    event.preventDefault()
    openMenu(event, hit.group)
  }
}

function tooltip(group: TileGroup): string {
  const count = tileIdsIn(store.chart, group.area).length
  return `${groupName(group)}: ${count} tile${count === 1 ? '' : 's'}. Click for colour, quizzes and flashcards.`
}

/** Its menu is open, or the tile selected is one of its own. */
function isLit(group: TileGroup): boolean {
  const tile = store.activeTile
  return study.menu?.groupId === group.id || (!!tile && areaHas(group.area, tile.x, tile.y))
}

// --- life -------------------------------------------------------------------

// Measured from the page, so only once Vue has put the tiles in their places.
watch(() => store.chart, measure, { flush: 'post' })

let observer: ResizeObserver | null = null

onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  observer.observe(root.value!.parentElement!)
  window.addEventListener('mousedown', onMousedown, true)
  window.addEventListener('contextmenu', onContextmenu)
})

onUnmounted(() => {
  stop?.()
  observer?.disconnect()
  window.removeEventListener('mousedown', onMousedown, true)
  window.removeEventListener('contextmenu', onContextmenu)
})
</script>

<template>
  <!-- Drawn before the tiles, so that the colour is behind them. -->
  <div class="tile-group-fills" data-html2canvas-ignore>
    <div
      v-for="{ group, box } in shown"
      :key="group.id"
      :class="{ lit: isLit(group) }"
      :style="{ ...styleOf(box), '--group-color': group.color }"
    />
  </div>
  <div ref="root" class="tile-groups" data-html2canvas-ignore>
    <div
      v-for="{ group, box } in shown"
      :key="group.id"
      class="tile-group"
      :class="{ 'tile-group-lit': isLit(group) }"
      :data-group-id="group.id"
      :style="{ ...styleOf(box), '--group-color': group.color }"
    >
      <span v-for="side in ['top', 'right', 'bottom', 'left']" :key="side" class="tile-group-edge" :class="`tile-group-${side}`" />
      <span
        v-for="corner in CORNERS"
        :key="corner"
        class="tile-group-corner"
        :class="`tile-group-${corner}`"
        title="Drag to change which tiles are in the group"
        @mousedown.left="resize($event, group, corner)"
      />
      <div class="tile-group-tab">
        <button
          v-if="group.quizzes"
          type="button"
          class="tile-group-badge"
          :title="group.quizzes.length > 1 ? `${group.quizzes.length} quizzes` : `Start the quiz: ${group.quizzes[0].name ?? groupName(group)}`"
          @click="openQuizOf($event, group)"
        >
          ?
        </button>
        <button
          v-if="group.flashcards"
          type="button"
          class="tile-group-badge"
          :title="group.flashcards.length > 1 ? `${group.flashcards.length} sets of flashcards` : `Open the flashcards: ${group.flashcards[0].name ?? groupName(group)}`"
          @click="openDeckOf($event, group)"
        >
          <BIconCardText />
        </button>
        <button type="button" class="tile-group-label" :title="tooltip(group)" @click="openMenu($event, group)">
          {{ groupName(group) }}
        </button>
      </div>
    </div>

    <div v-if="draftBox" class="tile-group-draft" :style="styleOf(draftBox)" />

    <div v-for="{ key, box } in pointedOut" :key="`shown-${key}`" class="tile-pointed-out" :style="styleOf(box)" />
    <svg
      v-for="{ key, box } in missed"
      :key="`missed-${key}`"
      class="tile-missed"
      viewBox="-2 0 44 54"
      :style="{ left: `${box.left + box.width / 2 - 17}px`, top: `${box.top + 6}px` }"
    >
      <path d="M13 2H27Q30 2 30 5V29H37Q41 29 38 33L22 49Q20 51 18 49L2 33Q-1 29 3 29H10V5Q10 2 13 2Z" />
    </svg>
  </div>
</template>

<style scoped>
.tile-group-fills > div {
  position: absolute;
  border-radius: 10px;
  background: color-mix(in srgb, var(--group-color) 18%, transparent);
  pointer-events: none;
}

.tile-group-fills > .lit {
  background: color-mix(in srgb, var(--group-color) 30%, transparent);
}

.tile-groups {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 4;
  /* The tiles keep every click and drop: only the line around them, the
     corners and the name take the mouse. */
  pointer-events: none;
  text-shadow: none;
}

.tile-group,
.tile-group-draft,
.tile-pointed-out {
  position: absolute;
  border-radius: 10px;
}

.tile-group {
  border: 2px solid var(--group-color);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.45);
}

.tile-group-draft {
  border: 2px dashed #ffffff;
  background: rgba(255, 255, 255, 0.12);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.6);
}

.tile-group-edge,
.tile-group-corner {
  position: absolute;
  pointer-events: auto;
}

.tile-group-top,
.tile-group-bottom {
  left: 0;
  right: 0;
  height: 10px;
}

.tile-group-left,
.tile-group-right {
  top: 0;
  bottom: 0;
  width: 10px;
}

.tile-group-top {
  top: -7px;
}

.tile-group-bottom {
  bottom: -7px;
}

.tile-group-left {
  left: -7px;
}

.tile-group-right {
  right: -7px;
}

.tile-group-corner {
  width: 14px;
  height: 14px;
  border: 2px solid #1c1c1e;
  border-radius: 50%;
  background: var(--group-color);
  opacity: 0;
  transition: opacity 120ms ease;
}

.tile-group:hover .tile-group-corner,
.tile-group-lit .tile-group-corner {
  opacity: 1;
}

.tile-group-tr {
  top: -8px;
  right: -8px;
  cursor: nesw-resize;
}

.tile-group-bl {
  bottom: -8px;
  left: -8px;
  cursor: nesw-resize;
}

.tile-group-br {
  right: -8px;
  bottom: -8px;
  cursor: nwse-resize;
}

.tile-group-tab {
  position: absolute;
  top: 0;
  left: -2px;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 8px);
  transform: translateY(-50%);
  /* Still readable with the chart zoomed out, up to twice its size there. */
  font-size: calc(12px / clamp(0.5, var(--chart-zoom), 1));
}

.tile-group-tab button {
  flex: none;
  height: 1.6em;
  padding: 0 0.6em;
  border: none;
  border-radius: 0.8em;
  background: var(--group-color);
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.55);
  color: #16161a;
  font-size: inherit;
  font-weight: 700;
  line-height: 1.6em;
  pointer-events: auto;
  cursor: pointer;
}

.tile-group-tab button:hover {
  filter: brightness(1.15);
}

.tile-group-tab .tile-group-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.8em;
  height: 1.8em;
  padding: 0;
  border-radius: 0.5em;
}

.tile-group-tab .tile-group-label {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-pointed-out {
  border: 4px solid #ffd95a;
  box-shadow: 0 0 22px 4px rgba(255, 217, 90, 0.8);
  animation: tile-pointed-out 0.65s ease-in-out 4 alternate;
}

@keyframes tile-pointed-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0.35;
  }
}

.tile-missed {
  position: absolute;
  width: 34px;
  height: 42px;
  fill: #e5383b;
  stroke: #ffffff;
  stroke-width: 2.5;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.7));
}
</style>
