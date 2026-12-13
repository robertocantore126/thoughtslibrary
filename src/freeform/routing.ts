import type { Anchor, ArrowHead, ConnectorStyle, Pt, Rect } from './types'
import { type Bezier3, bezierEnterRect, bezierExitRect, bezierPoint, bezierSlice, segmentExitRect } from '../mindmap/geometry'

/**
 * Arrow routes between two boxes, ported from r-node (src/layout/relationship.ts)
 * so an arrow drawn here bends the way it does there.
 */

/** How far an elbow line runs straight out of a box before it may turn. */
const ELBOW_STUB = 20
/** Clearance kept from a box an elbow line goes around. */
const CLEAR = 12
/** Only boxes this close to the two ends can be in the way. */
const NEAR = 200
export const ARROW_LEN = 9
const ARROW_HALF_ANGLE = 0.42

export interface ArrowGeometry {
  connector?: ConnectorStyle
  fromAnchor?: Anchor
  toAnchor?: Anchor
}

export interface ArrowRoute {
  /** SVG path data of the line. */
  d: string
  /** `from` is the point the line arrives from, which gives the head its angle. */
  start: { from: Pt, tip: Pt }
  end: { from: Pt, tip: Pt }
  /** Where the label sits. */
  mid: Pt
}

export function anchorPoint(box: Rect, anchor: Anchor): Pt {
  return { x: box.x + box.w * anchor.x, y: box.y + box.h * anchor.y }
}

/** Outward direction of the side an anchor lies on. */
export function anchorNormal(anchor: Anchor): Pt {
  const distances: [number, Pt][] = [
    [anchor.x, { x: -1, y: 0 }],
    [1 - anchor.x, { x: 1, y: 0 }],
    [anchor.y, { x: 0, y: -1 }],
    [1 - anchor.y, { x: 0, y: 1 }],
  ]
  return distances.reduce((best, entry) => (entry[0] < best[0] ? entry : best))[1]
}

/** The middle of the side of `box` that faces `toward`. */
export function facingAnchor(box: Rect, toward: Pt): Anchor {
  const dx = toward.x - (box.x + box.w / 2)
  const dy = toward.y - (box.y + box.h / 2)
  // Compared in box proportions: a wide, flat box has its long sides facing
  // most of the plane above and below it.
  if (Math.abs(dx) * box.h >= Math.abs(dy) * box.w) {
    return dx >= 0 ? { x: 1, y: 0.5 } : { x: 0, y: 0.5 }
  }
  return dy >= 0 ? { x: 0.5, y: 1 } : { x: 0.5, y: 0 }
}

/**
 * Where an arrow dropped at `p` should attach: the nearest side's midpoint or
 * corner when the pointer is near one, the plain spot on the border otherwise,
 * and no anchor at all (a floating end) in the middle of the box.
 */
export function anchorAt(box: Rect, p: Pt, snap = 10): Anchor | undefined {
  const u = box.w ? (p.x - box.x) / box.w : 0.5
  const v = box.h ? (p.y - box.y) / box.h : 0.5
  if (u > 0.25 && u < 0.75 && v > 0.25 && v < 0.75) {
    return undefined
  }
  const clamp = (n: number) => Math.max(0, Math.min(1, n))
  const left = clamp(u) * box.w
  const right = clamp(1 - u) * box.w
  const top = clamp(v) * box.h
  const bottom = clamp(1 - v) * box.h
  const nearest = Math.min(left, right, top, bottom)
  let anchor: Anchor
  if (nearest === left) {
    anchor = { x: 0, y: clamp(v) }
  }
  else if (nearest === right) {
    anchor = { x: 1, y: clamp(v) }
  }
  else if (nearest === top) {
    anchor = { x: clamp(u), y: 0 }
  }
  else {
    anchor = { x: clamp(u), y: 1 }
  }
  for (const stop of [0, 0.5, 1]) {
    if (Math.abs(anchor.x - stop) * box.w <= snap) {
      anchor = { ...anchor, x: stop }
    }
    if (Math.abs(anchor.y - stop) * box.h <= snap) {
      anchor = { ...anchor, y: stop }
    }
  }
  return anchor
}

/** Drop duplicates and interior points that sit on a straight run. */
function simplify(points: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (last && Math.abs(last.x - p.x) < 1e-6 && Math.abs(last.y - p.y) < 1e-6) {
      continue
    }
    out.push(p)
    while (out.length >= 3) {
      const [a, b, c] = out.slice(-3)
      if (Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)) > 1e-6) {
        break
      }
      out.splice(out.length - 2, 1)
    }
  }
  return out
}

function stubEnd(p: Pt, normal: Pt): Pt {
  return { x: p.x + normal.x * ELBOW_STUB, y: p.y + normal.y * ELBOW_STUB }
}

