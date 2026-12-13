import { labelInset } from './shapes'
import {
  CANVAS_MAX,
  CANVAS_PADDING,
  CONTAINER_SIZE,
  CONTAINER_TITLE_H,
  DEFAULT_FONT_SIZE,
  type FreeformDoc,
  type FreeformItem,
  PICTURE_DEFAULT_W,
  type Pt,
  type Rect,
  type Size,
  TILE_SIZE,
  TILE_TITLE_H,
  TREE_LEVEL_GAP,
  TREE_SIBLING_GAP,
} from './types'

/** Space between a label and the outline around it. */
export const LABEL_PAD_X = 8
export const LABEL_PAD_Y = 4

/** Where an item's text goes inside its own box. */
export function labelArea(item: FreeformItem, size: Size): Rect {
  if (item.kind === 'text') {
    return { x: 0, y: 0, w: size.w, h: size.h }
  }
  if (item.kind === 'container') {
    return { x: LABEL_PAD_X, y: 0, w: Math.max(1, size.w - LABEL_PAD_X * 2), h: CONTAINER_TITLE_H }
  }
  const inset = labelInset(item.shape)
  const x = size.w * inset.l + LABEL_PAD_X
  const y = size.h * inset.t + LABEL_PAD_Y
  return {
    x,
    y,
    w: Math.max(1, size.w * (1 - inset.l - inset.r) - LABEL_PAD_X * 2),
    h: Math.max(1, size.h * (1 - inset.t - inset.b) - LABEL_PAD_Y * 2),
  }
}

/**
 * The drawn size of an item. `natural` is what its text measured on screen; a
 * shape grows with it and never clips it, which is why the stored height is a
 * minimum and not the height.
 */
export function itemSize(item: FreeformItem, natural?: Size): Size {
  if (item.kind === 'picture') {
    const w = item.w ?? PICTURE_DEFAULT_W
    return { w, h: item.h ?? w / (item.image?.ratio || 1) }
  }
  if (item.kind === 'container') {
    return { w: item.w ?? CONTAINER_SIZE.w, h: item.h ?? CONTAINER_SIZE.h }
  }
  if (item.kind === 'text') {
    const font = item.fontSize ?? DEFAULT_FONT_SIZE
    const w = item.w ?? Math.max(font * 0.6, (natural?.w ?? font) * (item.scaleX ?? 1))
    return { w, h: Math.max(item.h ?? 0, natural?.h ?? font * 1.35) }
  }
  const inset = labelInset(item.shape)
  const need = natural?.h ? (natural.h + LABEL_PAD_Y * 2) / (1 - inset.t - inset.b) : 0
  return { w: item.w ?? 120, h: Math.max(item.h ?? 60, need) }
}

/** Tab children by parent, in paint order. Dangling parents are ignored. */
export function treeChildren(items: readonly FreeformItem[]): Map<string, FreeformItem[]> {
  const ids = new Set(items.map(item => item.id))
  const out = new Map<string, FreeformItem[]>()
  for (const item of items) {
    if (!item.treeParentId || !ids.has(item.treeParentId)) {
      continue
    }
    const list = out.get(item.treeParentId)
    if (list) {
      list.push(item)
    }
    else {
      out.set(item.treeParentId, [item])
    }
  }
  return out
}

/**
 * Every item's rectangle. Free items sit at their stored position; Tab
 * children are placed by the tree, in a column centred on their parent, so a
 * branch keeps its shape when a label gets longer or its parent moves.
 */
