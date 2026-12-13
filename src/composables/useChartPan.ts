import { onMounted, onUnmounted } from 'vue'
import { useStore } from '../store'
import { cssZoomOf } from './useChartZoom'

/**
 * Moving around the chart: dragging it with the right (or middle) button, and
 * the extra room an open freeform board needs around it.
 */

const DRAG_THRESHOLD = 4

const chartViewport = () => document.querySelector<HTMLElement>('.chart-viewport')

// --- room around the chart --------------------------------------------------

export interface ChartRoom { left: number, top: number, right: number, bottom: number }

let room: ChartRoom | null = null
let pressed = false

/** Change the margins around the chart without the chart moving on screen. */
function applyRoom() {
  const viewport = chartViewport()
  const chart = document.querySelector<HTMLElement>('#chart')
  if (!viewport || !chart) {
    return
  }
  const from = chart.getBoundingClientRect()
  for (const side of ['left', 'top', 'right', 'bottom'] as const) {
    if (room) {
      // Half a screen on top of what the board needs, so that a drag always
      // has somewhere to go, even on a chart that fits the window.
      const spare = Math.round((side === 'left' || side === 'right' ? viewport.clientWidth : viewport.clientHeight) / 2)
      chart.style.setProperty(`margin-${side}`, `calc(${Math.max(0, room[side])}px + ${spare}px / var(--chart-zoom))`)
    }
    else {
      chart.style.removeProperty(`margin-${side}`)
    }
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

/** How far something drawn on the chart sticks out of it, in chart pixels. */
export function setChartRoom(next: ChartRoom) {
  room = next
  applyRoom()
}

export function clearChartRoom() {
  room = null
  const clear = () => {
    // Another board may have opened on the same click.
    if (!room) {
      applyRoom()
    }
  }
  if (pressed) {
    // The press that closed the board is still going: tiles that moved under
    // the pointer now would make its click land on the wrong one.
    window.addEventListener('pointerup', () => setTimeout(clear), { once: true })
  }
  else {
    clear()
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

  function onPointerdown(event: PointerEvent) {
    pressed = true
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

  function onPointerup() {
    pressed = false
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

  onMounted(() => {
    // Capture: a tile or a board handles the same events and may stop them.
    window.addEventListener('pointerdown', onPointerdown, true)
    window.addEventListener('pointerup', onPointerup, true)
    window.addEventListener('pointercancel', onPointerup, true)
    window.addEventListener('mousedown', onMousedown, true)
    window.addEventListener('contextmenu', onContextmenu, true)
  })
  onUnmounted(() => {
    stop?.()
    window.removeEventListener('pointerdown', onPointerdown, true)
    window.removeEventListener('pointerup', onPointerup, true)
    window.removeEventListener('pointercancel', onPointerup, true)
    window.removeEventListener('mousedown', onMousedown, true)
    window.removeEventListener('contextmenu', onContextmenu, true)
  })
}
