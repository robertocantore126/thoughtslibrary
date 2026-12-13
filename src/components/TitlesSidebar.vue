<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useResolvedImageUrl } from '../composables/useResolvedImageUrl'
import { useFreeformStore } from '../freeform/store'
import { storeLocalImage } from '../helpers/assets'
import { useMindmapStore } from '../mindmap/store'
import { useStore } from '../store'

const store = useStore()
const mindmap = useMindmapStore()
const freeform = useFreeformStore()
const THOUGHT_ICON_URL = '/thought_tile.svg'

const titledItems = computed(() =>
  store.items
    .filter(item => item?.data && item.title)
    .map(item => ({
      number: item?.number,
      title: item?.title,
    })),
)

const activeTile = computed(() => store.activeTile)
const isThoughtTile = computed(() => activeTile.value?.item.itemType === 'thought' || activeTile.value?.item.coverURL === THOUGHT_ICON_URL)

const activeTileNote = computed({
  get: () => store.activeTileNote,
  set: (value: string) => store.setActiveTileNote(value),
})

const activeTileRating = computed({
  get: () => store.activeTileRating,
  set: (value: number) => store.setActiveTileRating(value === 0 ? null : value),
})

const activeTileAttachment = computed({
  get: () => store.activeTileAttachment,
  set: (value: string) => store.setActiveTileAttachment(value),
})
const activeTileCoverUrl = useResolvedImageUrl(() => activeTile.value?.item.coverURL)

const hasActiveNote = computed(() => !!store.activeTileNote.trim())
const activeTileLinks = computed(() => store.activeTileLinks)

function setHasNotes(hasNotes: boolean) {
  if (!hasNotes) {
    activeTileNote.value = ''
    store.closeNotesPopup()
    return
  }

  store.openNotesPopup()
}

const freeformError = ref('')

async function setHasFreeform(hasFreeform: boolean) {
  freeformError.value = ''
  if (!hasFreeform) {
    store.removeFreeformNote()
  }
  else if (store.activeFreeformId) {
    store.openFreeformNote()
  }
  else {
    freeformError.value = await store.createFreeformNote() ?? ''
  }
}

watch(() => store.selection, () => {
  freeformError.value = ''
})

function updateTitle(event: Event) {
  store.setActiveTileTitle((event.target as HTMLInputElement).value)
}

function updateCreator(event: Event) {
  store.setActiveTileCreator((event.target as HTMLInputElement).value)
}

function setRating(rating: number) {
  if (activeTileRating.value === rating) {
    activeTileRating.value = 0
    return
  }

  activeTileRating.value = rating
}

async function onAttachmentFilePicked(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) {
    return
  }

  if (!file.type.startsWith('image/')) {
    return
  }

  try {
    activeTileAttachment.value = await storeLocalImage(file)
  }
  catch (e) {
    console.error(e)
  }
}

function clearAttachment() {
  activeTileAttachment.value = ''
}

function ratingColor(rating: number): string {
  if (activeTile.value?.item.title?.trim().toLowerCase() === 'frusciante') {
    return '#000000'
  }

  if (rating <= 4) {
    return '#ffd84d'
  }
  if (rating === 5) {
    return '#ff9b3d'
  }
  if (rating === 6) {
    return '#b17bff'
  }
  return '#63ecff'
}

function handleUndoHotkey(event: KeyboardEvent) {
  const isUndo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'
  if (!isUndo) {
    return
  }

  const activeEl = document.activeElement as HTMLElement | null

  // The notes editor is a contenteditable div rather than an input, so it
  // falls through every tagName test below. Its Ctrl+Z is the browser's own
  // rich-text history, which this handler must neither prevent nor replace:
  // preventing it left typing un-undoable, and falling through to the chart
  // undo destroyed an unrelated arrow while the user was writing a note.
  if (activeEl?.isContentEditable) {
    return
  }

  // Inside a text field, Ctrl+Z belongs to the field's own text history;
  // outside one it undoes the last structural change (a move or an arrow).
  // The two stacks are separate, so an edit followed by a move undoes each
  // in turn. preventDefault stops the browser from undoing the field's last
  // input after the store already restored the value.
  event.preventDefault()

  // An open freeform note owns Ctrl+Z whole, its toolbar's number field
  // included. With nothing left to undo it stops there: the chart behind it is
  // a different piece of work.
  if (store.freeformVisible) {
    if (event.shiftKey) {
      freeform.redo()
    }
    else {
      freeform.undo()
    }
    return
  }

  const isTextField = !!activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
  if (isTextField) {
    store.undoTextEdit()
    return
  }

  // While the mindmap overlay is open, Ctrl+Z belongs to the map's own
  // history (Shift+Z redoes it). When the map's history is empty, fall
  // through to the chart stack rather than swallowing the key — the map is a
  // session nested in the chart, and its undos end where the chart's begin
  // (Lane F).
  if (store.mindmapKey) {
    if (event.shiftKey) {
      mindmap.redo()
    }
    else if (!mindmap.undo()) {
      store.undoChartChange()
    }
    return
  }

  store.undoChartChange()
}

