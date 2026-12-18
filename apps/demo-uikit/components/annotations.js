import { UIKitControls } from '@niivue/uikit'
import { UIKitToolPaletteOverlay } from '@niivue/uikit/controls'

// A tool palette driving NiiVue's vector annotations. One mode at a time, so
// no combination is meaningless: Edit drags handles and never draws, Erase
// cuts every label whatever the tool, and each shape draws alone.
// Rows apply per mode (read from NiiVue's pointer handling):
//   colors = annotationActiveLabel: drawing tools only.
//   widths = annotationBrushRadius: freehand and the eraser; shapes ignore it.
const MODES = {
  edit: {
    label: 'Edit',
    look: 'arrow',
    rows: [],
    hint: 'click a shape, drag a handle; Esc cancels',
  },
  eraser: {
    label: 'Erase',
    look: 'eraser',
    rows: ['widths'],
    hint: 'drag over shapes to cut them',
  },
  freehand: { label: 'Free', look: 'freehand', rows: ['colors', 'widths'] },
  rectangle: { label: 'Rect', look: 'rectangle', rows: ['colors'] },
  ellipse: { label: 'Ellipse', look: 'ellipse', rows: ['colors'] },
  spline: {
    label: 'Spline',
    look: 'spline',
    rows: ['colors'],
    hint: 'click points; double-click closes; Esc cancels',
  },
}
const ROWS = {
  colors: [
    { id: '1', label: 'Red', color: [1, 0, 0, 1] },
    { id: '2', label: 'Green', color: [0, 1, 0, 1] },
  ],
  // Freehand at radius 1 draws a closed polygon; the eraser is always a brush.
  widths: [
    { id: '1', label: 'Polygon' },
    { id: '4', label: 'Brush' },
  ],
  eraseWidths: [
    { id: '1', label: 'Fine' },
    { id: '4', label: 'Broad' },
  ],
}

export function mount({ nv, font, say }) {
  const initial = {
    tool: nv.annotationTool,
    label: nv.annotationActiveLabel,
    style: nv.annotationStyle,
    brushRadius: nv.annotationBrushRadius,
    isEnabled: nv.annotationIsEnabled,
    isErasing: nv.annotationIsErasing,
    isHandleGrab: nv.annotationIsHandleGrab,
    pressMode: nv.annotationPressMode,
    drawIsEnabled: nv.drawIsEnabled,
  }
  // Shapes drawn over existing ones stay, with their undo history, as the user's
  // work; shapes drawn on an empty scene with no undo or redo steps are a
  // scratch set, cleared on teardown.
  const isScratch =
    nv.annotations.length === 0 &&
    nv.annotationUndoTop === undefined &&
    nv.annotationRedoTop === undefined
  let isDocumentLoaded = false
  const ctx = nv.createExtensionContext()
  const palette = new UIKitToolPaletteOverlay(font, { cssUnits: true })
  const setMode = (mode) => {
    const isTool = mode !== 'edit' && mode !== 'eraser'
    // Voxel drawing (e.g. a document's Fill) takes the press before annotations.
    nv.drawIsEnabled = false
    // Edit is NiiVue's handle grab with drawing off: a press on a handle drags it.
    nv.annotationIsEnabled = mode !== 'edit'
    nv.annotationIsErasing = mode === 'eraser'
    nv.annotationIsHandleGrab = mode === 'edit'
    // A loaded document can carry 'edit' or 'add'; these modes need the default.
    nv.annotationPressMode = 'auto'
    if (isTool) nv.annotationTool = mode
    showMode(mode)
  }
  // A document's mode the palette lacks shows unpicked, its behaviour kept.
  const showMode = (mode) => {
    const known = MODES[mode]
    const rows = known?.rows ?? []
    palette.update({
      tool: mode,
      colors: rows.includes('colors') ? ROWS.colors : [],
      widths: !rows.includes('widths')
        ? []
        : mode === 'eraser'
          ? ROWS.eraseWidths
          : ROWS.widths,
    })
    say(
      !known
        ? mode === 'off'
          ? 'annotations off: pick a mode'
          : `${mode} (from the document): pick a mode to change it`
        : (known.hint ?? `${known.label}: drag on a slice; Esc cancels`),
    )
  }
  // A loaded document owns the annotations and their settings: teardown must
  // not overwrite them, and the palette shows them until the user picks a mode.
  ctx.on('documentLoaded', () => {
    isDocumentLoaded = true
    // NiiVue erases and draws only with annotation mode on; with it off,
    // Edit is the handle grab this palette's Edit sets.
    showMode(
      nv.annotationIsEnabled
        ? nv.annotationIsErasing
          ? 'eraser'
          : nv.annotationPressMode === 'edit'
            ? 'edit'
            : nv.annotationTool
        : nv.annotationIsHandleGrab
          ? 'edit'
          : 'off',
    )
    palette.update({
      color: String(nv.annotationActiveLabel),
      width: String(nv.annotationBrushRadius),
    })
  })
  // Handles show on the selected shape only, and with drawing off a click does
  // not select: Edit selects the shape under the click itself.
  ctx.on('slicePointerUp', ({ detail: { canvasX, canvasY } }) => {
    if (!nv.annotationIsHandleGrab || nv.annotationIsEnabled) return
    nv.selectAnnotation(
      nv.pickAnnotation(canvasX, canvasY)?.annotation.id ?? null,
    )
  })
  palette.show({
    x: 16,
    y: 110,
    tools: Object.entries(MODES).map(([id, { label, look }]) => ({
      id,
      label,
      look,
    })),
    tool: 'freehand',
    color: '1',
    width: '4',
    actions: [
      { id: 'undo', label: 'Undo', icon: 'undo' },
      { id: 'redo', label: 'Redo', icon: 'redo' },
    ],
    onTool: setMode,
    onColor: (id) => {
      nv.annotationActiveLabel = Number(id)
      nv.annotationStyle = {
        ...nv.annotationStyle,
        strokeColor: ROWS.colors[id - 1].color,
        fillColor: [...ROWS.colors[id - 1].color.slice(0, 3), 0.3],
      }
      palette.update({ color: id })
    },
    onWidth: (id) => {
      nv.annotationBrushRadius = Number(id)
      palette.update({ width: id })
    },
    onAction: (id) =>
      id === 'undo' ? nv.annotationUndo() : nv.annotationRedo(),
  })
  nv.annotationBrushRadius = 4
  setMode('freehand')
  const controls = new UIKitControls().add(palette)
  const unregister = nv.registerOverlayRenderer(controls)
  const detach = controls.attach(nv)
  return () => {
    detach()
    unregister()
    controls.destroy()
    ctx.dispose()
    if (isDocumentLoaded) return
    nv.annotationIsEnabled = initial.isEnabled
    nv.annotationIsErasing = initial.isErasing
    nv.annotationIsHandleGrab = initial.isHandleGrab
    nv.annotationPressMode = initial.pressMode
    nv.annotationTool = initial.tool
    nv.annotationActiveLabel = initial.label
    nv.annotationStyle = initial.style
    nv.annotationBrushRadius = initial.brushRadius
    nv.drawIsEnabled = initial.drawIsEnabled
    // Also clears the history: an undone scratch shape must not come back.
    if (isScratch) nv.clearAnnotations()
  }
}