export function layoutBoxes(items: readonly FreeformItem[], natural: ReadonlyMap<string, Size>): Map<string, Rect> {
  const children = treeChildren(items)
  const sizes = new Map(items.map(item => [item.id, itemSize(item, natural.get(item.id))]))
  const out = new Map<string, Rect>()
  const heights = new Map<string, number>()

  const heightOf = (id: string, seen: Set<string>): number => {
    const known = heights.get(id)
    if (known !== undefined) {
      return known
    }
    if (seen.has(id)) {
      return 0
    }
    seen.add(id)
    const kids = children.get(id) ?? []
    const column = kids.reduce((sum, kid) => sum + heightOf(kid.id, seen), 0) + Math.max(0, kids.length - 1) * TREE_SIBLING_GAP
    const height = Math.max(sizes.get(id)!.h, column)
    heights.set(id, height)
    return height
  }

  const place = (item: FreeformItem, x: number, y: number) => {
    const size = sizes.get(item.id)!
    out.set(item.id, { x, y, ...size })
    const kids = children.get(item.id) ?? []
    if (!kids.length) {
      return
    }
    const blocks = kids.map(kid => heightOf(kid.id, new Set()))
    const total = blocks.reduce((sum, block) => sum + block, 0) + (kids.length - 1) * TREE_SIBLING_GAP
    let top = y + size.h / 2 - total / 2
    kids.forEach((kid, index) => {
      if (!out.has(kid.id)) {
        const height = sizes.get(kid.id)!.h
        place(kid, x + size.w + TREE_LEVEL_GAP, top + (blocks[index] - height) / 2)
      }
      top += blocks[index] + TREE_SIBLING_GAP
    })
  }

  for (const item of items) {
    if (!item.treeParentId || !sizes.has(item.treeParentId)) {
      place(item, item.x, item.y)
    }
  }
  // Whatever is left hangs in a parent cycle. repairDoc breaks those on load;
  // one that still gets here is drawn where it was stored, never dropped.
  for (const item of items) {
    if (!out.has(item.id)) {
      out.set(item.id, { x: item.x, y: item.y, ...sizes.get(item.id)! })
    }
  }
  return out
}

