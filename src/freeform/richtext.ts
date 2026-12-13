import type { TextRun } from './types'

/**
 * Rich text for the items of a freeform note.
 *
 * A text is a FLAT sequence of runs. There is no tree, no block model and no
 * second document: block structure rides on the runs themselves (`paraGap`
 * opens a paragraph, `listIndent` starts a bullet, `fontSize` carries a
 * heading), exactly as types.ts describes them.
 *
 * Everything in this file is pure. The only DOM contact is `DOMParser` inside
 * `runsFromHtml`, and even there the parsed tree is READ, never adopted into
 * the document — see the comment on that function.
 */

/** Marks a range toggle can address. Style-level marks live on `Style`. */
export type Mark = 'bold' | 'italic' | 'underline' | 'strike'

/**
 * Hard ceiling on a title built from pasted HTML, in plain-text characters.
 *
 * Someone will paste a 400-page document into a topic. Without a cap that
 * becomes a 40,000-run title which is re-measured, re-serialised and
 * re-rendered on every edit, and the map stops responding for reasons the
 * user cannot see. Generous enough that no real title reaches it.
 */
export const MAX_PASTE_CHARS = 2000

/** `font-weight` at or above this is bold, matching the CSS keyword `bold`. */
const BOLD_WEIGHT = 600

/**
 * Element nodeType. Spelled numerically because `Node` is not a global in
 * the test environment, and the constants are fixed by the DOM spec anyway.
 */
const ELEMENT_NODE = 1
const TEXT_NODE = 3

/** Tags whose subtree contributes nothing at all — not even its text. */
const SKIPPED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'META',
  'LINK',
  'TITLE',
  'HEAD',
  'NOSCRIPT',
  // Word's `<o:p>` office-namespace paragraph marker, and its `<xml>` island.
  'O:P',
  'XML',
])

/** r-node's heading sizes, for a text of the default size. */
const HEADING_SIZES: Record<string, number> = { H1: 26, H2: 21, H3: 18, H4: 16, H5: 15, H6: 14 }

/** Blocks a page sets apart with space above and below. */
const SPACED_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE'])

/** Blocks whose own paragraphs are not set apart. */
const TIGHT_TAGS = new Set(['LI', 'TD', 'TH'])

/** Blank text directly inside these is the source's indentation, not content. */
const STRUCTURE_TAGS = new Set(['TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'UL', 'OL'])

/** Tags that end the current paragraph when they open and when they close. */
const BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'LI',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'TR',
  'TABLE',
  'SECTION',
  'ARTICLE',
  'PRE',
])

/** The formatting carried down the tree while walking it. */
interface Marks {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string
  /** Inline (per-run) highlight, e.g. a `<mark>` or a highlighted `<span>`. */
  backgroundColor?: string
  /** The current block's fill, painted behind the whole paragraph. */
  blockBackground?: string
  /** Padding of the highlighted block, in px. */
  blockPadding?: number
  fontFamily?: string
  fontSize?: number
  listIndent?: number
}
/**
 * The background colour of an element, from either spelling a stylesheet or
 * an author hand-rolls. Word and Google Docs emit `background-color`, but
 * half the HTML pasted out of editors, email signatures and Draw.io exports
 * uses the `background` shorthand — `background:#fcdcd2`. Reading only the
 * longhand silently drops every one of those, so when the longhand is absent
 * the shorthand is consulted. A colour is anything that is not `transparent`
 * and is one of the self-describing forms (`#rrggbb`, `rgb()`, `rgba()`) —
 * matching a `url(...)` or a gradient with a regex-free allow-list keeps the
 * reader closed: a value we cannot render is safer dropped than half-surfaced.
 */
/**
 * The RESOLVED background of an element. `undefined` means the element made
 * no background declaration at all (so children keep whatever their parent
 * inherited); `{ clear: true }` means it explicitly asked for no background
 * (`transparent`), which must CANCEL a parent's highlight; `{ color }` is a
 * concrete fill.
 */
type BackgroundResult = { clear: true } | { color: string } | undefined

function readBackground(style: Record<string, string>): BackgroundResult {
  const longhand = style['background-color']
  if (longhand !== undefined) {
    return /^transparent$/i.test(longhand.trim()) ? { clear: true } : { color: longhand }
  }
  const shorthand = style.background
  if (!shorthand) {
    return undefined
  }
  const trimmed = shorthand.trim()
  if (/^transparent$/i.test(trimmed)) {
    return { clear: true }
  }
  const match = /#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%()+-]+\)/.exec(shorthand)
  return match ? { color: match[0] } : { clear: true }
}

