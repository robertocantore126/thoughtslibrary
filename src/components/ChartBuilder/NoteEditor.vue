<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { htmlToMarkdown, renderMarkdown } from '../../helpers/markdown'

/** The text of a note: Markdown in and out, edited as formatted text. */
const props = defineProps<{ text: string, placeholder: string }>()
const emit = defineEmits<{ update: [text: string], focusEditor: [el: HTMLElement] }>()

const editor = ref<HTMLElement | null>(null)

function show() {
  // Never clobber the editor while the user is typing in it.
  if (editor.value && document.activeElement !== editor.value) {
    editor.value.innerHTML = renderMarkdown(props.text)
  }
}

onMounted(show)
watch(() => props.text, show, { flush: 'post' })

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Tab') {
    event.preventDefault()
    document.execCommand(event.shiftKey ? 'outdent' : 'indent')
  }
}
</script>

<template>
  <div
    ref="editor"
    class="notes-editor"
    contenteditable="true"
    :data-placeholder="placeholder"
    @input="emit('update', htmlToMarkdown(editor!.innerHTML))"
    @keydown="onKeydown"
    @focus="emit('focusEditor', editor!)"
  />
</template>

<style scoped>
.notes-editor {
  flex: 1;
  min-height: 240px;
  max-height: calc(72vh / var(--ui-zoom) - 96px);
  overflow-y: auto;
  padding: 12px 14px;
  outline: none;
  font-size: 0.9rem;
  line-height: 1.55;
  overflow-wrap: anywhere;
  caret-color: var(--accent);
}

.notes-editor:empty::before {
  content: attr(data-placeholder);
  color: #666666;
  pointer-events: none;
}

.notes-editor :deep(p) {
  margin: 0 0 0.5em;
}

.notes-editor :deep(p:last-child) {
  margin-bottom: 0;
}

.notes-editor :deep(h1),
.notes-editor :deep(h2),
.notes-editor :deep(h3),
.notes-editor :deep(h4) {
  margin: 0.4em 0 0.3em;
  color: var(--accent);
  line-height: 1.25;
}

.notes-editor :deep(h1) {
  font-size: 1.15rem;
}

.notes-editor :deep(h2) {
  font-size: 1.05rem;
}

.notes-editor :deep(h3),
.notes-editor :deep(h4) {
  font-size: 0.95rem;
}

.notes-editor :deep(ul),
.notes-editor :deep(ol) {
  margin: 0 0 0.5em;
  padding-left: 1.5em;
}

.notes-editor :deep(li) {
  margin-bottom: 0.15em;
}

.notes-editor :deep(blockquote) {
  margin: 0 0 0.5em;
  padding-left: 0.8em;
  border-left: 3px solid var(--accent);
  opacity: 0.9;
}

.notes-editor :deep(code) {
  background: rgba(255, 255, 255, 0.12);
  border-radius: 4px;
  padding: 0.1em 0.35em;
  font-size: 0.85em;
}

.notes-editor :deep(pre) {
  background: rgba(0, 0, 0, 0.5);
  border-radius: 8px;
  padding: 10px;
  overflow-x: auto;
  margin: 0 0 0.5em;
}

.notes-editor :deep(pre code) {
  background: transparent;
  padding: 0;
}

.notes-editor :deep(a) {
  color: #7fd4ff;
}

.notes-editor :deep(hr) {
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.25);
  margin: 0.6em 0;
}

.notes-editor :deep(table) {
  border-collapse: collapse;
  margin: 0 0 0.5em;
}

.notes-editor :deep(th),
.notes-editor :deep(td) {
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 4px 8px;
}

.notes-editor :deep(del) {
  opacity: 0.6;
}

.notes-editor :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
</style>
