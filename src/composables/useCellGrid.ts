import type { Ref } from 'vue'
import type { CellGrid } from '../study/groups'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useStore } from '../store'
import { cssZoomOf } from './useChartZoom'

export interface Box { left: number, top: number, width: number, height: number }

export function styleOf({ left, top, width, height }: Box) {
  return { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` }
}

/**
 * Where the cells are, in the chart's own pixels, for a layer drawn over them.
 * `root` is that layer, and a direct child of the chart.
 */
export function useCellGrid(root: Ref<HTMLElement | null>) {
  const store = useStore()
  const grid = ref<CellGrid>({ columns: [], rows: [] })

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

  function pointOf(event: MouseEvent) {
    const chart = root.value!.parentElement!
    const scale = cssZoomOf(chart)
    const origin = chart.getBoundingClientRect()
    return { x: (event.clientX - origin.left) / scale, y: (event.clientY - origin.top) / scale }
  }

  // Measured from the page, so only once Vue has put the tiles in their places.
  watch(() => store.chart, measure, { flush: 'post' })

  let observer: ResizeObserver | null = null

  onMounted(() => {
    measure()
    observer = new ResizeObserver(measure)
    observer.observe(root.value!.parentElement!)
  })
  onUnmounted(() => observer?.disconnect())

  return { grid, measure, pointOf }
}