/** Orthogonal route: a stub out of each box, then one or two bends. */
export function elbowPoints(p0: Pt, n0: Pt, p3: Pt, n3: Pt): Pt[] {
  const s = stubEnd(p0, n0)
  const e = stubEnd(p3, n3)
  let middle: Pt[]
  if (n0.x !== 0 && n3.x !== 0) {
    const x = (s.x + e.x) / 2
    middle = [{ x, y: s.y }, { x, y: e.y }]
  }
  else if (n0.x === 0 && n3.x === 0) {
    const y = (s.y + e.y) / 2
    middle = [{ x: s.x, y }, { x: e.x, y }]
  }
  else {
    middle = n0.x !== 0 ? [{ x: e.x, y: s.y }] : [{ x: s.x, y: e.y }]
  }
  return simplify([p0, s, ...middle, e, p3])
}

/** Does an axis-aligned segment pass through the inside of a box? */
function cutsRect(p: Pt, q: Pt, r: Rect): boolean {
  const pad = 2 // Touching an edge is not crossing it.
  const x0 = r.x + pad
  const x1 = r.x + r.w - pad
  const y0 = r.y + pad
  const y1 = r.y + r.h - pad
  if (Math.abs(p.y - q.y) < 1e-6) {
    return p.y > y0 && p.y < y1 && Math.max(p.x, q.x) > x0 && Math.min(p.x, q.x) < x1
  }
  return p.x > x0 && p.x < x1 && Math.max(p.y, q.y) > y0 && Math.min(p.y, q.y) < y1
}

function routeCost(points: Pt[], obstacles: readonly Rect[]): number {
  let hits = 0
  let length = 0
  for (let i = 1; i < points.length; i++) {
    length += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y)
    hits += obstacles.filter(rect => cutsRect(points[i - 1], points[i], rect)).length
  }
  return hits * 100000 + length + (points.length - 2) * 30
}

const SIDES: Anchor[] = [{ x: 0.5, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0, y: 0.5 }]

/**
 * The best elbow route among every side each floating end may leave from, with
 * the middle leg at its natural place or moved just past a box in the way.
 * Crossing fewer boxes wins, then shorter, then fewer bends.
 */
function routeAround(geometry: ArrowGeometry, a: Rect, b: Rect, obstacles: readonly Rect[]): Pt[] {
  const minX = Math.min(a.x, b.x) - NEAR
  const maxX = Math.max(a.x + a.w, b.x + b.w) + NEAR
  const minY = Math.min(a.y, b.y) - NEAR
  const maxY = Math.max(a.y + a.h, b.y + b.h) + NEAR
  const near = obstacles.filter(r => r.x < maxX && r.x + r.w > minX && r.y < maxY && r.y + r.h > minY)
  const xs = [...near, a, b].flatMap(r => [r.x - CLEAR, r.x + r.w + CLEAR])
  const ys = [...near, a, b].flatMap(r => [r.y - CLEAR, r.y + r.h + CLEAR])

  let best: Pt[] = []
  let bestCost = Infinity
  for (const from of geometry.fromAnchor ? [geometry.fromAnchor] : SIDES) {
    for (const to of geometry.toAnchor ? [geometry.toAnchor] : SIDES) {
      const p0 = anchorPoint(a, from)
      const p3 = anchorPoint(b, to)
      const n0 = anchorNormal(from)
      const n3 = anchorNormal(to)
      const s = stubEnd(p0, n0)
      const e = stubEnd(p3, n3)
      const candidates = [elbowPoints(p0, n0, p3, n3)]
      if ((n0.x !== 0) === (n3.x !== 0)) {
        for (const x of xs) {
          candidates.push(simplify([p0, s, { x, y: s.y }, { x, y: e.y }, e, p3]))
        }
        for (const y of ys) {
          candidates.push(simplify([p0, s, { x: s.x, y }, { x: e.x, y }, e, p3]))
        }
      }
      for (const points of candidates) {
        // A route may not run back through its own end boxes.
        const own = points.some((point, i) => i > 0 && (cutsRect(points[i - 1], point, a) || cutsRect(points[i - 1], point, b)))
        const cost = routeCost(points, near) + (own ? 50000 : 0)
        if (cost < bestCost) {
          bestCost = cost
          best = points
        }
      }
    }
  }
  return best
}

const round = (n: number) => Math.round(n * 100) / 100

function polyMiddle(points: Pt[]): Pt {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y))
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i] >= left && lengths[i] > 0) {
      const t = left / lengths[i]
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t }
    }
    left -= lengths[i]
  }
  return points[0]
}

function polyRoute(points: Pt[]): ArrowRoute {
  const last = points.length - 1
  return {
    d: points.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join(' '),
    start: { from: points[1] ?? points[0], tip: points[0] },
    end: { from: points[last - 1] ?? points[last], tip: points[last] },
    mid: polyMiddle(points),
  }
}

