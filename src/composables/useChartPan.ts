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

const SIDES = ['left', 'top', 'right', 'bottom'] as const

/** What an open board needs; null when none is open. */
let room: ChartRoom | null = null

/** Change the margins around the chart without the chart moving on screen. */
function setMargins(margin: (side: typeof SIDES[number]) => string) {
  const viewport = chartViewport()
  const chart = document.querySelector<HTMLElement>('#chart')
  if (!viewport || !chart) {
    return
  }
  const from = chart.getBoundingClientRect()
  for (const side of SIDES) {
    chart.style.setProperty(`margin-${side}`, margin(side))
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
  const viewport = chartViewport()
  if (!viewport) {
    return
  }
  room = next
  // Half a screen on top of what the board needs, so that a drag always has
  // somewhere to go, even on a chart that fits the window.
  const spare = { x: Math.round(viewport.clientWidth / 2), y: Math.round(viewport.clientHeight / 2) }
  setMargins(side => `calc(${Math.max(0, next[side])}px + ${side === 'left' || side === 'right' ? spare.x : spare.y}px / var(--chart-zoom))`)
}

/**
 * Give the room back, except what is on screen: closing a board must not move
 * the map, even when the view is partly past the chart's edge. The rest goes
 * the same way once the user has scrolled back (see onScroll).
 */
function trimRoom() {
  const viewport = chartViewport()
  const chart = document.querySelector<HTMLElement>('#chart')
  if (room || !viewport || !chart?.style.marginLeft) {
    return
  }
  const style = getComputedStyle(chart)
  const zoom = cssZoomOf(chart) / cssZoomOf(viewport)
  const pad = getComputedStyle(viewport)
  const px = (from: CSSStyleDeclaration, property: string) => Number.parseFloat(from.getPropertyValue(property)) || 0

  /** The margins to keep before and after the chart, along one axis. */
  const keep = (before: string, after: string, scrolled: number, total: number, view: number, outer: number, length: number) => {
    const first = Math.max(0, px(style, `margin-${before}`) * zoom - scrolled)
    const unseen = total - view - scrolled
    // The scrollbar may go with the margins, which makes the view larger.
    const last = Math.max(0, px(style, `margin-${after}`) * zoom - unseen + outer - view)
    // A chart that fits the view would have nothing to scroll back by.
    const content = length * zoom + px(pad, `padding-${before}`) + px(pad, `padding-${after}`)
    return [first, first >= 1 ? Math.max(last, outer - content) : last]
  }
  const [left, right] = keep('left', 'right', viewport.scrollLeft, viewport.scrollWidth, viewport.clientWidth, viewport.offsetWidth, chart.offsetWidth)
  const [top, bottom] = keep('top', 'bottom', viewport.scrollTop, viewport.scrollHeight, viewport.clientHeight, viewport.offsetHeight, chart.offsetHeight)
  const kept: ChartRoom = { left, top, right, bottom }
  const any = SIDES.some(side => kept[side] >= 1)
  setMargins(side => any ? `calc(${kept[side]}px / var(--chart-zoom))` : '')
}

export function clearChartRoom() {
  room = null
  trimRoom()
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

  // Not while scrolling: the trim moves the scroll position along, which would
  // break off a wheel's smooth scroll or a drag.
  let trimTimer: ReturnType<typeof setTimeout> | undefined
  function onScroll() {
    clearTimeout(trimTimer)
    trimTimer = setTimeout(() => stop ? onScroll() : trimRoom(), 300)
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
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('mousedown', onMousedown, true)
    window.addEventListener('contextmenu', onContextmenu, true)
  })
  onUnmounted(() => {
    stop?.()
    window.removeEventListener('pointerdown', onPointerdown, true)
    window.removeEventListener('scroll', onScroll, true)
    clearTimeout(trimTimer)
    window.removeEventListener('mousedown', onMousedown, true)
    window.removeEventListener('contextmenu', onContextmenu, true)
  })
}
