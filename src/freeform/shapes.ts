import { ACTOR_FIGURE, type DiagramShape, diagramShapePath, isDiagramShape, type PathCmd, svgPathData } from './diagramShapes'

export type FreeformShape = 'rect' | 'rounded' | 'capsule' | 'circle' | 'diamond' | 'hexagon' | DiagramShape

/** The picker's order and wording, and the box each shape starts with. */
export const FREEFORM_SHAPES: { shape: FreeformShape, label: string, w: number, h: number }[] = [
  { shape: 'rect', label: 'Rectangle', w: 120, h: 60 },
  { shape: 'rounded', label: 'Rounded', w: 120, h: 60 },
  { shape: 'capsule', label: 'Capsule (start / end)', w: 120, h: 48 },
  { shape: 'circle', label: 'Circle', w: 80, h: 80 },
  { shape: 'ellipse', label: 'Ellipse', w: 120, h: 70 },
  { shape: 'diamond', label: 'Diamond (decision)', w: 120, h: 80 },
  { shape: 'hexagon', label: 'Hexagon', w: 120, h: 70 },
  { shape: 'parallelogram', label: 'Data (parallelogram)', w: 130, h: 60 },
  { shape: 'process', label: 'Process', w: 130, h: 60 },
  { shape: 'document', label: 'Document', w: 120, h: 70 },
  { shape: 'cylinder', label: 'Database', w: 70, h: 90 },
  { shape: 'triangle', label: 'Triangle', w: 90, h: 80 },
  { shape: 'note', label: 'Note', w: 110, h: 80 },
  { shape: 'actor', label: 'Actor (person)', w: 60, h: 100 },
  { shape: 'trapezoid', label: 'Manual operation (trapezoid)', w: 130, h: 60 },
  { shape: 'manualInput', label: 'Manual input', w: 120, h: 60 },
  { shape: 'delay', label: 'Delay', w: 120, h: 60 },
  { shape: 'offPage', label: 'Off-page connector', w: 80, h: 80 },
  { shape: 'internalStorage', label: 'Internal storage', w: 90, h: 80 },
  { shape: 'multiDocument', label: 'Multiple documents', w: 130, h: 80 },
  { shape: 'step', label: 'Step (chevron)', w: 130, h: 60 },
  { shape: 'arrowRight', label: 'Arrow', w: 130, h: 60 },
  { shape: 'doubleArrow', label: 'Double arrow', w: 150, h: 60 },
  { shape: 'cross', label: 'Cross', w: 80, h: 80 },
  { shape: 'star', label: 'Star', w: 90, h: 90 },
  { shape: 'octagon', label: 'Octagon (stop)', w: 90, h: 90 },
  { shape: 'cube', label: 'Cube', w: 110, h: 90 },
  { shape: 'callout', label: 'Callout', w: 130, h: 80 },
  { shape: 'cloud', label: 'Cloud', w: 140, h: 90 },
]

const SHAPE_NAMES = new Set<string>(FREEFORM_SHAPES.map(entry => entry.shape))

export function isFreeformShape(value: unknown): value is FreeformShape {
  return typeof value === 'string' && SHAPE_NAMES.has(value)
}

export function shapeSize(shape: FreeformShape): { w: number, h: number } {
  const entry = FREEFORM_SHAPES.find(candidate => candidate.shape === shape) ?? FREEFORM_SHAPES[0]
  return { w: entry.w, h: entry.h }
}

function roundedRect(w: number, h: number, radius: number): PathCmd[] {
  const r = Math.min(radius, w / 2, h / 2)
  const k = r * (1 - 0.5522847498)
  return [
    ['M', r, 0],
    ['L', w - r, 0],
    ['C', w - k, 0, w, k, w, r],
    ['L', w, h - r],
    ['C', w, h - k, w - k, h, w - r, h],
    ['L', r, h],
    ['C', k, h, 0, h - k, 0, h - r],
    ['L', 0, r],
    ['C', 0, k, k, 0, r, 0],
    ['Z'],
  ]
}