onMounted(() => {
  window.addEventListener('keydown', handleUndoHotkey)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleUndoHotkey)
})
</script>

<template>
  <aside class="titles-sidebar">
    <template v-if="activeTile">
      <div class="properties-header">
        <h2>Tile Properties</h2>
        <button class="close-button" @click="store.clearActiveTile">
          X
        </button>
      </div>
      <div class="selected-tile">
        <img :src="activeTileCoverUrl" :alt="activeTile.item.title">
        <label class="field-label" for="tileTitle">Title</label>
        <input id="tileTitle" :value="activeTile.item.title" class="field-input" type="text" placeholder="Item title" @input="updateTitle">
        <label v-if="!isThoughtTile" class="field-label" for="tileCreator">Creator (optional)</label>
        <input v-if="!isThoughtTile" id="tileCreator" :value="activeTile.item.creator || ''" class="field-input" type="text" placeholder="Artist / Author / Director" @input="updateCreator">
        <p class="selected-coords">
          Tile: ({{ activeTile.x }}, {{ activeTile.y }})
        </p>
      </div>
      <template v-if="isThoughtTile">
        <label class="notes-label" for="tileAttachment">Attachment image URL</label>
        <input id="tileAttachment" v-model="activeTileAttachment" class="field-input" type="text" placeholder="https://example.com/image.jpg">
        <div class="attachment-actions">
          <input
            id="tileAttachmentFile"
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            @change="onAttachmentFilePicked"
          >
          <button class="clear-attachment" type="button" @click="clearAttachment">
            Clear attachment
          </button>
        </div>
      </template>
      <div class="notes-card">
        <div class="has-notes-row">
          <span class="notes-label">Has notes?</span>
          <div class="segmented-control" role="group" aria-label="Has notes">
            <button
              type="button"
              class="segmented-option"
              :class="{ active: hasActiveNote }"
              @click="setHasNotes(true)"
            >
              Yes
            </button>
            <button
              type="button"
              class="segmented-option"
              :class="{ active: !hasActiveNote }"
              @click="setHasNotes(false)"
            >
              No
            </button>
          </div>
        </div>
      </div>
      <div class="notes-card freeform-card">
        <div class="has-notes-row">
          <span class="notes-label">Has freeform note?</span>
          <div class="segmented-control" role="group" aria-label="Has freeform note">
            <button
              type="button"
              class="segmented-option"
              :class="{ active: !!store.activeFreeformId }"
              title="Open a board of text, shapes, pictures and arrows"
              @click="setHasFreeform(true)"
            >
              Yes
            </button>
            <button
              type="button"
              class="segmented-option"
              :class="{ active: !store.activeFreeformId }"
              title="Take the board off this tile (Ctrl+Z brings it back)"
              @click="setHasFreeform(false)"
            >
              No
            </button>
          </div>
        </div>
        <p v-if="freeformError" class="freeform-error" role="alert">
          {{ freeformError }}
        </p>
      </div>
      <div class="notes-card">
        <span class="notes-label">Connections</span>
        <p v-if="activeTileLinks.length === 0" class="links-empty">
          Shift-drag from one tile to another to draw an arrow.
        </p>
        <ul v-else class="links-list">
          <li v-for="link in activeTileLinks" :key="`${link.from}->${link.to}`" class="links-row">
            <span class="links-arrow" :title="link.direction === 'out' ? 'Points to' : 'Pointed at by'">
              {{ link.direction === 'out' ? '→' : '←' }}
            </span>
            <span class="links-title">{{ link.title }}</span>
            <button
              type="button"
              class="links-remove"
              title="Remove this connection"
              @click="store.removeTileLink({ from: link.from, to: link.to })"
            >
              &times;
            </button>
          </li>
        </ul>
      </div>
      <label class="notes-label">Rating</label>
      <div class="rating-row">
        <button
          v-for="star in 7"
          :key="star"
          class="rating-star"
          :class="{ active: star <= activeTileRating }"
          :style="{ color: star <= activeTileRating ? ratingColor(activeTileRating) : '#777777' }"
          :title="`Set rating to ${star}`"
          @click="setRating(star)"
        >
          {{ star <= activeTileRating ? '\u2605' : '\u2606' }}
        </button>
      </div>
    </template>
    <template v-else>
      <h2>General Titles</h2>
      <ol class="titles-list">
        <li v-for="(item, idx) in titledItems" :key="idx">
          {{ store.chart.showNumbers && item.number ? `${item.number}. ` : '' }}{{ item.title }}
        </li>
      </ol>
    </template>
  </aside>
