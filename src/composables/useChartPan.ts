import { nextTick, onMounted, onUnmounted } from 'vue'
import { useStore } from '../store'
import { cssZoomOf } from './useChartZoom'

/**
 * Moving around the chart: dragging it with the right (or middle) button, and
 * the room around it, where freeform boards reach past its edges.
 */

const DRAG_THRESHOLD = 4

const chartViewport = () => document.querySelector<HTMLElement>('.chart-viewport')

// --- room around the chart --------------------------------------------------

export interface ChartRoom { left: number, top: number, right: number, bottom: number }

const SIDES = ['left', 'top', 'right', 'bottom'] as const

/**
 * The least room on each side, in chart pixels: a new board on a corner tile
 * fits in it. Opening a note must not change the size of the map.
 */
const LEAST: Readonly<ChartRoom> = { left: 360, top: 260, right: 360, bottom: 260 }

/** The room there is now. It only grows, and only for a board larger than that. */
let room: ChartRoom = { ...LEAST }

/** Put the margins around the chart without the chart moving on screen. */
function applyRoom() {
  const viewport = chartViewport()
  const chart = document.querySelector<HTMLElement>('#chart')
  if (!viewport || !chart) {
    return
  }
  const from = chart.getBoundingClientRect()
  // At least half the view as well, so that a drag always has somewhere to go,
  // even on a chart that fits the window, and can never lose the chart.
  const half = { x: Math.round(viewport.offsetWidth / 2), y: Math.round(viewport.offsetHeight / 2) }
  for (const side of SIDES) {
    const least = side === 'left' || side === 'right' ? half.x : half.y
    chart.style.setProperty(`margin-${side}`, `max(${room[side]}px, ${least}px / var(--chart-zoom))`)
  }
  const to = chart.getBoundingClientRect()
  const scale = cssZoomOf(viewport)
  const dx = (to.left - from.left) / scale
  const dy = (to.top - from.top) / scale
  // Any write, even of the same value, would cut short a smooth scroll.
  if (dx || dy) {
    viewport.scrollLeft += dx
    viewport.scrollTop += dy
  }
}

/** Make sure something drawn past the chart's edges, in chart pixels, fits. */
export function reserveChartRoom(need: ChartRoom) {
  if (SIDES.some(side => need[side] > room[side])) {
    // Some more than asked for, so that a growing paper does not come back
    // here at every step of a drag.
    room = Object.fromEntries(SIDES.map(side => [side, need[side] > room[side] ? Math.ceil(need[side]) + 200 : room[side]])) as unknown as ChartRoom
    applyRoom()
  }
}

/** Show the chart's top left corner, where a chart starts. */
function goHome() {
  const viewport = chartViewport()
  const chart = document.querySelector('#chart')
  if (viewport && chart) {
    const view = viewport.getBoundingClientRect()
    const at = chart.getBoundingClientRect()
    const scale = cssZoomOf(viewport)
    const pad = getComputedStyle(viewport)
    viewport.scrollLeft += (at.left - view.left) / scale - Number.parseFloat(pad.paddingLeft)
    viewport.scrollTop += (at.top - view.top) / scale - Number.parseFloat(pad.paddingTop)
  }
}

// --- dragging ---------------------------------------------------------------

/** Scroll by a distance in screen pixels. */
export function panChart(dx: number, dy: number) {
  const viewport = chartViewport()
  if (viewport) {
    const scale = cssZoomOf(viewport)
    viewport.scrollLeft += dx / scale
    viewport.scrollTop += dy / scale
  }
}

/** Installed once, by the chart. */
export function useChartPan() {
  const store = useStore()
  let stop: (() => void) | null = null
  let swallowMenu = false
  let observer: ResizeObserver | null = null

  function onPointerdown(event: PointerEvent) {
    swallowMenu = false
    const target = event.target as Element
    const viewport = chartViewport()
    if ((event.button !== 1 && event.button !== 2) || stop || !viewport || store.mindmapKey
      || !target.closest('.chart-viewport, .focus-overlay') || target.closest('.ff-menu')) {
      return
    }
    const scale = cssZoomOf(viewport)
    const from = { x: viewport.scrollLeft, y: viewport.scrollTop }
    let moved = false

    const onMove = (next: PointerEvent) => {
      if (!next.buttons) {
        // Released outside the window, where nobody told us.
        stop?.()
        return
      }
      const dx = next.clientX - event.clientX
      const dy = next.clientY - event.clientY
      if (!moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return
      }
      moved = true
      document.documentElement.classList.add('chart-panning')
      viewport.scrollLeft = from.x - dx / scale
      viewport.scrollTop = from.y - dy / scale
    }
    const onEnd = () => {
      // The menu event follows the release. After a drag it means nothing.
      swallowMenu = moved && event.button === 2
      stop?.()
    }
    stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
      document.documentElement.classList.remove('chart-panning')
      stop = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  function onMousedown(event: MouseEvent) {
    // Otherwise the middle button starts the browser's own scrolling mode.
    if (event.button === 1 && stop) {
      event.preventDefault()
    }
  }

  function onContextmenu(event: MouseEvent) {
    if (swallowMenu) {
      swallowMenu = false
      event.preventDefault()
      event.stopPropagation()
    }
  }

  // Another chart starts at its corner, with no more room than it needs.
  store.$onAction(({ name, after }) => {
    if (name === 'setEntireChart' || name === 'reset') {
      after(() => void nextTick(() => {
        room = { ...LEAST }
        applyRoom()
        goHome()
      }))
    }
  })

  onMounted(() => {
    applyRoom()
    goHome()
    observer = new ResizeObserver(applyRoom)
    observer.observe(chartViewport()!)
    // Capture: a tile or a board handles the same events and may stop them.
    window.addEventListener('pointerdown', onPointerdown, true)
    window.addEventListener('mousedown', onMousedown, true)
    window.addEventListener('contextmenu', onContextmenu, true)
  })
  onUnmounted(() => {
    stop?.()
    window.removeEventListener('pointerdown', onPointerdown, true)
    observer?.disconnect()
    window.removeEventListener('mousedown', onMousedown, true)
    window.removeEventListener('contextmenu', onContextmenu, true)
  })
}
