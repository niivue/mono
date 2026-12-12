// The gesture menu: navigating, painting (a label raster and vector outlines)
// and measuring, one at a time, with one undo history and an SVG export.
import type {
  NVSlideController,
  NVSlideScreen,
  SlideAnnotationTool,
  SlideVectorShape,
  SlideView,
} from '@niivue/niivue'
import {
  buildDrawingLut,
  DRAG_MODE,
  drawingBitmapToRGBA,
  isClosedSlideTool,
  lookupColorMap,
  SlideDrawing,
  SlideVectorLayer,
  slideAnnotationOutline,
} from '@niivue/niivue'
import { attachSlideMagnifier } from '@niivue/niivue/uikit'

const MAX_RASTER = 1536 // the paint raster's long side
const MAX_PAINT_UNDO = 10 // the snapshots SlideDrawing keeps
const TAP_SLOP = 5 // CSS px a click or tap may wander
const PAINT_OPACITY = 0.85
const MEASURE_COLOR = '#ff0000' // as the view draws them

const SHAPE_HINT = 'Drag to draw; click a shape, drag a handle; Esc cancels'
const HINTS: Record<string, string> = {
  'nav:6': 'Drag a box to zoom to it',
  'nav:9': 'Drag across for window width, up or down for level',
  'nav:1': 'Drag a box; its values become the window',
  magnify: 'Move to inspect, wheel zooms the lens; click to end',
  'paint:eraser': 'Drag to erase paint',
  'paint:pen': 'Drag to paint the label',
  'paint:filled': 'Drag an outline; it fills on release',
  'paint:bucket': 'Click a region to fill it with the label',
  'paint:wand': 'Click a region; tolerance sets how far it grows',
  'paint:outline': 'Drag a closed outline in the label colour, kept in the SVG',
  'measure:point': 'Click to place a point; click a point, drag it to move',
  'measure:polygon':
    'Click vertices; double-click or click the first to close; Esc cancels',
  'measure:freehand': 'Drag a closed outline; Esc cancels',
  'measure:freehandLine': 'Drag an open line; Esc cancels',
}

type Point = [number, number]
type Stroke = {
  pointerId: number
  tool: string
  points: Point[] // raster pixels, or slide pixels for an outline
  tap: PointerEvent | null // bucket and wand: the press, applied on release
}

