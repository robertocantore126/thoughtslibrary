/** Colours of a freeform note: what can be read on what, and the recent picks. */

type Rgb = [number, number, number]

export const INK_DARK = '#1d1d20'
export const INK_LIGHT = '#ececf0'

/** What an item without a colour of its own is drawn on. */
export const PAPER_FILL = { dark: '#2a2a2f', light: '#ffffff' } as const

/** r-node's topic colours, which read well both as a fill and as text on black. */
export const TOPIC_COLORS = ['#ff646b', '#ff9a66', '#f0bd62', '#a7d9bb', '#55c9bd', '#4eb5e8', '#70b9e8', '#d979e5']

/** Quieter fills that stay close to the paper. */
export const SOFT_COLORS = {
  dark: ['#4a2a2d', '#463226', '#4a3d20', '#25352b', '#1f3f3d', '#1e3a4d', '#233a4a', '#3f2a45'],
  light: ['#ffdfe1', '#ffe8dc', '#fff0d3', '#e5f6ec', '#dff8f5', '#dff4ff', '#deeffb', '#f6e1f9'],
} as const

/** WCAG's minimum for body text. */
const READABLE = 4.5

let probe: CanvasRenderingContext2D | null | undefined

/** Any CSS colour drawn by the browser itself, for the spellings not read below. */
function browserRgb(color: string): Rgb | null {
  if (typeof document === 'undefined') {
    return null
  }
  if (probe === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    probe = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!probe || !CSS.supports('color', color) || /^(?:inherit|initial|unset|revert|currentcolor)/i.test(color)) {
    return null
  }
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  return a === 0 ? null : [r, g, b]
}

/** Null for a colour that says nothing: invalid, inherited or fully transparent. */
export function parseColor(color: string | undefined): Rgb | null {
  const value = color?.trim() ?? ''
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1]
  if (hex) {
    const full = hex.length < 6 ? hex.replace(/./g, digit => digit + digit) : hex
    if (full.slice(6) === '00') {
      return null
    }
    return [0, 2, 4].map(at => Number.parseInt(full.slice(at, at + 2), 16)) as Rgb
  }
  const parts = /^rgba?\(([\d\s.,/]+)\)$/i.exec(value)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  if (parts && parts.length >= 3) {
    return parts[3] === 0 ? null : parts.slice(0, 3).map(part => Math.min(255, Math.round(part))) as Rgb
  }
  return value ? browserRgb(value) : null
}

const toHex = (rgb: Rgb) => `#${rgb.map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((part) => {
    const c = part / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

/** The ink that reads best on a fill. */
export function inkOn(fill: string): string {
  const rgb = parseColor(fill)
  return rgb && contrast(rgb, parseColor(INK_DARK)!) > contrast(rgb, parseColor(INK_LIGHT)!) ? INK_DARK : INK_LIGHT
}

/**
 * Black, white and the greys between. On a pasted text that is the colour of
 * the page it came from rather than a choice, and reads on that page only.
 */
export function isNeutral(color: string): boolean {
  const rgb = parseColor(color)
  return !rgb || Math.max(...rgb) - Math.min(...rgb) <= 36
}

/** The same hue, made lighter or darker only as far as reading it needs. */
export function readableOn(color: string, background: string): string {
  const rgb = parseColor(color)
  const back = parseColor(background)
  if (!rgb || !back) {
    return color
  }
  const toward = inkOn(background) === INK_LIGHT ? 255 : 0
  let mixed = rgb
  for (let step = 1; step <= 20 && contrast(mixed, back) < READABLE; step++) {
    mixed = rgb.map(part => Math.round(part + (toward - part) * step / 20)) as Rgb
  }
  return toHex(mixed)
}

// --- hue, saturation, lightness ---------------------------------------------

/** Hue in degrees, the others in percent. */
export interface Hsl {
  h: number
  s: number
  l: number
}

export function hexToHsl(hex: string): Hsl {
  const [r, g, b] = (parseColor(hex) ?? [0, 0, 0]).map(part => part / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const range = max - min
  const l = (max + min) / 2
  if (!range) {
    return { h: 0, s: 0, l: l * 100 }
  }
  const sector = max === r ? (g - b) / range + 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4
  return { h: sector * 60 % 360, s: range / (1 - Math.abs(2 * l - 1)) * 100, l: l * 100 }
}

export function hslToHex({ h, s, l }: Hsl): string {
  const light = l / 100
  const reach = s / 100 * Math.min(light, 1 - light)
  return toHex([0, 8, 4].map((offset) => {
    const k = (offset + h / 30) % 12
    return 255 * (light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }) as Rgb)
}

// --- recent picks -----------------------------------------------------------

const RECENT_KEY = 'freeform-recent-colors'
const MAX_RECENT = 8

export function recentColors(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(stored)
      ? stored.filter(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)).slice(0, MAX_RECENT)
      : []
  }
  catch {
    return []
  }
}

export function addRecentColor(color: string) {
  try {
    const next = [color, ...recentColors().filter(known => known !== color)].slice(0, MAX_RECENT)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  }
  catch {
    // Only a convenience: a full storage must not stop the colour itself.
  }
}
