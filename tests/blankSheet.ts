import { DEFAULT_STRUCTURE, type MindNode, SCHEMA_VERSION, type Sheet } from '../src/mindmap/types'

/** A valid single-root sheet, ready to be edited and stored. */
export function blankSheet(title: string): Sheet {
  const rootId = crypto.randomUUID()
  const now = new Date().toISOString()
  const root: MindNode = {
    id: rootId,
    type: 'central',
    parentId: null,
    childrenIds: [],
    title,
    position: { x: 0, y: 0, manual: false },
    style: {},
    collapsed: false,
    labels: [],
    markers: [],
    notes: '',
    task: null,
    metadata: { createdAt: now, updatedAt: now },
  }
  return {
    sheetId: crypto.randomUUID(),
    // Stamped at birth so a sheet created today never looks, to the migration
    // step, like one written before the field existed.
    schemaVersion: SCHEMA_VERSION,
    title,
    structure: { ...DEFAULT_STRUCTURE },
    rootNodeId: rootId,
    nodes: { [rootId]: root },
    relationships: [],
    boundaries: [],
    summaries: [],
    callouts: [],
    labels: [],
    zones: [],
    attachments: [],
    comments: [],
    presentation: {},
  }
}
