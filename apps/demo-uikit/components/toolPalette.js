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
  const palette = new UIKitToolPaletteOverlay(font, { cssUnits: true })
  let current = 'pen'
  const setTool = (tool) => {
    current = tool
    nv.drawPenValue = tool === 'eraser' ? 0 : label
    nv.drawTool = tool === 'bucket' ? 'bucket' : 'pen'
    palette.update({
      tool,
      colors: tool === 'eraser' ? [] : COLORS,
      widths: tool === 'bucket' ? [] : WIDTHS,
    })
    say(
      tool === 'eraser'
        ? 'erase: drag on a slice'
        : tool === 'bucket'
          ? `fill label ${label}: click inside a closed outline`
          : `pen label ${label}: drag on a slice`,
    )
  }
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
  // Paint into an open drawing (e.g. from a dropped document); otherwise a
  // scratch one, closed on teardown only if it is still the current drawing.
  let scratch = null
  if (!nv.drawingVolume) {
    nv.createEmptyDrawing()
    scratch = nv.drawingVolume
  }
  nv.drawPenSize = 1
  nv.drawIsEnabled = true
  setTool('pen')
  const controls = new UIKitControls().add(palette)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    nv.drawPenSize = initialPenSize
    nv.drawPenValue = initialPenValue
    // Leave a tool something else set since (e.g. a dropped document).
    if (nv.drawTool === (current === 'bucket' ? 'bucket' : 'pen'))
      nv.drawTool = initialDrawTool
    if (scratch && nv.drawingVolume === scratch) nv.closeDrawing()
    nv.drawIsEnabled = initialDrawIsEnabled
  }
}