/**
 * The horizontal padding (px) an element applies, from `padding` or one of
 * the `padding-*` longhands. r-node keeps a highlighted block's breathing
 * room, so the `<div style="padding:12px">` around a pasted section should
 * pad its fill too. Returns the SMALLEST edge so the fill never clips a side
 * where the author asked for more.
 */
function readPaddingPx(style: Record<string, string>): number | undefined {
  const sides: string[] = []
  const push = (k: string) => {
    const v = style[k]
    if (v && /\.?\d+\s*px$/.test(v.trim())) {
      sides.push(v.trim())
    }
  }
  for (const k of ['padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left']) {
    push(k)
  }
  if (sides.length === 0) {
    return undefined
  }
  // `padding` is a shorthand listing up to four lengths; take the smallest.
  const px = sides.flatMap(s => s.split(/\s+/)).map(part => Number.parseFloat(part)).filter(n => !Number.isNaN(n))
  return px.length ? Math.min(...px) : undefined
}

// ---------------------------------------------------------------------------
// Plain text <-> runs
// ---------------------------------------------------------------------------

/**
 * The plain-text projection, and the definition of `MindNode.title`.
 *
 * Block structure contributes nothing here: a `paraGap` run already carries
 * its own leading `\n` in `text` when the paragraph break is real text. This
 * is a pure concatenation on purpose — if it synthesised separators, the
 * offsets the editor hands to `toggleMark` would no longer index this string
 * and every range operation would land one character off per paragraph.
 */
export function runsToPlain(runs: TextRun[]): string {
  let out = ''
  for (const run of runs) {
    out += run.text
  }
  return out
}

/**
 * A plain string as runs.
 *
 * Empty text gives an EMPTY array rather than one empty run, so a blank title
 * normalises to `[]` and callers can test it with `.length`.
 */
