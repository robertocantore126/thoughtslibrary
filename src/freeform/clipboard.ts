import type { FreeformItem, TextRun } from './types'
import { inkOn, isNeutral, readableOn } from './colors'
import { normaliseRuns, runsFromHtml, runStyle } from './richtext'
import { DEFAULT_FONT_SIZE } from './types'

/** Formatted text in and out of a freeform note. */

/** A note's worth of pasted text. */
const PASTE_LIMIT = 100_000

/**
 * Runs from copied HTML, as r-node keeps them: emphasis, colours, headings,
 * lists and the space between paragraphs. Fonts and page layout stay behind.
 *
 * Colours are fitted to `background`, what the text will sit on. Pages are
 * mostly dark text on white and the paper here is black, so greys go back to
 * the note's own ink and a colour too dark to read is lightened.
 */
export function pastedRuns(html: string, background: string, fontSize = DEFAULT_FONT_SIZE): TextRun[] {
  return normaliseRuns(runsFromHtml(html, PASTE_LIMIT, true).map((run) => {
    const { text, bold, italic, underline, strike } = run
    const highlight = run.backgroundColor && !isNeutral(run.backgroundColor) ? run.backgroundColor : undefined
    const hue = run.color && !isNeutral(run.color) ? run.color : undefined
    return {
      text,
      bold,
      italic,
      underline,
      strike,
      backgroundColor: highlight,
      color: hue ? readableOn(hue, highlight ?? background) : highlight && inkOn(highlight),
      fontSize: run.fontSize && Math.round(run.fontSize * fontSize / DEFAULT_FONT_SIZE),
    }
  }))
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function styleAttr(style: Record<string, string>): string {
  const text = Object.entries(style)
    .map(([name, value]) => `${name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}:${value}`)
    .join(';')
  return text && ` style="${escapeHtml(text)}"`
}

/**
 * Items as HTML for other programs. Only colours the user chose are written:
 * the note's light ink would be invisible on their white page.
 */
export function itemsToHtml(items: readonly FreeformItem[]): string {
  return items.filter(item => item.runs.some(run => run.text.trim())).map((item) => {
    const style: Record<string, string> = { whiteSpace: 'pre-wrap' }
    if (item.fontSize) {
      style.fontSize = `${item.fontSize}px`
    }
    if (item.fontWeight) {
      style.fontWeight = String(item.fontWeight)
    }
    if (item.color) {
      style.color = item.color
    }
    const spans = item.runs.map(run => `<span${styleAttr(runStyle(run))}>${escapeHtml(run.text).replace(/\n/g, '<br>')}</span>`)
    return `<p${styleAttr(style)}>${spans.join('')}</p>`
  }).join('')
}
