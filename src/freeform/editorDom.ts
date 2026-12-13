import type { TextRun } from '../mindmap/types'
import { normaliseRuns, runStyle } from '../mindmap/richtext'

/**
 * Text runs to and from the contenteditable of a board item.
 *
 * The mindmap's walker is not reused for reading: it treats any number of
 * empty lines as one paragraph break, which is right for a topic title and
 * loses the blank lines of a written note. Here a run's text holds its line
 * breaks and nothing else does.
 */

/** Draw runs as spans. Only text and known styles cross: never markup. */
export function paintRuns(root: HTMLElement, runs: readonly TextRun[]) {
  root.textContent = ''
  for (const run of runs) {
    const span = root.ownerDocument.createElement('span')
    Object.assign(span.style, runStyle(run))
    span.textContent = run.text
    root.append(span)
  }
}

const BLOCKS = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE'])

type Format = Omit<TextRun, 'text'>

function formatOf(element: HTMLElement, inherited: Format): Format {
  const format = { ...inherited }
  const { style, tagName } = element
  if (tagName === 'B' || tagName === 'STRONG') {
    format.bold = true
  }
  if (tagName === 'I' || tagName === 'EM') {
    format.italic = true
  }
  if (style.fontWeight) {
    // Un-bolding inside a bold span is written as a nested "normal".
    format.bold = style.fontWeight === 'bold' || Number(style.fontWeight) >= 600
  }
  if (style.fontStyle) {
    format.italic = style.fontStyle === 'italic'
  }
  const decoration = style.textDecorationLine || style.textDecoration
  if (tagName === 'U' || decoration.includes('underline')) {
    format.underline = true
  }
  if (tagName === 'S' || tagName === 'STRIKE' || decoration.includes('line-through')) {
    format.strike = true
  }
  if (style.color) {
    format.color = style.color
  }
  if (style.backgroundColor) {
    format.backgroundColor = style.backgroundColor === 'transparent' ? undefined : style.backgroundColor
  }
  if (style.fontSize.endsWith('px')) {
    format.fontSize = Number.parseFloat(style.fontSize) || undefined
  }
  if (style.fontFamily) {
    format.fontFamily = style.fontFamily
  }
  return format
}

/** The editor's content as runs, blank lines included. */
export function readRuns(root: HTMLElement): TextRun[] {
  const runs: TextRun[] = []
  // A line just opened by a block and still empty: a nested block continues
  // it instead of opening another one.
  let fresh = true
  // A block has closed, so whatever comes next starts a line.
  let pending = false

  const push = (text: string, format: Format) => {
    if (pending) {
      runs.push({ text: '\n' })
      pending = false
    }
    runs.push({ ...format, text })
    fresh = false
  }

  const walk = (parent: Node, format: Format) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) {
        if (node.nodeValue) {
          push(node.nodeValue, format)
        }
        continue
      }
      if (node.nodeType !== 1) {
        continue
      }
      const element = node as HTMLElement
      if (element.tagName === 'BR') {
        // The last <br> of a line only holds the line open for the caret.
        if (element.nextSibling) {
          push('\n', format)
        }
        else {
          fresh = false
        }
        continue
      }
      const block = BLOCKS.has(element.tagName)
      if (block && (pending || !fresh)) {
        runs.push({ text: '\n' })
      }
      if (block) {
        pending = false
        fresh = true
      }
      walk(element, formatOf(element, format))
      if (block) {
        pending = true
        fresh = false
      }
    }
  }
  walk(root, {})
  return normaliseRuns(runs)
}

/** Drop the blank space around a text, across run boundaries. */
export function trimRuns(runs: readonly TextRun[]): TextRun[] {
  const out = runs.map(run => ({ ...run }))
  while (out.length) {
    out[0].text = out[0].text.replace(/^\s*\n/, '')
    if (out[0].text.trim()) {
      break
    }
    out.shift()
  }
  while (out.length) {
    const last = out[out.length - 1]
    last.text = last.text.replace(/\s+$/, '')
    if (last.text) {
      break
    }
    out.pop()
  }
  return out
}

/**
 * Pasted runs with their paragraph markers turned into plain characters, the
 * only form the editor above keeps.
 */
export function flattenRuns(runs: readonly TextRun[]): TextRun[] {
  return runs.map(({ paraGap: _gap, listIndent, blockBackground: _background, blockPadding: _padding, ...run }) => {
    if (!listIndent) {
      return run
    }
    const breaks = /^\n*/.exec(run.text)![0]
    return { ...run, text: `${breaks}${'  '.repeat(listIndent - 1)}• ${run.text.slice(breaks.length)}` }
  })
}