/** Wires the gesture menu and its buttons to `view`; `panes` adds a compare view's. */
export function attachTools(view: SlideView, panes: () => SlideView[]) {
  const el = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T
  const menu = el<HTMLSelectElement>('toolSelect')
  const hint = el('toolHint')
  const label = el<HTMLSelectElement>('penValue')
  const tolerance = el<HTMLInputElement>('wandTol')
  const undoButton = el<HTMLButtonElement>('undo')
  const exportButton = el<HTMLButtonElement>('exportSvg')
  const overlay = el<HTMLCanvasElement>('paint')
  const ctx = overlay.getContext('2d') as CanvasRenderingContext2D
  const { canvas } = view
  const controller = view.controller as NVSlideController
  const { annotations } = controller

  // Newest last; a step returns false when it has nothing left to undo.
  const history: (() => boolean)[] = []
  const vector = new SlideVectorLayer()
  let drawing: SlideDrawing | null = null // made on the first stroke
  let stroke: Stroke | null = null
  // The raster as drawn, rebuilt when the drawing's version moves on.
  const raster = document.createElement('canvas')
  let rasterVersion = -1

  const drawColors = lookupColorMap('draw')
  const lut = drawColors && buildDrawingLut(drawColors)
  const labelColor = (): string => {
    const i = (Number(label.value) - (lut?.min ?? 0)) * 4
    return `rgb(${[...(lut?.lut.slice(i, i + 3) ?? [230, 45, 55])].join(', ')})`
  }

  // --- The tool in force; applyTool is its only writer.
  let tool = menu.value
  let navTool = tool // Escape returns to it
  let unmagnify: (() => void) | null = null
  function applyTool(next: string): void {
    const previous = tool
    endStroke(false)
    unmagnify?.()
    unmagnify = null
    menu.value = tool = next
    const [kind, name] = next.split(':')
    if (kind === 'nav') navTool = next
    controller.annotationTool =
      kind === 'measure' ? (name as SlideAnnotationTool) : null
    for (const pane of panes())
      if (pane.controller)
        pane.controller.primaryDragMode =
          kind === 'nav' ? (Number(name) as DRAG_MODE) : DRAG_MODE.none
    if (kind === 'magnify')
      unmagnify = attachSlideMagnifier(view, {
        radiusCss: 100,
        onExit: () => applyTool(previous === next ? navTool : previous),
      })
    // The lens samples the slide's frame, not the paint canvas above it: hide
    // the paint rather than show it unmagnified.
    overlay.style.visibility = kind === 'magnify' ? 'hidden' : ''
    canvas.style.cursor = next === `nav:${DRAG_MODE.pan}` ? 'grab' : 'crosshair'
    // Invisible, not removed: the toolbar must not rewrap and resize the canvas.
    const paints = kind === 'paint' && name !== 'eraser'
    const show = (control: HTMLElement, on: boolean): void => {
      control.parentElement?.classList.toggle('unused', !on)
    }
    show(label, paints)
    show(tolerance, name === 'wand')
    hint.title = hint.textContent =
      HINTS[next] ?? (kind === 'measure' ? SHAPE_HINT : '')
  }
  menu.addEventListener('change', () => applyTool(menu.value))
  // Capture: the controller's own Escape handler drops the draft read here.
  addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
      if (stroke) endStroke(false)
      else if (!controller.draft && !controller.edit) applyTool(navTool)
    },
    { capture: true },
  )

  // --- Painting. The controller leaves the left button free for it.
  const slidePoint = (e: PointerEvent): Point | null => {
    const r = canvas.getBoundingClientRect()
    const p = view.slide?.screenToSlide(
      e.clientX - r.left,
      e.clientY - r.top,
      view.screen(),
    )
    return p ? [p.x, p.y] : null
  }
  // Null off the slide.
  const rasterPoint = (e: PointerEvent, on: SlideDrawing): Point | null => {
    const p = slidePoint(e)
    if (!p || !view.slide) return null
    const { width, height } = view.slide.manifest
    const x = Math.round((p[0] / width) * on.width)
    const y = Math.round((p[1] / height) * on.height)
    return x >= 0 && y >= 0 && x < on.width && y < on.height ? [x, y] : null
  }
  const makeDrawing = ({
    width,
    height,
  }: {
    width: number
    height: number
  }) => {
    const scale = Math.min(1, MAX_RASTER / Math.max(width, height))
    return new SlideDrawing(width * scale, height * scale)
  }
  const undoPaint = (): boolean => drawing?.undo() ?? false
  function beginPaint(on: SlideDrawing): void {
    on.beginStroke()
    history.push(undoPaint)
    // The new snapshot overwrote the oldest one.
    if (history.filter((step) => step === undoPaint).length > MAX_PAINT_UNDO)
      history.splice(history.indexOf(undoPaint), 1)
  }
  // The wand's colours: the most detailed level that fits the raster, from the
  // tiles loaded so far (missing ones are requested, so a later click is sharper).
  function wandReference(on: SlideDrawing): Uint8ClampedArray | null {
    const levels = view.slide?.manifest.levels ?? []
    const level = levels.find((l) => l.width <= on.width) ?? levels.at(-1)
    const bitmap = view.slide?.thumbnailBitmap(
      level,
      Math.max(on.width, on.height),
    )
    const c = new OffscreenCanvas(on.width, on.height)
    const cx = c.getContext('2d')
    if (!bitmap || !cx) return null
    cx.drawImage(bitmap, 0, 0, c.width, c.height)
    return cx.getImageData(0, 0, c.width, c.height).data
  }
  function fillAt(e: PointerEvent, isWand: boolean): void {
    const p = drawing && rasterPoint(e, drawing)
    if (!drawing || !p) return
    const ref = isWand ? wandReference(drawing) : null
    if (isWand && !ref) return
    beginPaint(drawing)
    const value = Number(label.value)
    if (ref) drawing.magicWand(ref, ...p, Number(tolerance.value), value, true)
    else drawing.bucketFill(...p, value, true)
  }
  function extendStroke(s: Stroke, e: PointerEvent): void {
    if (s.tap) {
      const { clientX, clientY } = s.tap
      if (Math.hypot(e.clientX - clientX, e.clientY - clientY) > TAP_SLOP)
        endStroke(false)
      return
    }
    if (s.tool === 'outline') {
      const p = slidePoint(e)
      if (p) s.points.push(p)
    } else if (drawing) {
      const p = rasterPoint(e, drawing)
      if (!p) return
      const value = s.tool === 'eraser' ? 0 : Number(label.value)
      const size = Math.max(2, Math.round(drawing.width / 300))
      const last = s.points.at(-1)
      if (last) drawing.line(...last, ...p, value, size, true)
      else {
        beginPaint(drawing)
        drawing.point(...p, value, size, true)
      }
      s.points.push(p)
    }
    view.requestRender()
  }
  function endStroke(isCommitted: boolean): void {
    const s = stroke
    stroke = null
    if (!s) return
    if (s.tap) {
      if (isCommitted) fillAt(s.tap, s.tool === 'wand')
    } else if (s.tool === 'outline') {
      if (isCommitted && vector.addPolygon(s.points, labelColor()))
        history.push(() => vector.removeLast())
    } else if (!isCommitted) {
      if (s.points.length) history.pop()?.()
    } else if (s.tool === 'filled')
      drawing?.fillPen(s.points, Number(label.value), true)
    view.requestRender()
  }
  // No pointer capture: a captured click can swallow the next one elsewhere.
  canvas.addEventListener('pointerdown', (e) => {
    const [kind, name] = tool.split(':')
    const { slide } = view
    if (kind !== 'paint' || !name || !slide || e.button !== 0) return
    // A second finger: the controller pinches.
    if (stroke) endStroke(false)
    if (!e.isPrimary) return
    if (name !== 'outline') drawing ??= makeDrawing(slide.manifest)
    const tap = name === 'bucket' || name === 'wand' ? e : null
    stroke = { pointerId: e.pointerId, tool: name, points: [], tap }
    extendStroke(stroke, e)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (stroke?.pointerId === e.pointerId) extendStroke(stroke, e)
  })
  // On window: a stroke takes no capture, so it can end off the canvas.
  for (const type of ['pointerup', 'pointercancel'] as const)
    addEventListener(type, (e) => {
      if (stroke?.pointerId === e.pointerId) endStroke(type === 'pointerup')
    })

  // --- Drawn after each frame, registered to the slide.
  function drawPaint(screen: NVSlideScreen): void {
    undoButton.disabled = !history.length
    exportButton.disabled = !vector.shapes.length && !annotations.list().length
    const { slide } = view
    overlay.hidden = !drawing && !vector.shapes.length && !stroke
    if (overlay.hidden || !slide) return
    // Sizing also clears.
    overlay.width = canvas.width
    overlay.height = canvas.height
    const dpr = screen.devicePixelRatio ?? 1
    const at = (x: number, y: number): Point => {
      const { xCss, yCss } = slide.slideToScreen(x, y, screen)
      return [xCss * dpr, yCss * dpr]
    }
    if (drawing && lut) {
      if (rasterVersion !== drawing.version) {
        rasterVersion = drawing.version
        raster.width = drawing.width
        raster.height = drawing.height
        const rgba = drawingBitmapToRGBA(
          drawing.img,
          lut.lut,
          lut.min ?? 0,
          PAINT_OPACITY,
        )
        const image = new ImageData(drawing.width, drawing.height)
        image.data.set(rgba)
        raster.getContext('2d')?.putImageData(image, 0, 0)
      }
      const { width, height } = slide.manifest
      const [x0, y0] = at(0, 0)
      const [x1, y1] = at(width, height)
      ctx.imageSmoothingEnabled = false
      // y1 < y0 (row 0 at the bottom) flips it.
      ctx.setTransform(x1 - x0, 0, 0, y1 - y0, x0, y0)
      ctx.drawImage(raster, 0, 0, 1, 1)
      ctx.resetTransform()
    }
    const path = (points: Point[], color: string, isClosed: boolean): void => {
      ctx.beginPath()
      for (const [x, y] of points) ctx.lineTo(...at(x, y))
      if (isClosed) ctx.closePath()
      ctx.lineWidth = 2 * dpr
      ctx.lineJoin = ctx.lineCap = 'round'
      ctx.strokeStyle = color
      ctx.stroke()
    }
    for (const s of vector.shapes) path(s.points, s.color, true)
    if (stroke?.tool === 'outline') path(stroke.points, labelColor(), false)
  }
  view.addRenderListener(drawPaint)

  // --- Undo, Clear and the SVG export, across paint and measurements.
  annotations.addEventListener('added', (e) => {
    const { id } = (e as CustomEvent<{ id: string }>).detail
    history.push(() => annotations.remove(id))
  })
  annotations.addEventListener('annotationHistoryPush', (e) => {
    const { seq } = (e as CustomEvent<{ seq: number }>).detail
    history.push(() => {
      // Discarded, or evicted (the stack keeps 32).
      if (annotations.annotationUndoTop !== seq) return false
      annotations.annotationUndo()
      return true
    })
  })
  undoButton.addEventListener('click', () => {
    let step = history.pop()
    while (step && !step()) step = history.pop()
    view.requestRender()
  })
  function clear(): void {
    endStroke(false)
    controller.cancelGesture()
    annotations.clear()
    vector.clear()
    drawing = null
    rasterVersion = -1
    history.length = 0
    view.requestRender()
  }
  el('clear').addEventListener('click', clear)

  function measuredShapes(): SlideVectorShape[] {
    return annotations.list().map(({ tool, points }) => {
      const outline = slideAnnotationOutline(tool, points).map(
        ({ x, y }): Point => [x, y],
      )
      const [x, y] = outline[0] ?? [0, 0]
      const isPoint = outline.length === 1
      return {
        kind: isPoint || isClosedSlideTool(tool) ? 'polygon' : 'polyline',
        // A one-point line draws nothing: a point exports as a small square.
        points: isPoint
          ? [
              [x - 4, y - 4],
              [x + 4, y - 4],
              [x + 4, y + 4],
              [x - 4, y + 4],
            ]
          : outline,
        color: MEASURE_COLOR,
        strokeWidth: 2,
      }
    })
  }
  exportButton.addEventListener('click', () => {
    if (!view.slide) return
    const { name, width, height } = view.slide.manifest
    const layer = new SlideVectorLayer()
    for (const s of [...vector.shapes, ...measuredShapes()]) layer.add(s)
    const url = URL.createObjectURL(
      new Blob([layer.toSVG(width, height)], { type: 'image/svg+xml' }),
    )
    Object.assign(document.createElement('a'), {
      href: url,
      download: `${name || 'slide'}-annotations.svg`,
    }).click()
    URL.revokeObjectURL(url)
  })

  applyTool(tool)
  return {
    /** Put the tool in force on every pane (one just opened). */
    apply: () => applyTool(tool),
    /** Forget the last slide's paint and steps. */
    clear,
    /** Only one view takes paint and measurements, so comparing offers neither. */
    setComparing(isComparing: boolean): void {
      for (const item of menu.querySelectorAll<
        HTMLOptGroupElement | HTMLOptionElement
      >('[data-single]')) {
        item.disabled = isComparing
        item.title = isComparing ? 'Turn Compare off to use this' : ''
      }
      if (isComparing && !tool.startsWith('nav:')) applyTool(navTool)
    },
  }
}