export function plainToRuns(text: string): TextRun[] {
  return text ? [{ text }] : []
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/** The mark fields two adjacent runs must share to be merged into one. */
function sameFormatting(a: TextRun, b: TextRun): boolean {
  return a.bold === b.bold
    && a.italic === b.italic
    && a.underline === b.underline
    && a.strike === b.strike
    && a.color === b.color
    && a.backgroundColor === b.backgroundColor
    && a.blockBackground === b.blockBackground
    && a.blockPadding === b.blockPadding
    && a.fontFamily === b.fontFamily
    && a.fontSize === b.fontSize
    && a.paraGap === b.paraGap
    && a.listIndent === b.listIndent
}

/**
 * Drop empty runs, drop marks that are set to `false` or `undefined`, and
 * merge adjacent runs that carry identical formatting.
 *
 * Every mutating function in this file ends by calling it, and that is not
 * tidiness. `sizeKey` (cull.ts) serialises `titleRuns` to decide whether a
 * topic must be re-measured, so `{ text: 'a', bold: false }` and
 * `{ text: 'a' }` are the same title but different keys. Toggling bold on and
 * off ten times without this leaves twenty runs that all compare unequal and
 * re-measure the box each time.
 *
 * `paraGap` and `listIndent` are BLOCK properties: they mean "this run opens a
 * paragraph / a bullet at depth n". Two runs are only merged when they agree
 * on those too, or a bulleted line would be swallowed by the plain line above
 * it.
 */
export function normaliseRuns(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = []
  for (const run of runs) {
    if (!run.text) {
      continue
    }
    const clean: TextRun = { text: run.text }
    if (run.bold) {
      clean.bold = true
    }
    if (run.italic) {
      clean.italic = true
    }
    if (run.underline) {
      clean.underline = true
    }
    if (run.strike) {
      clean.strike = true
    }
    if (run.color) {
      clean.color = run.color
    }
    if (run.backgroundColor) {
      clean.backgroundColor = run.backgroundColor
    }
    if (run.blockBackground) {
      clean.blockBackground = run.blockBackground
    }
    if (run.blockPadding !== undefined) {
      clean.blockPadding = run.blockPadding
    }
    if (run.fontFamily) {
      clean.fontFamily = run.fontFamily
    }
    if (run.fontSize) {
      clean.fontSize = run.fontSize
    }
    if (run.paraGap) {
      clean.paraGap = true
    }
    if (run.listIndent && run.listIndent > 0) {
      clean.listIndent = run.listIndent
    }

    const last = out[out.length - 1]
    // A run that opens a block never merges backwards even when its marks
    // match: merging would erase the boundary it exists to mark.
    if (last && !clean.paraGap && sameFormatting(last, clean)) {
      last.text += clean.text
    }
    else {
      out.push(clean)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Range edits
// ---------------------------------------------------------------------------

/**
 * Split `runs` so that plain-text offsets `start` and `end` fall on run
 * boundaries, then hand the caller each run together with whether it lies
 * inside the range.
 *
 * Offsets are plain-text offsets into `runsToPlain(runs)` — the only
 * coordinate system a DOM `Selection` can be reduced to without teaching
 * every caller about run splitting. Converting once, here, is why the three
 * range functions below are four lines each.
 *
 * A run that opens a block keeps `paraGap`/`listIndent` on its FIRST piece
 * only: the boundary belongs to the start of the paragraph, and copying it
 * onto the tail would open a second paragraph mid-word.
 */
function mapRange(
  runs: TextRun[],
  start: number,
  end: number,
  apply: (run: TextRun) => TextRun,
): TextRun[] {
  const lo = Math.max(0, Math.min(start, end))
  const hi = Math.max(start, end)
  if (hi <= lo) {
    return normaliseRuns(runs)
  }

  const out: TextRun[] = []
  let cursor = 0
  for (const run of runs) {
    const runStart = cursor
    const runEnd = cursor + run.text.length
    cursor = runEnd

    // Entirely outside the range.
    if (runEnd <= lo || runStart >= hi) {
      out.push({ ...run })
      continue
    }

    const headLen = Math.max(0, lo - runStart)
    const tailStart = Math.max(0, Math.min(run.text.length, hi - runStart))

    if (headLen > 0) {
      out.push({ ...run, text: run.text.slice(0, headLen) })
    }

    const middle: TextRun = { ...run, text: run.text.slice(headLen, tailStart) }
    if (headLen > 0) {
      delete middle.paraGap
      delete middle.listIndent
    }
    out.push(apply(middle))

    if (tailStart < run.text.length) {
      const tail: TextRun = { ...run, text: run.text.slice(tailStart) }
      delete tail.paraGap
      delete tail.listIndent
      out.push(tail)
    }
  }
  return normaliseRuns(out)
}

/** Every character in `[start, end)` that already carries `mark`. */
function rangeHasMark(runs: TextRun[], start: number, end: number, mark: Mark): boolean {
  const lo = Math.max(0, Math.min(start, end))
  const hi = Math.max(start, end)
  let cursor = 0
  let sawAny = false
  for (const run of runs) {
    const runStart = cursor
    const runEnd = cursor + run.text.length
    cursor = runEnd
    if (runEnd <= lo || runStart >= hi) {
      continue
    }
    sawAny = true
    if (!run[mark]) {
      return false
    }
  }
  return sawAny
}

/**
 * Toggle `mark` over a plain-text range.
 *
 * A toggle over a range, not per run: if EVERY character in the range already
 * has the mark it is removed, otherwise it is added everywhere. Per-run
 * toggling would invert a partly-bold selection into its photographic
 * negative, which is what everyone expects least.
 */
export function toggleMark(
  runs: TextRun[],
  start: number,
  end: number,
  mark: Mark,
): TextRun[] {
  const remove = rangeHasMark(runs, start, end, mark)
  return mapRange(runs, start, end, run => ({ ...run, [mark]: !remove }))
}

// ---------------------------------------------------------------------------
// HTML in
// ---------------------------------------------------------------------------

/**
 * One `style` attribute as a lowercase property map.
 *
 * The raw attribute is parsed here rather than read back off `element.style`,
 * because the CSSOM normalises values (and drops the ones it does not know)
 * differently in each engine. The attribute string is the same everywhere, so
 * a fixture that passes in the test parses identically in the browser.
 */
function parseStyleAttr(value: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!value) {
    return out
  }
  for (const decl of value.split(';')) {
    const colon = decl.indexOf(':')
    if (colon < 0) {
      continue
    }
    const prop = decl.slice(0, colon).trim().toLowerCase()
    const val = decl.slice(colon + 1).trim()
    if (prop && val) {
      out[prop] = val
    }
  }
  return out
}

/**
 * How an element changes the formatting of everything beneath it.
 *
 * The inline style is consulted BEFORE the tag, and that ordering is the
 * whole reason Google Docs pastes survive: Docs wraps its entire clipboard
 * payload in `<b style="font-weight:normal">`, so a walk that trusts `<b>`
 * reads the whole document as bold. An explicit `font-weight` always wins
 * over the tag that carries it.
 */
function marksForElement(tag: string, style: Record<string, string>, inherited: Marks): Marks {
  const next: Marks = { ...inherited }

  const weight = style['font-weight']
  if (weight) {
    const numeric = Number.parseInt(weight, 10)
    next.bold = Number.isNaN(numeric) ? weight === 'bold' || weight === 'bolder' : numeric >= BOLD_WEIGHT
  }
  else if (tag === 'B' || tag === 'STRONG') {
    next.bold = true
  }

  const fontStyle = style['font-style']
  if (fontStyle) {
    next.italic = fontStyle === 'italic' || fontStyle === 'oblique'
  }
  else if (tag === 'I' || tag === 'EM') {
    next.italic = true
  }

  // `text-decoration` is a shorthand, so both marks are read out of the one
  // value and an explicit `none` clears whatever a parent tag set.
  const decoration = style['text-decoration'] ?? style['text-decoration-line']
  if (decoration) {
    next.underline = decoration.includes('underline')
    next.strike = decoration.includes('line-through')
  }
  if (tag === 'U' || tag === 'INS') {
    next.underline = true
  }
  if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') {
    next.strike = true
  }

  if (style.color) {
    next.color = style.color
  }

  // Highlight: the background behind the glyphs. The colour is read from
  // either spelling. Two kinds exist, mirroring r-node: a BLOCK element's
  // background fills the whole paragraph behind the text (carried separately
  // as `blockBackground` so the topic paints a filled box, not per-glyph
  // strips), while an INLINE element's (`<mark>`, highlighted `<span>`) is a
  // per-run wallpaper. An explicit `transparent` cancels a parent highlight.
  const background = readBackground(style)
  if (background !== undefined) {
    const value = 'clear' in background ? undefined : background.color
    if (BLOCK_TAGS.has(tag)) {
      next.blockBackground = value
      // The block's padding becomes breathing room inside the filled box.
      next.blockPadding = value !== undefined ? readPaddingPx(style) : undefined
      // A block fill must not ALSO paint per-glyph strips over itself.
      next.backgroundColor = undefined
    }
    else {
      next.backgroundColor = value
    }
  }

  // Font-face is inherited the same way the other marks are: an element with
  // no `font-family` declaration keeps the parent's, one with a declaration
  // overrides it, and `inherit` explicitly cancels back to the theme default.
  const declaredFamily = style['font-family']
  if (declaredFamily !== undefined) {
    next.fontFamily = /^inherit$/i.test(declaredFamily.trim()) ? undefined : declaredFamily.trim()
  }

  // Headings keep the node's own size and just turn BOLD — r-node stores an
  // `h1` as bold at the topic's font-size with no per-run size bump, and the
  // measure/export/editor must all draw the same thing. A fixed size table
  // would push every pasted heading off the node's rhythm.
  const heading = /^H[1-6]$/.test(tag)
  if (heading) {
    next.bold = next.bold ?? true
  }

  return next
}

/** Collapse HTML whitespace the way a browser renders it outside `<pre>`. */
function collapseWhitespace(text: string): string {
  return text.replace(/[\t\n\r ]+/g, ' ')
}

/**
 * The only DOM surface this file reads. Spelled out structurally rather than
 * as `Node`, because it is the sanitisation argument in type form: six
 * members, none of which can carry executable content out of the parsed
 * document and into ours.
 */
export interface DomLike {
  nodeType: number
  nodeValue?: string | null
  tagName?: string
  childNodes?: ArrayLike<DomLike>
  getAttribute?: (name: string) => string | null
}

/**
 * A pending line break. The distinction is the whole difference between a
 * `<br>` and a `<p>`: both put a `\n` in the plain text, but only the block
 * one sets `paraGap`, which is what opens the extra vertical space when the
 * topic renders (§A.1). Treating `<br>` as a paragraph would turn every
 * wrapped Word line into a gap.
 */
type PendingBreak = 'soft' | 'block' | null

interface WalkState {
  runs: TextRun[]
  chars: number
  /** Characters kept before the rest is dropped. */
  limit: number
  truncated: boolean
  pendingBreak: PendingBreak
  /** No text has been emitted yet, so a pending break would open on nothing. */
  started: boolean
  /** Text is inside a `pre`-like context: its whitespace is content. */
  preserveWhitespace: boolean
  /** Set when reading for a note, whose text holds its own layout. */
  note?: NoteState
}

/**
 * A note has no paragraph model: the space between paragraphs, the bullets,
 * the numbers and the tabs between cells are characters of its text.
 */
interface NoteState {
  /** The pending break leaves an empty line. */
  wide: boolean
  /** Bullet or number waiting for the first text of its list item. */
  marker: string
  /** The lists around here, innermost last; `next` is null for bullets. */
  lists: { next: number | null }[]
  /** Depth of the Word list paragraph being read: Word writes no list tags. */
  wordLevel: number
  /** Depth of list items and cells, whose paragraphs are not set apart. */
  tight: number
  /** Cells opened in this row, tabs not yet written, and whether it has text. */
  cells: number
  tabs: number
  rowHasText: boolean
}

/** Whether a block asks for no space on one side, as Google Docs lines do. */
function hasNoMargin(style: Record<string, string>, side: 'top' | 'bottom'): boolean {
  const parts = style.margin?.split(/\s+/) ?? []
  const value = style[`margin-${side}`] ?? (side === 'top' ? parts[0] : parts[2] ?? parts[0])
  return value !== undefined && Number.parseFloat(value) === 0
}

/** Whether a block's own style asks for visible space on one side. */
function hasSpace(style: Record<string, string>, side: 'top' | 'bottom'): boolean {
  return ['margin', 'padding'].some((name) => {
    const parts = style[name]?.trim().split(/\s+/) ?? []
    const value = style[`${name}-${side}`] ?? (side === 'top' ? parts[0] : parts[2] ?? parts[0])
    return Number.parseFloat(value ?? '') >= 6
  })
}

/** A short line that is bold from end to end: a heading in all but its tag. */
function isBoldLine(node: DomLike): boolean {
  const text = plainText(node).trim()
  const bold = (part: DomLike, inherited: boolean): boolean => {
    if (part.nodeType === TEXT_NODE) {
      return inherited || !part.nodeValue?.trim()
    }
    if (part.nodeType !== ELEMENT_NODE) {
      return true
    }
    const tag = String(part.tagName ?? '').toUpperCase()
    if (part !== node && (BLOCK_TAGS.has(tag) || tag === 'BR')) {
      return false
    }
    const now = marksForElement(tag, parseStyleAttr(part.getAttribute?.('style') ?? null), { bold: inherited }).bold ?? false
    return Array.from(part.childNodes ?? []).every(child => bold(child, now))
  }
  return text.length > 0 && text.length <= 80 && bold(node, false)
}

function plainText(node: DomLike): string {
  return node.nodeType === TEXT_NODE
    ? node.nodeValue ?? ''
    : Array.from(node.childNodes ?? []).map(plainText).join('')
}

/** The characters owed before the next text: line breaks, then tabs or a bullet. */
function takeLead(state: WalkState, note: NoteState): string {
  // A paragraph inside the next cell of a row does not start a line.
  const sameRow = note.tabs > 0 && note.rowHasText
  const breaks = !state.started || !state.pendingBreak || sameRow ? '' : note.wide ? '\n\n' : '\n'
  const lead = breaks + '\t'.repeat(note.tabs) + note.marker
  Object.assign(note, { wide: false, marker: '', tabs: 0, rowHasText: true })
  state.pendingBreak = null
  return lead
}

/** What an element means for the layout of a note. False skips its contents. */
function openForNote(
  state: WalkState,
  note: NoteState,
  node: DomLike,
  tag: string,
  style: Record<string, string>,
  marks: Marks,
  read: (name: string) => string | null,
): boolean {
  const wordList = style['mso-list'] ?? ''
  if (/^ignore$/i.test(wordList)) {
    // Word's own bullet, drawn with a symbol font: "·", "o" or "§".
    const marker = plainText(node).trim()
    note.marker = `${'  '.repeat(Math.max(0, note.wordLevel - 1))}${/^\w+[.)]$/.test(marker) ? marker : '•'} `
    return false
  }
  const level = /\blevel(\d)/i.exec(wordList)
  if (level) {
    note.wordLevel = Number(level[1])
  }

  const headingTag = read('role') === 'heading' ? `H${read('aria-level') ?? 2}` : tag
  const isHeading = headingTag in HEADING_SIZES
  if (isHeading) {
    marks.fontSize = HEADING_SIZES[headingTag]
    marks.bold ??= true
  }
  if (tag === 'FONT' && !style.color) {
    marks.color = read('color') ?? marks.color
  }
  if (tag === 'MARK' && !marks.backgroundColor) {
    marks.backgroundColor = '#ffe066'
  }

  const headsText = isHeading || ((tag === 'P' || tag === 'DIV') && isBoldLine(node))
  if (state.started && note.tight === 0 && (headsText || isSetApart(note, tag, style, read, 'top'))) {
    note.wide = true
  }
  if (tag === 'UL' || tag === 'OL') {
    note.lists.push({ next: tag === 'OL' ? Number.parseInt(read('start') ?? '1', 10) || 1 : null })
  }
  if (tag === 'LI') {
    const list = note.lists[note.lists.length - 1] ?? { next: null }
    const marker = list.next === null ? '•' : `${list.next++}.`
    note.marker = `${'  '.repeat(Math.max(0, note.lists.length - 1))}${marker} `
  }
  if (tag === 'TR') {
    Object.assign(note, { cells: 0, tabs: 0, rowHasText: false })
  }
  if (tag === 'TD' || tag === 'TH') {
    note.tabs += note.cells++ > 0 ? 1 : 0
  }
  if (TIGHT_TAGS.has(tag)) {
    note.tight++
  }
  return true
}

function closeForNote(
  state: WalkState,
  note: NoteState,
  tag: string,
  style: Record<string, string>,
  read: (name: string) => string | null,
) {
  if (TIGHT_TAGS.has(tag)) {
    note.tight--
  }
  if (tag === 'LI') {
    note.marker = ''
  }
  if (tag === 'UL' || tag === 'OL') {
    note.lists.pop()
  }
  if (state.started && isSetApart(note, tag, style, read, 'bottom')) {
    note.wide = true
  }
}

/** Whether an empty line belongs on one side of this block. */
function isSetApart(
  note: NoteState,
  tag: string,
  style: Record<string, string>,
  read: (name: string) => string | null,
  side: 'top' | 'bottom',
): boolean {
  if (note.tight > 0 || !BLOCK_TAGS.has(tag) || TIGHT_TAGS.has(tag) || tag === 'TR' || (read('class') ?? '').startsWith('MsoList')) {
    return false
  }
  return hasSpace(style, side) || (SPACED_TAGS.has(tag) && !hasNoMargin(style, side))
}

/** Append text under the current marks, honouring the paste cap. */
function pushText(state: WalkState, text: string, marks: Marks) {
  if (state.truncated || !text) {
    return
  }

  if (state.note) {
    const lead = takeLead(state, state.note)
    const kept = text.slice(0, Math.max(0, state.limit - state.chars - lead.length))
    state.truncated = kept.length < text.length
    state.started = true
    state.chars += lead.length + kept.length
    const { bold, italic, underline, strike, color, backgroundColor, fontSize } = marks
    // The lead is a run of its own: a bullet is not underlined with its text.
    state.runs.push({ text: lead }, { text: kept, bold, italic, underline, strike, color, backgroundColor, fontSize })
    return
  }

  // A pending break becomes a real `\n` in the text. The newline is
  // deliberate: the plain projection is what the rest of the product reads,
  // and a paragraph that vanished from `node.title` would make a pasted list
  // one unreadable line everywhere except the map. The topic box is already
  // `white-space: pre-wrap`, so it renders with no new mechanism.
  const breaking = state.started ? state.pendingBreak : null
  // True when this text opens a paragraph: either the very first run of the
  // title or a run after a block boundary. Block fill/padding sit on the
  // opening run of each paragraph, so even the first paragraph must carry them.
  const opensPara = !state.started || breaking === 'block'
  let body = breaking ? `\n${text}` : text

  // The cap counts the boundary newline too, so the result never exceeds it.
  const room = state.limit - state.chars
  if (body.length > room) {
    body = body.slice(0, Math.max(0, room))
    state.truncated = true
  }
  if (!body || body === '\n') {
    return
  }

  const run: TextRun = { text: body }
  if (breaking === 'block') {
    run.paraGap = true
  }
  if (marks.bold) {
    run.bold = true
  }
  if (marks.italic) {
    run.italic = true
  }
  if (marks.underline) {
    run.underline = true
  }
  if (marks.strike) {
    run.strike = true
  }
  if (marks.color) {
    run.color = marks.color
  }
  // A paragraph-opening run carries the BLOCK's fill and padding so the
  // renderer can paint one filled box behind the whole paragraph (r-node).
  // The inline `backgroundColor` wallpaper is emitted only when it genuinely
  // differs from that fill — under a block fill, per-glyph strips would paint
  // over the box — and is dropped from the opening run entirely.
  if (opensPara && marks.blockBackground) {
    run.blockBackground = marks.blockBackground
    if (marks.blockPadding !== undefined) {
      run.blockPadding = marks.blockPadding
    }
  }
  else if (marks.backgroundColor && marks.backgroundColor !== marks.blockBackground) {
    run.backgroundColor = marks.backgroundColor
  }
  if (marks.fontFamily) {
    run.fontFamily = marks.fontFamily
  }
  if (marks.fontSize) {
    run.fontSize = marks.fontSize
  }
  if (marks.listIndent) {
    run.listIndent = marks.listIndent
  }

  state.pendingBreak = null
  state.started = true
  state.chars += body.length
  state.runs.push(run)
}

/** `white-space` values under which the source's own spacing is content. */
function preservesWhitespace(tag: string, style: Record<string, string>): boolean | undefined {
  const value = style['white-space']
  if (value) {
    return value !== 'normal' && value !== 'nowrap'
  }
  return tag === 'PRE' ? true : undefined
}

function walk(node: DomLike, marks: Marks, state: WalkState, listDepth: number) {
  if (state.truncated) {
    return
  }

  if (node.nodeType === TEXT_NODE) {
    const raw = node.nodeValue ?? ''
    if (state.preserveWhitespace) {
      // The editor's own content: its newlines ARE the paragraph breaks, so
      // collapsing here would silently flatten a multi-line title on commit.
      pushText(state, raw, marks)
      return
    }
    const text = collapseWhitespace(raw)
    // Whitespace-only text between block tags is layout, not content.
    const atStart = state.pendingBreak !== null || !state.started || !!state.note?.marker || !!state.note?.tabs
    if (!text.trim() && atStart) {
      return
    }
    pushText(state, state.note && atStart ? text.trimStart() : text, marks)
    return
  }

  if (node.nodeType !== ELEMENT_NODE) {
    return
  }

  const tag = String(node.tagName ?? '').toUpperCase()
  // Not a blocklist of dangerous tags but the inverse: only the tags below
  // contribute meaning, everything unknown contributes its TEXT and nothing
  // else. `<script>` and friends contribute not even that.
  if (SKIPPED_TAGS.has(tag)) {
    return
  }

  const getAttribute = node.getAttribute
  const read = (name: string): string | null => (getAttribute ? getAttribute.call(node, name) : null)

  if (tag === 'BR') {
    // A second break in a row is an empty line.
    if (state.note && state.pendingBreak) {
      state.note.wide = true
    }
    // A `<br>` never upgrades an already-pending block break to a soft one.
    state.pendingBreak = state.pendingBreak ?? 'soft'
    return
  }

  const isBlock = BLOCK_TAGS.has(tag)
  if (isBlock && state.started) {
    state.pendingBreak = 'block'
  }

  const style = parseStyleAttr(read('style'))
  const nextMarks = marksForElement(tag, style, marks)
  const { note } = state
  if (note && !openForNote(state, note, node, tag, style, nextMarks, read)) {
    return
  }
  const nextDepth = tag === 'UL' || tag === 'OL' ? listDepth + 1 : listDepth
  if (tag === 'LI') {
    // Depth 1 for a top-level list: `listIndent > 0` is what makes it a
    // bullet at all, so an `<li>` outside any list still reads as one.
    nextMarks.listIndent = Math.max(1, listDepth)
  }

  // The two `data-` hints below exist only on markup THIS module's editor
  // built. Bullet depth and a heading size have no faithful inverse in
  // generic HTML — inferring a run's font size back out of a `font-size`
  // declaration would give every Google Docs span an 11pt size it never
  // meant, and a bullet rendered as CSS carries no `<li>` to count. So the
  // editor states them outright and the reader trusts them, while a pasted
  // document, which carries neither, still goes through pure inference.
  const indentHint = Number.parseInt(read('data-indent') ?? '', 10)
  if (!Number.isNaN(indentHint)) {
    nextMarks.listIndent = indentHint > 0 ? indentHint : undefined
  }
  const sizeHint = Number.parseFloat(read('data-fs') ?? '')
  if (!Number.isNaN(sizeHint) && sizeHint > 0) {
    nextMarks.fontSize = sizeHint
  }
  const preserve = preservesWhitespace(tag, style)
  const outerPreserve = state.preserveWhitespace
  if (preserve !== undefined) {
    state.preserveWhitespace = preserve
  }

  for (const child of Array.from(node.childNodes ?? [])) {
    if (note && child.nodeType === TEXT_NODE && STRUCTURE_TAGS.has(tag) && !child.nodeValue?.trim()) {
      continue
    }
    walk(child, nextMarks, state, nextDepth)
    if (state.truncated) {
      break
    }
  }

  state.preserveWhitespace = outerPreserve
  if (note) {
    closeForNote(state, note, tag, style, read)
  }

  if (isBlock) {
    state.pendingBreak = 'block'
  }
}

/**
 * Runs from a live DOM subtree, using the same walk the paste path uses.
 *
 * The title editor commits through this: its content is real DOM the browser
 * has been mutating as the user typed, so it cannot be read back as a string
 * without first serialising markup that would then have to be re-parsed.
 * Sharing the walk is the point — a second reader would drift from the paste
 * path and the two would disagree about the same markup.
 *
 * `preserveWhitespace` is on for the editor because its box is
 * `white-space: pre-wrap`: the newlines the user typed are content, and
 * collapsing them would flatten a multi-line title on every commit.
 */
export function runsFromDom(root: DomLike, preserveWhitespace = false, limit = MAX_PASTE_CHARS, note = false): TextRun[] {
  const state: WalkState = {
    runs: [],
    chars: 0,
    limit,
    truncated: false,
    pendingBreak: null,
    started: false,
    preserveWhitespace,
    note: note
      ? { wide: false, marker: '', lists: [], wordLevel: 1, tight: 0, cells: 0, tabs: 0, rowHasText: false }
      : undefined,
  }
  walk(root, {}, state, 0)
  return normaliseRuns(state.runs)
}

/**
 * Runs from a `text/html` clipboard payload — Word, Google Docs, Draw.io.
 *
 * The parsed document is READ and thrown away. Nothing from `html` is ever
 * inserted into the live document: no `v-html`, no `insertAdjacentHTML`, not
 * even into a detached node that is later re-attached. `DOMParser` with
 * `text/html` builds an inert document (scripts do not run, `src` is not
 * fetched), the walk copies out text and a fixed set of formatting facts, and
 * the renderer builds its OWN spans from those facts. That is what makes the
 * sanitisation total rather than a blocklist someone has to keep ahead of
 * every new element — an unknown tag cannot smuggle anything through a path
 * that only ever reads `nodeValue` and six CSS properties.
 *
 * With `note` the layout of the page is written into the text itself, for a
 * reader with no paragraphs or lists of its own (see NoteState).
 *
 * Returns `[]` when the payload has no text, so a caller can fall back to the
 * `text/plain` flavour.
 */
export function runsFromHtml(html: string, limit = MAX_PASTE_CHARS, note = false): TextRun[] {
  if (!html) {
    return []
  }
  const Parser = (globalThis as { DOMParser?: typeof DOMParser }).DOMParser
  if (!Parser) {
    // No parser (a non-DOM host): the payload's text is better than nothing,
    // and stripping tags with a regex here would be the blocklist this
    // function exists to avoid, so the whole string is treated as plain.
    return normaliseRuns(plainToRuns(html.slice(0, limit)))
  }

  const doc = new Parser().parseFromString(html, 'text/html')
  const root = (doc?.body ?? doc?.documentElement) as DomLike | undefined
  return root ? runsFromDom(root, false, limit, note) : []
}

// ---------------------------------------------------------------------------
// Runs out — shared by the two renderers
// ---------------------------------------------------------------------------

/**
 * A run's marks as inline CSS, for whichever renderer is drawing it.
 *
 * Returned as a style object rather than applied, so the Vue template and the
 * editor's `createElement` path share one answer. If these two ever disagreed
 * the user would watch their formatting change the moment they opened the
 * editor over it.
 */
export function runStyle(run: TextRun): Record<string, string> {
  const style: Record<string, string> = {}
  if (run.bold) {
    style.fontWeight = '700'
  }
  if (run.italic) {
    style.fontStyle = 'italic'
  }
  // One declaration, because two `text-decoration` rules do not combine —
  // the second would silently drop the first on a word that is both.
  const decoration = [run.underline ? 'underline' : '', run.strike ? 'line-through' : '']
    .filter(Boolean)
    .join(' ')
  if (decoration) {
    style.textDecoration = decoration
  }
  if (run.color) {
    style.color = run.color
  }
  if (run.backgroundColor) {
    style.backgroundColor = run.backgroundColor
    // A highlight is wallpaper behind the text: the box must not inherit it
    // past the run' glyphs when a topic resizes, but on a light map the
    // wallpaper needs its own padding so the highlight is readable, not flush
    // against the letters.
    style.padding = '0 1px'
  }
  if (run.fontFamily) {
    style.fontFamily = run.fontFamily
  }
  if (run.fontSize) {
    style.fontSize = `${run.fontSize}px`
  }
  return style
}
