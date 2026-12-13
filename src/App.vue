<!-- eslint-disable no-alert -->
<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import ChartBuilder from './components/ChartBuilder/index.vue'
import LocalStorageWatcher from './components/LocalStorageWatcher.vue'
import Sidebar from './components/Sidebar/index.vue'
import TitlesSidebar from './components/TitlesSidebar.vue'
import TracerButton from './components/TracerButton.vue'
import { useChartZoomControls } from './composables/useChartZoom'
import { saveCurrentChartToFile } from './helpers/imports'
import './global.css'

useChartZoomControls()

// Saving is silent on success - Ctrl+S is meant to be a quick, repeatable
// action, and a confirmation dialog on every press defeats that. Failures
// still surface, since a save that didn't happen must never pass unnoticed.
async function saveChartFromHotkey() {
  try {
    await saveCurrentChartToFile()
  }
  catch (error) {
    console.error(error)
    alert(`Failed to save chart: ${error}`)
  }
}

function handleSaveHotkey(event: KeyboardEvent) {
  const isSave = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's'
  if (!isSave) {
    return
  }

  event.preventDefault()
  void saveChartFromHotkey()
}

onMounted(() => {
  window.addEventListener('keydown', handleSaveHotkey)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleSaveHotkey)
})
</script>

<template>
  <LocalStorageWatcher>
    <!-- Outside main-shell so no pane's overflow can clip it, and rendered
    unconditionally: the states worth capturing include the ones where the
    rest of the app has not loaded. -->
    <TracerButton />
    <div class="main-shell">
      <section class="left-pane">
        <Sidebar />
      </section>
      <section class="center-pane">
        <ChartBuilder />
      </section>
      <section class="right-pane">
        <TitlesSidebar />
      </section>
    </div>
  </LocalStorageWatcher>
</template>

<style>
#app {
  font-family: "Nunito", sans-serif;
  color: var(--text-color);
  overflow: hidden;
  box-sizing: border-box;
  scrollbar-color: var(--accent) black;
  scrollbar-width: thin;
  accent-color: var(--accent);
}

h1, h2, h3, h4 {
  color: var(--accent);
}

body {
  /* The shell is exactly the window; the default 8px pushed its right edge,
  and with it the sidebar's buttons, under a page scrollbar. */
  margin: 0;
  background: #2a2a2a;
  touch-action: manipulation;
}

button {
  font-family: "Nunito", sans-serif;
}

input {
  padding: 8px;
  border: none;
  border-radius: 4px;
  font-family: "Nunito", sans-serif;
  font-size: 14px;
  background-color: var(--input-bg);
  color: black;
}

select {
  border: none;
  font-family: "Nunito", sans-serif;
  font-size: 14px;
  padding: 4px;
  border-radius: 4px;
  color: black;
  accent-color: initial;
  appearance: none;
  background-color: var(--input-bg);
  background-image: url(/caret-down-fill.svg);
  background-repeat: no-repeat;
  background-position-y: center;
  background-position-x: calc(100% - 6px);
  padding-right: 20px;
}

.main-shell {
  /* Viewport units are scaled by the interface zoom like any other length. */
  height: calc(100dvh / var(--ui-zoom));
  width: calc(100vw / var(--ui-zoom));
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr) 320px;
  overflow: hidden;
}

.left-pane,
.center-pane,
.right-pane {
  min-height: 0;
}

.left-pane {
  border-right: 1px solid rgba(255, 255, 255, 0.1);
  background: #111111;
}

.center-pane {
  background: #000000;
  min-width: 0;
  overflow: hidden;
}

.right-pane {
  min-width: 0;
}

* {
  box-sizing: border-box;
}

@media screen and (max-width: 1200px) {
  .main-shell {
    grid-template-columns: 1fr;
    grid-template-rows: 42dvh 1fr 34dvh;
  }

  .left-pane,
  .right-pane {
    border: none;
  }
}
</style>
