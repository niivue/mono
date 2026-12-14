// DOM helpers for the example pages, copied from the private demo-kit package
// so a gallery listing shows all the code a page runs.

/** Escape text for interpolation into innerHTML. */
export function html(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Show a message in a `.fallback` panel (CSS keys off aria-hidden). */
export function showFallback(node, message) {
  node.textContent = message
  node.setAttribute('aria-hidden', 'false')
}

// Let the user drag a floating panel (the HUD) out of the way of the volume.
// Switches the element to left/top positioning and clamps it to the viewport.
export function makeDraggable(node) {
  /** @type {{ pointerId: number, offsetX: number, offsetY: number } | null} */
  let dragging = null
  node.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    const rect = node.getBoundingClientRect()
    dragging = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    }
    node.setPointerCapture(event.pointerId)
    node.classList.add('dragging')
  })
  node.addEventListener('pointermove', (event) => {
    if (!dragging || dragging.pointerId !== event.pointerId) return
    const width = node.offsetWidth
    const height = node.offsetHeight
    const maxX = Math.max(0, window.innerWidth - width)
    const maxY = Math.max(0, window.innerHeight - height)
    const x = Math.min(maxX, Math.max(0, event.clientX - dragging.offsetX))
    const y = Math.min(maxY, Math.max(0, event.clientY - dragging.offsetY))
    node.style.left = `${x}px`
    node.style.top = `${y}px`
    node.style.right = 'auto'
    node.style.bottom = 'auto'
  })
  const end = (event) => {
    if (!dragging || dragging.pointerId !== event.pointerId) return
    dragging = null
    node.classList.remove('dragging')
  }
  node.addEventListener('pointerup', end)
  node.addEventListener('pointercancel', end)
}

// A toolbar <select> for a page setting held in the URL, such as ?backend=
// (#488): it shows the value in effect (the backend actually running, after
// any fallback) and reloads the page with the new value, since a page builds
// its renderer once.
export function urlParamSelect(select, name, value) {
  select.value = value
  select.onchange = () => {
    const url = new URL(location.href)
    url.searchParams.set(name, select.value)
    location.href = url.href
  }
}
