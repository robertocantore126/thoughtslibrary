import type { FreeformShape } from './shapes'

/**
 * A freeform note: one sheet of paper holding shapes, text, pictures,
 * containers and the arrows between them. It is the native counterpart of
 * r-node's freeform topic: a board has no root and no mandatory tree.
 *
 * Coordinates are absolute board units. The paper has its own rectangle rather
 * than starting at 0,0, so growing it to the left or upwards is only a change
 * of that rectangle. Shifting every item instead would invalidate each stored
 * coordinate (undo snapshots, arrows, the camera) on every edge push.
 */

export const FREEFORM_SCHEMA_VERSION = 1

/**
 * A styled segment of a text. The text is rendered as a sequence of
 * runs: plain text plus per-run emphasis and color. A missing color inherits
 * the text color of the item.
 *
 * Block-level semantics (so pasted content keeps its spatial structure,
 * Draw.io-style): a run may open a paragraph gap, carry its own font size
 * (headings), or start a bullet-list item at a given nesting depth.
 */
export interface TextRun {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  /** CSS color; when absent the item's text color is used. */
  color?: string
  /** CSS background / highlight behind the run's glyphs (inline highlight). */
  backgroundColor?: string
  /** A CSS `font-family` stack, verbatim from the source. Absent = inherit. */
  fontFamily?: string
  /** Per-run font size in px (headings). Absent = the item's font size. */
  fontSize?: number
  /**
   * A background that fills the WHOLE paragraph block rather than just the
   * run's glyphs, plus the block's padding. Carried only on the
   * paragraph-opening run.
   */
  blockBackground?: string
  blockPadding?: number
  /** Extra vertical gap before this run's paragraph (past a block boundary). */
  paraGap?: boolean
  /** >0 → this run starts a bullet-list item at this depth (1 = top level). */
  listIndent?: number
  /**
   * Struck through. On the run, which is the level the user selects at.
   */
  strike?: boolean
}

export interface Pt {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type ItemKind = 'shape' | 'text' | 'picture' | 'container'
export type TextAlign = 'left' | 'center' | 'right'

/** A picture inside an item. `ratio` is width / height of the file itself. */
export interface ItemImage {
  /** Key in the freeform image store. */
  id: string
  ratio: number
  /** Drawn width inside a shape. A picture item uses its own box instead. */
  w: number
}

export interface FreeformItem {
  id: string
  kind: ItemKind
  /** Outline of a `shape` item. */
  shape?: FreeformShape
  /** Top-left corner. Ignored while `treeParentId` is set: the tree places it. */
  x: number
  y: number
  /** Absent on text that is as wide as its longest line. */
  w?: number
  /** A minimum: an item always grows to fit its own text. */
  h?: number
  runs: TextRun[]
  fontSize?: number
  fontWeight?: number
  align?: TextAlign
  color?: string
  fill?: string
  stroke?: string
  strokeWidth?: number
  /** Horizontal stretch of the text, set by a free transform (Ctrl+drag). */
  scaleX?: number
  /** Degrees, clockwise, around the centre. */
  rotation?: number
  image?: ItemImage
  /** The container this item sits in; it moves and is deleted with it. */
  containerId?: string
  /** Set on a Tab child: the item it hangs from. */
  treeParentId?: string
}

export type ConnectorStyle = 'straight' | 'curved' | 'elbow'
export type ArrowHead = 'none' | 'triangle' | 'open' | 'circle' | 'diamond'

/** Fraction of a box: 0,0 is its top-left corner, 1,1 its bottom-right. */
export type Anchor = Pt

export interface ArrowEnd {
  itemId: string
  /** Absent = floating: the end slides to the side facing the other box. */
  anchor?: Anchor
}

export interface FreeformArrow {
  id: string
  from: ArrowEnd
  to: ArrowEnd
  connector?: ConnectorStyle
  startHead?: ArrowHead
  endHead?: ArrowHead
  label?: string
  color?: string
  width?: number
  dashed?: boolean
}

export interface FreeformDoc {
  id: string
  schemaVersion: number
  paper: 'dark' | 'light'
  canvas: Rect
  /**
   * Where on the board its chart tile sits (the middle of the cover). The board
   * is drawn around the tile, at the chart's own scale.
   */
  tile: Pt
  /** Paint order, back to front. Also the sibling order of Tab children. */
  items: FreeformItem[]
  arrows: FreeformArrow[]
  updatedAt: number
}

/** A size measured from the rendered text. */
export interface Size {
  w: number
  h: number
}

export const CANVAS_DEFAULT_W = 720
export const CANVAS_DEFAULT_H = 480
export const CANVAS_MIN_W = 240
export const CANVAS_MIN_H = 160
export const CANVAS_MAX = 6000
/** The tile as the board sees it: its cover, and a line or two of title. */
export const TILE_SIZE = 130
export const TILE_TITLE_H = 24
/** Room kept between an item and the edge of the paper when it grows. */
export const CANVAS_PADDING = 16

export const DEFAULT_FONT_SIZE = 14
export const MIN_FONT_SIZE = 2
export const MAX_FONT_SIZE = 800
/** r-node's three text presets. */
export const TEXT_PRESETS = [
  { label: 'Normal', fontSize: 14, fontWeight: undefined },
  { label: 'Large', fontSize: 80, fontWeight: 600 },
  { label: 'Heading', fontSize: 200, fontWeight: 700 },
] as const

export const MIN_ITEM_SIZE = 16
/** Resizing snaps to this grid unless Alt is held. */
export const GRID = 10
/** Long pasted text gets a reading width instead of one endless line. */
export const PASTE_TEXT_WIDTH = 640
export const PICTURE_DEFAULT_W = 180
export const CONTAINER_SIZE: Size = { w: 260, h: 170 }
export const CONTAINER_TITLE_H = 30

/** Tab tree spacing. */
export const TREE_LEVEL_GAP = 60
export const TREE_SIBLING_GAP = 30

export const DEFAULT_ARROW_WIDTH = 1.5
