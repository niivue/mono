import { UIKitControls } from '@niivue/uikit'
import { UIKitToolPaletteOverlay } from '@niivue/uikit/controls'

// A tool palette driving NiiVue's voxel pen (nv.drawIsEnabled). One tool at a
// time: Pen paints the chosen label, Fill floods a region with it (the core
// bucket), Erase paints 0. Rows show only where they apply: colors
// (drawPenValue) for Pen and Fill, widths (drawPenSize) for Pen and Erase.
const COLORS = [
  { id: '1', label: 'Red', color: [1, 0, 0, 1] },
  { id: '2', label: 'Green', color: [0, 0.8, 0, 1] },
  { id: '3', label: 'Blue', color: [0, 0.4, 1, 1] },
]
const WIDTHS = [
  { id: '1', label: 'Fine' },
  { id: '4', label: 'Broad' },
]

export function mount({ nv, font, say }) {
  const initialPenSize = nv.drawPenSize
  const initialPenValue = nv.drawPenValue
  const initialDrawTool = nv.drawTool
  let label = 1
  let isDocumentLoaded = false
  const palette = new UIKitToolPaletteOverlay(font, { cssUnits: true })
  let current = 'pen'
  // Tools this palette lacks (a document's wand, or drawing off) show unpicked
  // with no rows, so a swatch cannot silently switch them to Pen.
  const showTool = (tool) => {
    current = tool
    const known = tool === 'pen' || tool === 'bucket' || tool === 'eraser'
    palette.update({
      tool,
      colors: known && tool !== 'eraser' ? COLORS : [],
      widths: known && tool !== 'bucket' ? WIDTHS : [],
    })
    const value = nv.drawPenValue
    say(
      tool === 'eraser'
        ? 'erase: drag on a slice'
        : tool === 'bucket'
          ? value === 0
            ? 'fill erases: click inside a closed outline'
            : `fill label ${value}: click inside a closed outline`
          : tool === 'pen'
            ? `pen label ${value}: drag on a slice`
            : tool === 'off'
              ? 'drawing off: pick a tool'
              : `${tool} (from the document): pick a tool to change it`,
    )
  }
  // Paint into an open drawing (e.g. from a dropped document); otherwise a
  // scratch one. A document without a bitmap closes it, so a pick reopens one.
  let scratch = null
  const ensureDrawing = () => {
    if (nv.drawingVolume) return
    nv.createEmptyDrawing()
    scratch = nv.drawingVolume
  }
  const setTool = (tool) => {
    ensureDrawing()
    nv.drawIsEnabled = true
    nv.drawPenValue = tool === 'eraser' ? 0 : label
    nv.drawTool = tool === 'bucket' ? 'bucket' : 'pen'
    palette.update({ color: String(label) })
    showTool(tool)
  }
  // Keep the tray inside the canvas: sections wrap past maxWidth (CSS px).
  const fitWidth = (width) => palette.update({ maxWidth: width - 32 })
  const ctx = nv.createExtensionContext()
  ctx.on('canvasResize', ({ detail: { width } }) => fitWidth(width))
  // A loaded document owns the drawing settings: show them, and leave them on
  // teardown.
  ctx.on('documentLoaded', () => {
    isDocumentLoaded = true
    if (nv.drawPenValue > 0) label = nv.drawPenValue
    showTool(
      !nv.drawingVolume || !nv.drawIsEnabled
        ? 'off'
        : nv.drawTool === 'pen' && nv.drawPenValue === 0
          ? 'eraser'
          : nv.drawTool,
    )
    palette.update({
      color: String(nv.drawPenValue),
      width: String(nv.drawPenSize),
    })
  })
  palette.show({
    x: 16,
    y: 110,
    tools: [
      { id: 'pen', label: 'Pen', look: 'pen' },
      { id: 'bucket', label: 'Fill', look: 'bucket' },
      { id: 'eraser', label: 'Erase', look: 'eraser' },
    ],
    tool: 'pen',
    colors: COLORS,
    color: '1',
    widths: WIDTHS,
    width: '1',
    actions: [{ id: 'undo', label: 'Undo', icon: 'undo' }],
    onTool: setTool,
    onColor: (id) => {
      label = Number(id)
      palette.update({ color: id })
      setTool(current === 'eraser' ? 'pen' : current)
    },
    onWidth: (id) => {
      nv.drawPenSize = Number(id)
      palette.update({ width: id })
    },
    onAction: () => nv.drawUndo(),
  })
  const initialDrawIsEnabled = nv.drawIsEnabled
  nv.drawPenSize = 1
  setTool('pen')
  if (nv.canvas) fitWidth(nv.canvas.clientWidth)
  const controls = new UIKitControls().add(palette)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    ctx.dispose()
    // Our scratch drawing goes even after a load (one reopened by a pick).
    if (scratch && nv.drawingVolume === scratch) nv.closeDrawing()
    if (isDocumentLoaded) return
    nv.drawPenSize = initialPenSize
    nv.drawPenValue = initialPenValue
    nv.drawTool = initialDrawTool
    nv.drawIsEnabled = initialDrawIsEnabled
  }
}
