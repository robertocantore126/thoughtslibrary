import { onMounted, onUnmounted, readonly, ref, watch } from 'vue'
import { useStore } from '../store'

/**
 * The chart's own zoom.
 *
 * Two scales are in play. The interface as a whole is drawn at `--ui-zoom`
 * (global.css), which makes it look at 100% browser zoom the way it used to at
 * 80%. On top of that the chart alone is drawn at `--chart-zoom`, which is what
 * Ctrl+wheel changes: the sidebars keep their size and stay usable.
 *
 * Both are CSS `zoom` and not a transform: the scrollbars, text wrapping and
 * the hit areas of drag and drop all follow without any code.
 */

const STORAGE_KEY = 'thoughtslibrary-chart-zoom'
export const MIN_CHART_ZOOM = 0.25
export const MAX_CHART_ZOOM = 4
const WHEEL_STEP = 1.25
const BUTTON_STEP = 1.1

const zoom = ref(1)

export function clampChartZoom(value: number): number {
  return Number.isFinite(value) ? Math.max(MIN_CHART_ZOOM, Math.min(MAX_CHART_ZOOM, value)) : 1
}

/** The factor for a wheel turn. Trackpad pinches arrive as many small ones. */
export function wheelFactor(event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>): number {
  const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 800 : 1)
  return WHEEL_STEP ** (-Math.max(-400, Math.min(400, pixels)) / 100)
}

/**
 * Screen pixels per CSS pixel inside an element. getBoundingClientRect and
 * pointer coordinates are in the first, style values in the second.
 */
export function cssZoomOf(element: Element | null | undefined): number {
  return (element as (Element & { currentCSSZoom?: number }) | null | undefined)?.currentCSSZoom || 1
}

/** Set the zoom, keeping the chart point under `at` (screen pixels) in place. */
function setZoom(value: number, at?: { x: number, y: number }) {
  // Steps meet 100% again instead of passing it at 99 or 101.
  const snapped = Math.abs(value - 1) < 0.02 ? 1 : value
  const next = clampChartZoom(snapped)
  const before = zoom.value
  if (next === before) {
    return
  }
  const viewport = document.querySelector<HTMLElement>('.chart-viewport')
  const chart = document.querySelector<HTMLElement>('#chart')
  const view = viewport?.getBoundingClientRect()
  const from = chart?.getBoundingClientRect()
  const point = at ?? (view && { x: view.left + view.width / 2, y: view.top + view.height / 2 })

  document.documentElement.style.setProperty('--chart-zoom', String(next))
  if (viewport && chart && from && point) {
    // Reading the rectangle again lays the page out at the new zoom, and what
    // is left between the two places is how far to scroll.
    const to = chart.getBoundingClientRect()
    const scale = cssZoomOf(viewport)
    viewport.scrollLeft += (to.left + (point.x - from.left) * next / before - point.x) / scale
    viewport.scrollTop += (to.top + (point.y - from.top) * next / before - point.y) / scale
  }
  zoom.value = next
}

export function useChartZoom() {
  return {
    zoom: readonly(zoom),
    zoomIn: () => setZoom(zoom.value * BUTTON_STEP),
    zoomOut: () => setZoom(zoom.value / BUTTON_STEP),
    resetZoom: () => setZoom(1),
  }
}

/** Installed once, by the app shell. */
export function useChartZoomControls() {
  const store = useStore()

  function onWheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) {
      return
    }
    // A board or a map that zoomed itself has already claimed the event.
    const claimed = event.defaultPrevented
    // Never the browser's zoom, wherever the pointer is: it would resize the
    // sidebars along with the chart, which is what this replaces.
    event.preventDefault()
    const target = event.target as Element
    if (claimed || store.mindmapKey || target.closest('.ff-popup, .notes-popup')) {
      return
    }
    const overChart = !!target.closest('.chart-viewport, .focus-overlay')
    setZoom(zoom.value * wheelFactor(event), overChart ? { x: event.clientX, y: event.clientY } : undefined)
  }

  function onKeydown(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) {
      return
    }
    const factors: Record<string, number> = { '+': BUTTON_STEP, '=': BUTTON_STEP, '-': 1 / BUTTON_STEP }
    const factor = factors[event.key]
    if (factor) {
      event.preventDefault()
      if (!store.mindmapKey && !store.freeformVisible) {
        setZoom(zoom.value * factor)
      }
    }
    else if (event.key === '0') {
      // Not prevented on purpose: the browser resets its own zoom on the same
      // key, and a browser left at some other zoom distorts everything here.
      setZoom(1)
    }
  }

  // Applied before the first chart is drawn, or it would visibly jump.
  zoom.value = clampChartZoom(Number(localStorage.getItem(STORAGE_KEY)) || 1)
  document.documentElement.style.setProperty('--chart-zoom', String(zoom.value))

  watch(zoom, (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, String(value))
    }
    catch {
      // Full storage only costs the remembered zoom.
    }
  })

  onMounted(() => {
    // Listeners on window are passive by default and could not cancel.
    window.addEventListener('wheel', onWheel, { passive: false })
    window.addEventListener('keydown', onKeydown)
  })
  onUnmounted(() => {
    window.removeEventListener('wheel', onWheel)
    window.removeEventListener('keydown', onKeydown)
  })
}
