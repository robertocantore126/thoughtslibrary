import type { ChartItem, DiaryPage } from '../types'

/**
 * Tiles made in the app rather than found: a thought and a diary. Their cover
 * is an icon, and a picture given to one is kept beside it and drawn instead,
 * so that taking the picture off brings the icon back.
 */

export const TILE_ICONS = { thought: '/thought_tile.svg', diary: '/diary_tile.svg' } as const

export function isIconTile(item: ChartItem): boolean {
  return !!item.itemType || item.coverURL === TILE_ICONS.thought
}

/** What a tile shows. */
export function tilePicture(item: ChartItem): string {
  return (isIconTile(item) && item.attachmentURL) || item.coverURL
}

// --- diary ------------------------------------------------------------------

/** The diary after a page was written on, with the moment it happened. */
export function writeDiaryPage(pages: readonly DiaryPage[] | undefined, index: number, text: string, now = new Date()): DiaryPage[] {
  const next = [...(pages ?? [])]
  while (next.length <= index) {
    next.push({ text: '' })
  }
  if (next[index].text === text) {
    return next
  }
  const at = now.toISOString()
  // A page that was emptied is a blank one: writing on it again starts it anew.
  next[index] = text.trim() ? { text, startedAt: next[index].startedAt ?? at, editedAt: at } : { text: '' }
  while (next.length && !next[next.length - 1].text) {
    next.pop()
  }
  return next
}

const STAMP: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }

export function formatStamp(iso: string): string {
  return new Date(iso).toLocaleString(undefined, STAMP)
}

/** The last time a page was written on, when that is not simply its start. */
export function laterStamp(page: DiaryPage): string | null {
  if (!page.startedAt || !page.editedAt) {
    return null
  }
  const [start, end] = [new Date(page.startedAt), new Date(page.editedAt)]
  if (end.getTime() - start.getTime() < 60_000) {
    return null
  }
  return start.toDateString() === end.toDateString()
    ? end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : formatStamp(page.editedAt)
}

/** Everything written on a tile as one Markdown text, a diary's dates included. */
export function writtenText(item: ChartItem): string {
  if (item.itemType !== 'diary') {
    return item.notes?.trim() ?? ''
  }
  return (item.diary ?? [])
    .filter(page => page.text.trim())
    .map(page => `${page.startedAt ? `### ${formatStamp(page.startedAt)}\n\n` : ''}${page.text.trim()}`)
    .join('\n\n')
}
