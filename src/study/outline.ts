import type { FreeformDoc, FreeformItem } from '../freeform/types'
import type { Chart, ChartItem } from '../types'
import type { TileGroup } from './types'
import { runsToPlain } from '../freeform/richtext'
import { writtenText } from '../helpers/iconTiles'
import { groupName, tileIdsIn } from './groups'

/**
 * The text of a group as an AI gets it: each tile with its text note, its whole
 * freeform note, its arrows, and the tiles of its layer. Pictures are the one
 * thing left out.
 *
 * In a quiz every tile carries its id, for the questions to point back at, and
 * texts are JSON strings, so that none of them can pass for a tag.
 */
export type OutlineMode = 'quiz' | 'flashcards'

/** Every tile of a group, the ones in the layers of its tiles included. */
export function studyTiles(chart: Chart, group: TileGroup): ChartItem[] {
  const items = new Map(Object.values(chart.coordinates ?? {}).map(item => [item.id, item]))
  return tileIdsIn(chart, group.area).flatMap(id => [items.get(id)!, ...layerOf(chart, id)])
}

function layerOf(chart: Chart, id: string): ChartItem[] {
  const place = (offset: string) => offset.split(',').map(Number)
  return Object.entries(chart.relatedLayers?.[id] ?? {})
    .sort(([a], [b]) => place(a)[1] - place(b)[1] || place(a)[0] - place(b)[0])
    .map(([, item]) => item)
}

const textOf = (item: FreeformItem | undefined) => item ? runsToPlain(item.runs).trim() : ''

/** The texts of a board with their depth, trees and containers kept together. */
export function boardTexts(doc: FreeformDoc): { text: string, depth: number }[] {
  const known = new Set(doc.items.map(item => item.id))
  const parentOf = (item: FreeformItem) => [item.treeParentId, item.containerId].find(id => id && known.has(id))
  const lines: { text: string, depth: number }[] = []
  const seen = new Set<string>()
  const visit = (item: FreeformItem, depth: number) => {
    if (seen.has(item.id)) {
      return
    }
    seen.add(item.id)
    const text = textOf(item)
    if (text) {
      lines.push({ text, depth })
    }
    const children = doc.items.filter(other => parentOf(other) === item.id)
    children.forEach(child => visit(child, text ? depth + 1 : depth))
  }
  const tops = doc.items.filter(item => !parentOf(item)).sort((a, b) => a.y - b.y || a.x - b.x)
  tops.forEach(item => visit(item, 0))
  // Whatever a damaged board ties in a circle still has text worth sending.
  doc.items.forEach(item => visit(item, 0))
  return lines
}

export function studyOutline(chart: Chart, group: TileGroup, boards: ReadonlyMap<string, FreeformDoc>, mode: OutlineMode): string {
  const lines: string[] = []
  const quiz = mode === 'quiz'
  const write = (depth: number, tag: string, text: string) => {
    const indent = '  '.repeat(depth)
    if (quiz) {
      lines.push(`${indent}[${tag}] ${JSON.stringify(text)}`)
    }
    else {
      lines.push(...text.split(/\r?\n/).filter(line => line.trim()).map(line => `${indent}(${tag}) ${line.trim()}`))
    }
  }
  const titles = new Map(studyTiles(chart, group).map(item => [item.id, item.title?.trim() || 'untitled']))

  const tile = (item: ChartItem, depth: number) => {
    const title = [titles.get(item.id), item.creator?.trim()].filter(Boolean).join(' — ')
    lines.push(quiz ? `${'  '.repeat(depth)}[topic ${JSON.stringify(item.id)}] ${JSON.stringify(title)}` : `${'  '.repeat(depth)}${title}`)
    const note = writtenText(item).replace(/&nbsp;/g, ' ')
    if (note) {
      write(depth + 1, 'note', note)
    }
    const board = boards.get(item.id)
    if (board) {
      boardTexts(board).forEach(line => write(depth + 1 + line.depth, 'freeform', line.text))
      const items = new Map(board.items.map(entry => [entry.id, entry]))
      for (const arrow of board.arrows) {
        const ends = [arrow.from, arrow.to].map(end => textOf(items.get(end.itemId)).replace(/\s+/g, ' ').slice(0, 80))
        const label = arrow.label?.trim()
        if (label || (ends[0] && ends[1])) {
          write(depth + 1, 'arrow', `${ends[0] || 'picture'} → ${ends[1] || 'picture'}${label ? `: ${label}` : ''}`)
        }
      }
    }
    for (const link of chart.links ?? []) {
      if (link.from === item.id && titles.has(link.to)) {
        write(depth + 1, 'arrow', `${titles.get(item.id)} → ${titles.get(link.to)}`)
      }
    }
    layerOf(chart, item.id).forEach(child => tile(child, depth + 1))
  }

  const items = new Map(Object.values(chart.coordinates ?? {}).map(item => [item.id, item]))
  tileIdsIn(chart, group.area).forEach(id => tile(items.get(id)!, 0))
  if (lines.length && group.label) {
    lines.unshift(quiz ? `[group] ${JSON.stringify(groupName(group))}` : `(group) ${groupName(group)}`)
  }
  return lines.join('\n')
}
