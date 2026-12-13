// Functions for filling in the chart.

import type {
  ChartItem,
  Result,
} from '../types'
import { v4 as uuidv4 } from 'uuid'
import { backendBaseUrl } from '../api/config'
import { createEmptyChart, useStore } from '../store'
import { inlineStoredImageUrl, isLocalAssetUrl } from './assets'
import { appendChart, getActiveChart, setActiveChart } from './localStorage'
import {
  isBookResult,
  isCustomResult,
  isGameResult,
  isMovieResult,
  isMusicResult,
  isThoughtResult,
  isTVResult,
} from './typeGuards'

// To run the first time Topsters.org launches, or when we want to reset everything.
export function initializeFirstRun(): void {
  const newUuid = appendChart({
    timestamp: new Date().getTime(),
    data: createEmptyChart(),
  })

  setActiveChart(newUuid)
}

export function setImage(url: string): HTMLImageElement {
  const cover = new Image()
  cover.src = url
  return cover
}

export function createChartItem(item: Result): ChartItem {
  if (isBookResult(item)) {
    return {
      id: uuidv4(),
      title: item.title,
      coverURL: `https://covers.openlibrary.org/b/olid/${item.cover_edition_key}-L.jpg`,
      creator: item.author_name[0],
    }
  }
  else if (isMusicResult(item)) {
    const largestImageIndex = item.image.length - 1
    return {
      id: uuidv4(),
      title: item.name,
      coverURL: item.image[largestImageIndex]['#text'],
      creator: item.artist,
    }
  }
  else if (isGameResult(item)) {
    return {
      id: uuidv4(),
      title: item.name,
      coverURL: item.cover,
    }
  }
  else if (isMovieResult(item)) {
    return {
      id: uuidv4(),
      title: item.title,
      coverURL: `https://image.tmdb.org/t/p/w185/${item.poster_path}`,
    }
  }
  else if (isTVResult(item)) {
    return {
      id: uuidv4(),
      title: item.name,
      coverURL: `https://image.tmdb.org/t/p/w185/${item.poster_path}`,
    }
  }
  else if (isThoughtResult(item)) {
    return {
      id: uuidv4(),
      title: item.title || (item.type === 'diary' ? 'Diary' : 'Thought'),
      coverURL: item.imageURL,
      itemType: item.type,
      attachmentURL: item.attachmentURL,
    }
  }
  else if (isCustomResult(item)) {
    return {
      id: uuidv4(),
      title: item.title,
      creator: item.creator,
      coverURL: item.imageURL,
    }
  }
  else {
    throw new Error('Invalid chart item')
  }
}

export async function downloadChart(): Promise<void> {
  const html2Canvas = await import('html2canvas')

  // Focus mode dims the grid and keeps the layer outside #chart, so a
  // mid-focus export would capture a dimmed, layer-less chart with no warning.
  // Exit first and wait out the 200ms dim transition so the capture isn't
  // taken mid-fade. The wait only matters when focus mode was actually on.
  const store = useStore()
  const wasInFocus = store.focusedTileId !== null
  store.exitFocus()
  if (wasInFocus) {
    await new Promise(resolve => setTimeout(resolve, 220))
  }

  const element = document.querySelector('#chart') as HTMLElement

  if (!element) {
    throw new Error('Chart not found! Something must have gone horribly wrong.')
  }

  const restoreChartImages = await inlineLocalImagesForExport(element)

  // Remove the scale transform - otherwise, html2canvas
  // will download a degraded quality version of the chart.
  const onclone = (doc: Document) => {
    // The picture is of the chart at its real size, whatever zoom it is being
    // looked at with.
    doc.documentElement.style.setProperty('--ui-zoom', '1')
    doc.documentElement.style.setProperty('--chart-zoom', '1')

    const chart = doc.querySelector('#chart') as HTMLElement
    chart.style.transform = 'none'
    chart.style.maxHeight = '10000px'
    chart.style.maxWidth = '10000px'

    const placeholders = doc.querySelectorAll('.placeholder')

    // make placeholders invisible
    // we can't remove/ignore them because we need them to take up space
    for (let i = 0; i < placeholders.length; i++) {
      const ph = placeholders[i] as HTMLElement

      ph.classList.remove('placeholder')
      ph.style.boxShadow = 'none'
    }
  }

  try {
    const result = await html2Canvas.default(element, {
      useCORS: true,
      onclone,
      proxy: `${backendBaseUrl}/api/proxy`,
      backgroundColor: null,
      scale: 1,
    })

    const blob = await new Promise(resolve => result.toBlob(resolve)) as Blob
    const url = URL.createObjectURL(blob)
    saveChartImage(url)
  }
  finally {
    restoreChartImages()
  }
}

// Saves the chart as an image
function saveChartImage(url: string): void {
  const link = document.createElement('a')
  link.download = 'chart.png'
  link.href = url
  link.rel = 'noopener'
  link.target = '_self'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

async function waitForImageLoad(img: HTMLImageElement) {
  if (img.complete && img.naturalWidth > 0) {
    return
  }

  await new Promise<void>((resolve) => {
    const onDone = () => {
      img.removeEventListener('load', onDone)
      img.removeEventListener('error', onDone)
      resolve()
    }

    img.addEventListener('load', onDone, { once: true })
    img.addEventListener('error', onDone, { once: true })
  })
}

async function inlineLocalImagesForExport(element: HTMLElement): Promise<() => void> {
  const images = Array.from(element.querySelectorAll('img[data-stored-src]')) as HTMLImageElement[]
  const originals: Array<{ img: HTMLImageElement, src: string }> = []

  for (const img of images) {
    const storedSrc = img.dataset.storedSrc || ''
    if (!isLocalAssetUrl(storedSrc)) {
      continue
    }

    const inlineSrc = await inlineStoredImageUrl(storedSrc)
    if (!inlineSrc) {
      continue
    }

    originals.push({ img, src: img.src })
    img.src = inlineSrc
    await waitForImageLoad(img)
  }

  return () => {
    for (const entry of originals) {
      entry.img.src = entry.src
    }
  }
}

export function createNewChart() {
  const newUuid = appendChart({
    timestamp: new Date().getTime(),
    data: createEmptyChart(),
  })

  setActiveChart(newUuid)
}

// Forces the chart to re-render from localStorage.
// Useful in situations where we update the charts by
// modifying localStorage directly such as imports.
export function forceRefresh() {
  const store = useStore()

  const activeChart = getActiveChart()
  store.setEntireChart(activeChart.data)
}

export const periodHeaders = {
  'overall': 'All-Time',
  '7day': 'Weekly',
  '1month': 'Monthly',
  '3month': '3 Month',
  '6month': '6 Month',
  '12month': 'Yearly',
}