</template>

<style scoped>
.titles-sidebar {
  height: 100%;
  background: rgba(20, 20, 20, 0.9);
  border-left: 1px solid rgba(255, 255, 255, 0.1);
  padding: 16px;
  overflow-y: auto;
}

h2 {
  margin: 0 0 10px;
  font-size: 1.1rem;
}

.properties-header {
  /* Clear of the Trace pill, which floats over this corner of every screen. */
  padding-right: 64px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.close-button {
  height: 28px;
  width: 28px;
  border-radius: 6px;
  border: none;
  background: #2d2d2d;
  color: #ffffff;
}

.close-button:hover {
  cursor: pointer;
  background: #3a3a3a;
}

.selected-tile {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 10px;
}

.selected-tile img {
  width: 120px;
  height: 120px;
  object-fit: cover;
}

.selected-coords {
  margin: 0;
  opacity: 0.8;
  font-size: 0.78rem;
}

.field-label {
  font-size: 0.8rem;
}

.field-input {
  width: 100%;
  height: 34px;
  background: #1e1e1e;
  color: #ffffff;
  border: 1px solid #444444;
  border-radius: 6px;
}

.attachment-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
  align-items: center;
}

.clear-attachment {
  height: 34px;
  border-radius: 6px;
  border: 1px solid #444444;
  background: #1f1f1f;
  color: #ffffff;
  padding: 0 10px;
}

.clear-attachment:hover {
  cursor: pointer;
  border-color: #666666;
}

.notes-label {
  display: block;
  margin-bottom: 6px;
  font-size: 0.85rem;
}

.notes-card {
  border: 1px solid rgba(255, 127, 80, 0.35);
  border-radius: 10px;
  padding: 10px;
  background: rgba(255, 127, 80, 0.06);
  margin-bottom: 12px;
}

/* The freeform note's own colour, also on its tile marker and its window. */
.freeform-card {
  border-color: rgba(93, 219, 143, 0.4);
  background: rgba(93, 219, 143, 0.07);
}

.freeform-card .segmented-option.active,
.freeform-card .segmented-option.active:hover {
  background: #2f9c5f;
}

.freeform-error {
  margin: 6px 0 0;
  font-size: 0.75rem;
  color: #ff8f8f;
}

.has-notes-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.links-empty {
  margin: 6px 0 0;
  font-size: 0.75rem;
  opacity: 0.65;
  line-height: 1.35;
}

.links-list {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
}

.links-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 0;
  font-size: 0.8rem;
}

.links-arrow {
  flex: none;
  width: 1em;
  text-align: center;
  opacity: 0.8;
}

.links-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.links-remove {
  flex: none;
  border: none;
  background: none;
  cursor: pointer;
  color: inherit;
  opacity: 0.6;
  font-size: 1rem;
  line-height: 1;
  padding: 0 2px;
}

.links-remove:hover {
  opacity: 1;
  color: #ff7f50;
}

.notes-card .notes-label {
  margin-bottom: 0;
}

.segmented-control {
  display: flex;
  border: 1px solid #444444;
  border-radius: 6px;
  overflow: hidden;
}

.segmented-option {
  appearance: none;
  border: none;
  background: #1b1b1b;
  color: #aaaaaa;
  padding: 5px 14px;
  font-size: 0.8rem;
  line-height: 1.2;
}

.segmented-option:hover {
  cursor: pointer;
  background: #333333;
}

.segmented-option.active {
  background: var(--accent);
  color: #ffffff;
}

.segmented-option.active:hover {
  background: var(--accent);
  cursor: default;
}

.rating-row {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-top: 2px;
}

.rating-star {
  appearance: none;
  border: 1px solid #3b3b3b;
  border-radius: 5px;
  background: #1b1b1b;
  width: 28px;
  height: 28px;
  line-height: 1;
  font-size: 1.08rem;
  font-weight: 700;
  padding: 0;
}

.rating-star:hover {
  cursor: pointer;
  border-color: #666666;
}

.rating-star.active {
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.12);
}

.titles-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 0.9rem;
  line-height: 1.3;
}
</style>
