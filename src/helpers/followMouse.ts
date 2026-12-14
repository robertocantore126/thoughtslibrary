const DRAG_THRESHOLD = 5

interface Gesture {
  /** The mouse went somewhere, or the chart scrolled under it. Only once it is a drag. */
  move: (at: MouseEvent) => void
  /** Let go after a drag. */
  drop: () => void
  /** Let go without having moved. Return true to keep the click from the page. */
  click?: () => boolean
  /** Over, or given up with Escape: take away what `move` has drawn. */
  clear: () => void
}

/** The click that follows a drag would select the tile it lands on. */
function swallowClick() {
  const swallow = (click: MouseEvent) => {
    click.preventDefault()
    click.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, true))
}

/** Follow a left button press until it is let go. Returns what ends it early. */
export function followMouse(event: MouseEvent, gesture: Gesture): () => void {
  // Also what keeps a tile from being picked up and text from being selected.
  event.preventDefault()
  let last = event
  let moved = false
  let cancelled = false

  const update = () => {
    if (moved && !cancelled) {
      gesture.move(last)
    }
  }
  const onMove = (next: MouseEvent) => {
    if (!(next.buttons & 1)) {
      // Released outside the window, where nobody told us.
      stop()
      return
    }
    last = next
    moved ||= Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) >= DRAG_THRESHOLD
    update()
  }
  const onUp = (next: MouseEvent) => {
    if (next.button !== 0) {
      return
    }
    if (moved && !cancelled) {
      gesture.drop()
    }
    if (moved || gesture.click?.()) {
      swallowClick()
    }
    stop()
  }
  const onKey = (key: KeyboardEvent) => {
    if (key.key === 'Escape' && moved && !cancelled) {
      key.preventDefault()
      key.stopPropagation()
      // Not `stop`: the button is still down, and its click must not count.
      cancelled = true
      gesture.clear()
    }
  }
  function stop() {
    window.removeEventListener('mousemove', onMove, true)
    window.removeEventListener('mouseup', onUp, true)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('scroll', update, true)
    gesture.clear()
  }
  window.addEventListener('mousemove', onMove, true)
  window.addEventListener('mouseup', onUp, true)
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('scroll', update, true)
  return stop
}
