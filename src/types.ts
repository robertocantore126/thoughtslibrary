import type { PortableFreeform } from './freeform/portable'
import type { Sheet } from './mindmap/types'
import type { TileGroup } from './study/types'

export interface ChartItem {
  id: string // NEW — uuid v4, required on every item
  title: string
  creator?: string
  coverURL: string
  itemType?: 'thought' | 'diary'
  attachmentURL?: string // the picture a thought or diary shows instead of its icon
  notes?: string
  diary?: DiaryPage[] // a diary's pages in order; it has no `notes`
  rating?: number
}

/** A page of a diary: Markdown, and when it was begun and last written on. */
export interface DiaryPage {
  text: string
  startedAt?: string // ISO; absent while the page is blank
  editedAt?: string
}

// Key is a RELATIVE offset from the parent tile: `${dx},${dy}`.
// dx > 0 is right, dy > 0 is down. "0,0" is the parent and is never stored.
export type RelatedLayer = Record<string, ChartItem>

export type ChartCoordinates = Record<string, ChartItem>

/**
 * A directed arrow drawn from one tile to another, stored by ChartItem.id
 * rather than by position — the same reason relatedLayers is keyed that way.
 * Moving, swapping or resizing rearranges coordinates, and an id-keyed link
 * simply re-finds both ends wherever they now are.
 *
 * Both ends must live in the same context: two grid tiles, or two tiles of one
 * related layer. Nothing links the grid to a layer, or one layer to another.
 */
export interface TileLink {
  from: string
  to: string
}

export interface ChartSize {
  x: number
  y: number
}

export enum BackgroundTypes {
  Color = 'color',
  Image = 'image',
}

export enum SearchTypes {
  Music = 'music',
  Books = 'books',
  Games = 'games',
  Movies = 'movies',
  Shows = 'shows',
  Custom = 'custom',
}

export interface Chart {
  backgroundUrl: string
  backgroundColor: string
  backgroundType: BackgroundTypes
  title: string
  coordinates?: ChartCoordinates
  tileNotes?: Record<string, string> // legacy support for older saved charts
  relatedLayers?: Record<string, RelatedLayer> // keyed by parent ChartItem.id
  // Keyed by ChartItem.id for the same reason relatedLayers is: moving,
  // swapping or resizing rearranges coordinates, and an id-keyed entry
  // re-finds its tile wherever it lands. The VALUE is a sheet id, not a
  // sheet — the bytes live in the mindmaps IndexedDB store, because a chart
  // goes to localStorage and one 400-topic map would eat the whole quota.
  mindmaps?: Record<string, string>
  // Present ONLY in an exported or file-saved chart, never in localStorage:
  // the sheets themselves, keyed by the ids `mindmaps` points at. Out-of-line
  // while live, inline in the file — the same rule the tile covers follow,
  // because a file has to open on a machine that has never seen this one.
  mindmapSheets?: Record<string, Sheet>
  // assetId → data: URI. Export-only, like mindmapSheets: every image a
  // carried sheet references, keyed by its local-asset id and shared across
  // sheets so a picture used by two maps travels once.
  mindmapAssets?: Record<string, string>
  // Freeform notes: ChartItem.id → board id, for grid and layer tiles alike.
  // Like `mindmaps`, an id and not the board, which is in IndexedDB.
  freeformNotes?: Record<string, string>
  // Present ONLY in a file: the boards `freeformNotes` names, with pictures.
  freeformData?: PortableFreeform
  links?: TileLink[] // arrows between tiles, by ChartItem.id
  groups?: TileGroup[] // blocks of the grid, with their quizzes and flashcards
  items: Array<ChartItem | null>
  size: ChartSize
  showNumbers: boolean
  showTitles: boolean
  gap: number
  font?: string
  textColor?: string
  shadows?: boolean
  roundCorners: boolean
}

export type Direction = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

export type Selection =
  | { kind: 'tile', key: string } // "x,y" absolute
  | { kind: 'layer', parentId: string, offset: string } // "dx,dy" relative

export interface IgdbItem {
  name: string
  cover: string
}

// Charts stored in localStorage
export interface OldStoredChart {
  timestamp: number
  uuid: string
  name: string | null
  data: Chart
  currentlyActive: boolean
}

export interface PreMigrationChart extends Chart {
  background?: {
    type?: BackgroundTypes
    value?: string
    img?: HTMLImageElement | null
  }
}

export interface StoredChart {
  /** File it was opened from or saved to: what an untitled chart is called. */
  fileName?: string
  timestamp: number
  data: Chart
}

export interface StoredPremigrationChart {
  fileName?: string
  timestamp: number
  data: PreMigrationChart
}

export interface StoredCharts {
  [uuid: string]: StoredChart
}

export interface LocalStorageContent {
  activeTab: SearchTypes
  charts: StoredCharts
  currentlyActive: string
}

// There's way more stuff from the APIs but this is all that's relevant here.
export interface BookResult {
  title: string
  author_name: string
  cover_edition_key?: string
}

export interface MusicResult {
  name: string
  artist: string
  image: {
    '#text': string
    'size': string
  }[]
}

export interface GameResult {
  name: string
  cover: string
}

export interface MovieResult {
  title: string
  poster_path: string
}

export interface TVResult {
  name: string
  poster_path: string
}

export interface CustomResult {
  title: string
  creator?: string
  imageURL: string
  type: 'custom'
}

export interface ThoughtResult {
  title: string
  imageURL: string
  attachmentURL?: string
  type: 'thought' | 'diary'
}

export type Period = 'overall' | '7day' | '1month' | '3month' | '6month' | '12month'

export type LastfmDataType = 'artists' | 'albums'

export interface LastfmChartResponseItem {
  'artist': {
    url: string
    name: string
    mbid: string
  }
  // The API documents image as always present, but a malformed response can
  // omit the array entirely — callers must not dereference it unguarded.
  'image'?: {
    'size': 'small' | 'medium' | 'large' | 'extralarge'
    '#text': string
  }[]
  'mbid': string
  'url': string
  'playcount': string
  '@attr': {
    rank: string
  }
  'name': string
}

export type Result = BookResult | MusicResult | GameResult | MovieResult | TVResult | CustomResult | ThoughtResult

export enum Tabs {
  AddItems = 'Add Items',
  Options = 'Options',
  ImportsExports = 'Import / Export',
  Info = 'Info',
}