function curveRoute(b: Bezier3): ArrowRoute {
  return {
    d: `M${round(b.p0.x)} ${round(b.p0.y)} C${round(b.p1.x)} ${round(b.p1.y)} ${round(b.p2.x)} ${round(b.p2.y)} ${round(b.p3.x)} ${round(b.p3.y)}`,
    start: { from: b.p1, tip: b.p0 },
    end: { from: b.p2, tip: b.p3 },
    mid: bezierPoint(b, 0.5),
  }
}

const atPoint = (p: Pt): Rect => ({ x: p.x, y: p.y, w: 0, h: 0 })
const centreOf = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

/** The route from box `a` to box `b`. A box may be a single point (a live drag). */
export function arrowRoute(geometry: ArrowGeometry, a: Rect, b: Rect, obstacles: readonly Rect[] = []): ArrowRoute {
  const { fromAnchor, toAnchor } = geometry
  const connector = geometry.connector ?? 'straight'
  if (connector === 'elbow') {
    return polyRoute(routeAround(geometry, a, b, obstacles))
  }
  if (connector === 'straight') {
    const start = fromAnchor ? anchorPoint(a, fromAnchor) : segmentExitRect(a, toAnchor ? atPoint(anchorPoint(b, toAnchor)) : b)
    const end = toAnchor ? anchorPoint(b, toAnchor) : segmentExitRect(b, fromAnchor ? atPoint(start) : a)
    return polyRoute([start, end])
  }
  const ac = centreOf(a)
  const bc = centreOf(b)
  if (!fromAnchor && !toAnchor) {
    const curve: Bezier3 = {
      p0: ac,
      p1: { x: ac.x + (bc.x - ac.x) * 0.35, y: ac.y },
      p2: { x: bc.x - (bc.x - ac.x) * 0.35, y: bc.y },
      p3: bc,
    }
    const t0 = bezierExitRect(curve, a.x, a.y, a.w, a.h)
    const t1 = bezierEnterRect(curve, b.x, b.y, b.w, b.h)
    return curveRoute(t1 - t0 > 1e-6 ? bezierSlice(curve, t0, t1) : curve)
  }
  // An anchored curve leaves each box square to its side, and a floating end
  // takes the side facing the other one.
  const from = fromAnchor ?? facingAnchor(a, anchorPoint(b, toAnchor!))
  const to = toAnchor ?? facingAnchor(b, anchorPoint(a, from))
  const p0 = anchorPoint(a, from)
  const p3 = anchorPoint(b, to)
  const n0 = anchorNormal(from)
  const n3 = anchorNormal(to)
  const pull = Math.max(24, Math.min(160, Math.hypot(p3.x - p0.x, p3.y - p0.y) * 0.4))
  return curveRoute({
    p0,
    p1: { x: p0.x + n0.x * pull, y: p0.y + n0.y * pull },
    p2: { x: p3.x + n3.x * pull, y: p3.y + n3.y * pull },
    p3,
  })
}

/** SVG path of one arrow head, its tip at `tip`. `fill` is false for the open V. */
export function headPath(head: ArrowHead, end: { from: Pt, tip: Pt }, width: number): { d: string, fill: boolean } | null {
  if (head === 'none') {
    return null
  }
  const { from, tip } = end
  const length = ARROW_LEN * Math.max(1, width / 1.5)
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const at = (p: Pt) => `${round(p.x)} ${round(p.y)}`
  const wing = (sign: number) => at({
    x: tip.x - length * Math.cos(angle + sign * ARROW_HALF_ANGLE),
    y: tip.y - length * Math.sin(angle + sign * ARROW_HALF_ANGLE),
  })
  if (head === 'triangle') {
    return { d: `M${at(tip)} L${wing(-1)} L${wing(1)} Z`, fill: true }
  }
  if (head === 'open') {
    return { d: `M${wing(-1)} L${at(tip)} L${wing(1)}`, fill: false }
  }
  const half = length * 0.45
  if (head === 'circle') {
    const back = { x: tip.x - dx * half * 2, y: tip.y - dy * half * 2 }
    return { d: `M${at(tip)} A${round(half)} ${round(half)} 0 1 0 ${at(back)} A${round(half)} ${round(half)} 0 1 0 ${at(tip)} Z`, fill: true }
  }
  const middle = { x: tip.x - dx * length, y: tip.y - dy * length }
  const left = { x: middle.x - dy * half, y: middle.y + dx * half }
  const right = { x: middle.x + dy * half, y: middle.y - dx * half }
  const back = { x: tip.x - dx * length * 2, y: tip.y - dy * length * 2 }
  return { d: `M${at(tip)} L${at(left)} L${at(back)} L${at(right)} Z`, fill: true }
}