/** The upright rectangle around a box turned by `degrees`. */
export function rotatedBounds(box: Rect, degrees = 0): Rect {
  if (!degrees) {
    return box
  }
  const angle = degrees * Math.PI / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const w = box.w * cos + box.h * sin
  const h = box.w * sin + box.h * cos
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

export function unionRects(rects: readonly Rect[]): Rect | null {
  if (!rects.length) {
    return null
  }
  const x = Math.min(...rects.map(rect => rect.x))
  const y = Math.min(...rects.map(rect => rect.y))
  const right = Math.max(...rects.map(rect => rect.x + rect.w))
  const bottom = Math.max(...rects.map(rect => rect.y + rect.h))
  return { x, y, w: right - x, h: bottom - y }
}

export function contentBounds(doc: Pick<FreeformDoc, 'items'>, boxes: ReadonlyMap<string, Rect>): Rect | null {
  const rects: Rect[] = []
  for (const item of doc.items) {
    const box = boxes.get(item.id)
    if (box) {
      rects.push(rotatedBounds(box, item.rotation))
    }
  }
  return unionRects(rects)
}

/** The part of the board its tile occupies. */
export function tileRect(tile: Pt): Rect {
  return { x: tile.x - TILE_SIZE / 2, y: tile.y - TILE_SIZE / 2, w: TILE_SIZE, h: TILE_SIZE + TILE_TITLE_H }
}

/**
 * The paper, grown in whichever direction an item passes its edge. Growth is
 * one way: pulling the item back does not shrink it, the corner handles do.
 */
export function grownCanvas(canvas: Rect, content: Rect | null): Rect {
  if (!content) {
    return canvas
  }
  const left = Math.min(canvas.x, content.x - CANVAS_PADDING)
  const top = Math.min(canvas.y, content.y - CANVAS_PADDING)
  const right = Math.max(canvas.x + canvas.w, content.x + content.w + CANVAS_PADDING)
  const bottom = Math.max(canvas.y + canvas.h, content.y + content.h + CANVAS_PADDING)
  // Content beyond the maximum stays reachable, so the limit only stops the
  // corner handles; an item is never left hanging off the paper.
  if (left === canvas.x && top === canvas.y && right === canvas.x + canvas.w && bottom === canvas.y + canvas.h) {
    return canvas
  }
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export type CanvasCorner = 'nw' | 'ne' | 'sw' | 'se'

/** The paper after dragging one corner, never smaller than what is on it. */
export function resizedCanvas(start: Rect, corner: CanvasCorner, dx: number, dy: number, content: Rect | null, min: Size): Rect {
  let left = start.x
  let top = start.y
  let right = start.x + start.w
  let bottom = start.y + start.h
  const pad = CANVAS_PADDING
  if (corner.includes('w')) {
    left = Math.max(right - CANVAS_MAX, Math.min(left + dx, right - min.w, content ? content.x - pad : Infinity))
  }
  else {
    right = Math.min(left + CANVAS_MAX, Math.max(right + dx, left + min.w, content ? content.x + content.w + pad : -Infinity))
  }
  if (corner.includes('n')) {
    top = Math.max(bottom - CANVAS_MAX, Math.min(top + dy, bottom - min.h, content ? content.y - pad : Infinity))
  }
  else {
    bottom = Math.min(top + CANVAS_MAX, Math.max(bottom + dy, top + min.h, content ? content.y + content.h + pad : -Infinity))
  }
  return { x: left, y: top, w: right - left, h: bottom - top }
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}

export function pointInRect(p: Pt, rect: Rect): boolean {
  return p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h
}

/** A point turned around a centre. */
export function rotatePoint(p: Pt, centre: Pt, degrees: number): Pt {
  const angle = degrees * Math.PI / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx = p.x - centre.x
  const dy = p.y - centre.y
  return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos }
}

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export interface ResizeOptions {
  /** Shift, and always for pictures. */
  keepRatio?: boolean
  /** 0 turns snapping off. */
  grid?: number
  min?: Size
  rotation?: number
}

/**
 * The box after dragging one of its eight handles by (dx, dy) board units.
 *
 * For a turned item the drag is read along the item's own axes, and the
 * opposite side is what stays put on screen: changing the size also moves the
 * centre the item turns around, so the result is shifted to compensate.
 */
export function resizeBox(start: Rect, handle: ResizeHandle, dx: number, dy: number, options: ResizeOptions = {}): Rect {
  const rotation = options.rotation ?? 0
  const min = options.min ?? { w: 16, h: 16 }
  const grid = options.grid ?? 0
  const local = rotation ? rotatePoint({ x: dx, y: dy }, { x: 0, y: 0 }, -rotation) : { x: dx, y: dy }
  const snap = (value: number) => grid ? Math.round(value / grid) * grid : value
  const west = handle.includes('w')
  const north = handle.includes('n')
  const horizontal = west || handle.includes('e')
  const vertical = north || handle.includes('s')

  let w = horizontal ? Math.max(min.w, snap(start.w + (west ? -local.x : local.x))) : start.w
  let h = vertical ? Math.max(min.h, snap(start.h + (north ? -local.y : local.y))) : start.h
  if (options.keepRatio && start.w > 0 && start.h > 0) {
    // The axis pulled further decides, and the other follows exactly: snapping
    // both would bend the ratio that was asked to hold.
    const fx = horizontal ? w / start.w : 0
    const fy = vertical ? h / start.h : 0
    const factor = Math.max(
      horizontal && vertical ? (Math.abs(fx - 1) > Math.abs(fy - 1) ? fx : fy) : Math.max(fx, fy),
      min.w / start.w,
      min.h / start.h,
    )
    w = start.w * factor
    h = start.h * factor
  }

  const x = west ? start.x + start.w - w : horizontal ? start.x : start.x + (start.w - w) / 2
  const y = north ? start.y + start.h - h : vertical ? start.y : start.y + (start.h - h) / 2
  const box = { x, y, w, h }
  if (!rotation) {
    return box
  }
  const before = { x: start.x + start.w / 2, y: start.y + start.h / 2 }
  const after = { x: x + w / 2, y: y + h / 2 }
  const turned = rotatePoint(after, before, rotation)
  return { x: turned.x - w / 2, y: turned.y - h / 2, w, h }
}