/** The SVG outline and inner linework of a shape filling a `w` × `h` box. */
export function shapePath(shape: FreeformShape, w: number, h: number): { outline: string, detail: string } {
  if (isDiagramShape(shape)) {
    const path = diagramShapePath(shape, 0, 0, w, h)
    return { outline: svgPathData(path.outline), detail: svgPathData(path.detail) }
  }
  let outline: PathCmd[]
  switch (shape) {
    case 'rounded':
      outline = roundedRect(w, h, 10)
      break
    case 'capsule':
      outline = roundedRect(w, h, h / 2)
      break
    case 'circle':
      outline = diagramShapePath('ellipse', 0, 0, w, h).outline
      break
    case 'diamond':
      outline = [['M', w / 2, 0], ['L', w, h / 2], ['L', w / 2, h], ['L', 0, h / 2], ['Z']]
      break
    case 'hexagon':
      outline = [['M', w * 0.25, 0], ['L', w * 0.75, 0], ['L', w, h / 2], ['L', w * 0.75, h], ['L', w * 0.25, h], ['L', 0, h / 2], ['Z']]
      break
    default:
      outline = [['M', 0, 0], ['L', w, 0], ['L', w, h], ['L', 0, h], ['Z']]
  }
  return { outline: svgPathData(outline), detail: '' }
}

/**
 * The part of the box a label may use, as fractions cut from each side.
 * Centring text in the full box puts it across a triangle's slope or on top of
 * an actor's legs.
 */
export interface LabelInset { l: number, r: number, t: number, b: number }

const NO_INSET: LabelInset = { l: 0, r: 0, t: 0, b: 0 }
const LABEL_INSETS: Partial<Record<FreeformShape, LabelInset>> = {
  circle: { l: 0.1, r: 0.1, t: 0.1, b: 0.1 },
  ellipse: { l: 0.1, r: 0.1, t: 0.1, b: 0.1 },
  diamond: { l: 0.18, r: 0.18, t: 0.18, b: 0.18 },
  hexagon: { l: 0.12, r: 0.12, t: 0, b: 0 },
  parallelogram: { l: 0.1, r: 0.1, t: 0, b: 0 },
  process: { l: 0.1, r: 0.1, t: 0, b: 0 },
  document: { l: 0, r: 0, t: 0, b: 0.2 },
  cylinder: { l: 0, r: 0, t: 0.22, b: 0.06 },
  triangle: { l: 0.2, r: 0.2, t: 0.38, b: 0 },
  actor: { l: 0, r: 0, t: ACTOR_FIGURE, b: 0 },
  trapezoid: { l: 0.1, r: 0.1, t: 0, b: 0 },
  manualInput: { l: 0, r: 0, t: 0.25, b: 0 },
  delay: { l: 0, r: 0.12, t: 0, b: 0 },
  offPage: { l: 0, r: 0, t: 0, b: 0.22 },
  internalStorage: { l: 0.14, r: 0, t: 0.16, b: 0 },
  multiDocument: { l: 0, r: 0.08, t: 0.14, b: 0.16 },
  step: { l: 0.14, r: 0.12, t: 0, b: 0 },
  arrowRight: { l: 0, r: 0.16, t: 0.25, b: 0.25 },
  doubleArrow: { l: 0.14, r: 0.14, t: 0.25, b: 0.25 },
  cross: { l: 0, r: 0, t: 0.33, b: 0.33 },
  star: { l: 0.25, r: 0.25, t: 0.3, b: 0.28 },
  octagon: { l: 0.06, r: 0.06, t: 0.06, b: 0.06 },
  cube: { l: 0, r: 0.16, t: 0.18, b: 0 },
  callout: { l: 0, r: 0, t: 0, b: 0.2 },
  cloud: { l: 0.14, r: 0.12, t: 0.2, b: 0.18 },
}

export function labelInset(shape: FreeformShape | undefined): LabelInset {
  return (shape && LABEL_INSETS[shape]) || NO_INSET
}
