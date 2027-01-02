import { log } from '@/logger'
import type NiiVue from '@/NVControlBase'
import type NVModel from '@/NVModel'
import type { BackendType, NVViewOptions } from '@/NVTypes'
import {
  clearCanvasMessage,
  GRAPHICS_UNAVAILABLE_MESSAGE,
  showCanvasMessage,
} from './canvasMessage'
import {
  getCanvasInstances,
  isSharedCanvas,
  moveCanvasRegistration,
  registerCanvasInstance,
  replaceCanvas,
  unregister,
} from './canvasRegistry'
import {
  initInteraction,
  removeInteractionListeners,
  setupDragAndDrop,
  setupResizeHandler,
} from './interactions'

export type ReinitializeOptions = {
  backend?: BackendType
  isAntiAlias?: boolean
  forceDevicePixelRatio?: number
  forceRestart?: boolean
}

export type ViewLifecycle = {
  attachTo: (
    ctrl: NiiVue,
    id: string,
    isAntiAlias?: boolean | null,
  ) => Promise<NiiVue>
  attachToCanvas: (
    ctrl: NiiVue,
    canvas: HTMLCanvasElement,
    isAntiAlias?: boolean | null,
  ) => Promise<NiiVue>
  recreateView: (
    ctrl: NiiVue,
    backendChanged?: boolean,
    antiAliasChanged?: boolean,
  ) => Promise<void>
  reinitializeView: (
    ctrl: NiiVue,
    options?: ReinitializeOptions,
  ) => Promise<boolean>
  unregister?: (ctrl: NiiVue) => void
}

type SingleBackend = 'webgl2' | 'webgpu'
type ViewInstance = NonNullable<NiiVue['view']> & { context?: unknown }
export type ViewConstructor = new (
  canvas: HTMLCanvasElement,
  model: NVModel,
  options?: NVViewOptions,
) => ViewInstance

const LABEL: Record<SingleBackend, string> = {
  webgl2: 'WebGL2',
  webgpu: 'WebGPU',
}

/**
 * Load the optional thumbnail without letting a bad image abort attach or
 * rebuild: a rejection there would skip handlers and leave a dead view.
 */
async function loadThumbnailSafely(
  view: { loadThumbnail: (url: string) => Promise<void> },
  url: string,
): Promise<void> {
  try {
    await view.loadThumbnail(url)
  } catch (error) {
    log.warn('Failed to load the thumbnail:', error)
  }
}

function replaceCanvasElement(ctrl: NiiVue, cloneDetached = false): void {
  const canvas = ctrl.canvas as HTMLCanvasElement
  if (!canvas.parentNode && !cloneDetached) return
  replaceCanvas(ctrl)
}

function restoreSharedCanvas(
  ctrl: NiiVue,
  oldCanvas: HTMLCanvasElement,
  siblings: NiiVue[],
): void {
  const current = ctrl.canvas as HTMLCanvasElement
  if (current !== oldCanvas) {
    current.parentNode?.replaceChild(oldCanvas, current)
    for (const c of getCanvasInstances(current) ?? []) c.canvas = oldCanvas
    moveCanvasRegistration(current, oldCanvas)
  }
  for (const sib of siblings) {
    if (!getCanvasInstances(oldCanvas)?.has(sib)) continue
    if (sib.opts.isInteractionEnabled === false) continue
    initInteraction(sib)
    setupDragAndDrop(sib)
  }
}

async function finishViewRebuild(
  ctrl: NiiVue,
  backend: SingleBackend,
): Promise<void> {
  if (!ctrl.view) return
  ctrl._wireViewHooks()
  if (ctrl.opts.thumbnail && ctrl.model.ui.isThumbnailVisible) {
    await loadThumbnailSafely(ctrl.view, ctrl.opts.thumbnail as string)
    if (ctrl.isDestroyed) return
  }
  if (ctrl.opts.isInteractionEnabled !== false) initInteraction(ctrl)
  if (ctrl.opts.isInteractionEnabled !== false) setupDragAndDrop(ctrl)
  setupResizeHandler(ctrl)
  await ctrl._rebuildViewResources()
  if (ctrl.isDestroyed) return
  if (ctrl.model.drawingVolume) ctrl.refreshDrawing()
  ctrl.restoreSlidePlaneView()
  ctrl.view.resize()
  ctrl.drawScene()
  ctrl.emit('viewAttached', {
    canvas: ctrl.canvas as HTMLCanvasElement,
    backend,
  })
}

/**
 * Unified view lifecycle for both single-backend and dual-backend
 * distributions. Imports neither view class so single-backend bundles stay
 * isolated.
 */
export function createViewLifecycle(
  views: Partial<Record<SingleBackend, ViewConstructor>>,
  isSupported: Partial<Record<SingleBackend, () => boolean>> = {},
): Required<ViewLifecycle> {
  const available = Object.keys(views) as SingleBackend[]
  const onlyBackend: SingleBackend | null =
    available.length === 1 ? available[0] : null
  const onlyMsg = onlyBackend
    ? `This niivue distribution includes only ${LABEL[onlyBackend]}.`
    : ''

  async function attachTo(
    ctrl: NiiVue,
    id: string,
    isAntiAlias: boolean | null = null,
  ): Promise<NiiVue> {
    await attachToCanvas(
      ctrl,
      document.getElementById(id) as HTMLCanvasElement,
      isAntiAlias,
    )
    log.debug('attached to element with id: ', id)
    return ctrl
  }

  async function attachToCanvas(
    ctrl: NiiVue,
    canvas: HTMLCanvasElement,
    isAntiAlias: boolean | null = null,
  ): Promise<NiiVue> {
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      throw new Error('NiiVue requires a valid HTMLCanvasElement')
    }
    if (typeof isAntiAlias === 'boolean') {
      ctrl.opts.isAntiAlias = isAntiAlias
    }
    const requestedBackend = ctrl.opts.backend
    if (onlyBackend && requestedBackend && requestedBackend !== onlyBackend) {
      throw new Error(
        `${onlyMsg} Requested backend '${requestedBackend}' is unavailable.`,
      )
    }
    ctrl.canvas = canvas
    clearCanvasMessage(canvas)
    registerCanvasInstance(ctrl, canvas)

    const order: SingleBackend[] = onlyBackend
      ? [onlyBackend]
      : ctrl.opts.backend === 'webgl2'
        ? ['webgl2']
        : // Twice: a first WebGL2 attempt can find the canvas locked.
          ['webgpu', 'webgl2', 'webgl2']
    let lastError: unknown
    let contextLocked = false
    let view: ViewInstance | null = null
    let attachedBackend: SingleBackend = order[0]
    ctrl.view = null

    for (let i = 0; i < order.length && !ctrl.isDestroyed; i++) {
      const backend = order[i]
      if (!onlyBackend) ctrl.opts.backend = backend
      if (i > 0) {
        if ((getCanvasInstances(canvas)?.size ?? 0) > 1) {
          log.warn('Cannot fall back to webgl2 on a shared canvas; aborting')
          break
        }
        // The caller holds this canvas (a React ref, its listeners): swap it
        // only when the failed backend locked its context.
        if (contextLocked) replaceCanvas(ctrl)
        canvas = ctrl.canvas as HTMLCanvasElement
        registerCanvasInstance(ctrl, canvas)
        log.warn(
          `${order[i - 1]} backend unavailable; falling back to ${backend}`,
        )
      }
      const ViewCtor = views[backend]
      if (!ViewCtor) continue
      const candidate = new ViewCtor(canvas, ctrl.model, ctrl.opts)
      try {
        await candidate.init()
        view = candidate
        attachedBackend = backend
        break
      } catch (error) {
        lastError = error
        log.error(`Failed to initialize ${backend} view:`, error)
        // A canvas that gives no WebGL2 context may be locked from before.
        contextLocked = backend === 'webgl2' || Boolean(candidate.context)
        try {
          candidate.destroy()
        } catch {
          // ignore teardown errors after partial init
        }
      }
    }

    // destroy() found no view to free, and wants no fallback or error message.
    if (ctrl.isDestroyed) {
      view?.destroy()
      unregister(ctrl)
      return ctrl
    }
    if (!view) {
      ctrl.view = null
      unregister(ctrl)
      if (!onlyBackend) ctrl.opts.backend = requestedBackend
      showCanvasMessage(
        ctrl.canvas as HTMLCanvasElement,
        GRAPHICS_UNAVAILABLE_MESSAGE,
      )
      throw (
        lastError ??
        new Error('NiiVue: failed to initialize a graphics backend')
      )
    }

    ctrl.view = view
    try {
      ctrl._wireViewHooks()
      if (ctrl.opts.thumbnail) {
        ctrl.model.ui.isThumbnailVisible = true
        ctrl.model.ui.thumbnailUrl = ctrl.opts.thumbnail as string
        await loadThumbnailSafely(view, ctrl.model.ui.thumbnailUrl)
        if (ctrl.isDestroyed) return ctrl
      }
      if (ctrl.opts.isInteractionEnabled !== false) initInteraction(ctrl)
      if (ctrl.opts.isInteractionEnabled !== false) setupDragAndDrop(ctrl)
      setupResizeHandler(ctrl)
      view.resize()
    } catch (error) {
      // E.g. an overlay throwing on the first resize: tear down so a retry
      // starts clean and later controllers do not see a shared canvas.
      removeInteractionListeners(ctrl)
      ctrl.resizeObserver?.disconnect()
      ctrl.resizeObserver = null
      ctrl._dprMediaQuery?.mql.removeEventListener(
        'change',
        ctrl._dprMediaQuery.handler,
      )
      ctrl._dprMediaQuery = null
      try {
        view.destroy()
      } catch {
        // keep the original error
      }
      ctrl.view = null
      ctrl._unwireViewHooks()
      unregister(ctrl)
      if (!onlyBackend) ctrl.opts.backend = requestedBackend
      throw error
    }
    ctrl.emit('viewAttached', {
      canvas: ctrl.canvas as HTMLCanvasElement,
      backend: attachedBackend,
    })
    return ctrl
  }

  async function recreateView(
    ctrl: NiiVue,
    backendChanged = false,
    antiAliasChanged = false,
  ): Promise<void> {
    ctrl.emit('viewDestroyed')
    ctrl.view?.destroy()
    ctrl.view = null
    ctrl.model.clearAllGPUResources()
    removeInteractionListeners(ctrl)
    if (ctrl.resizeObserver) {
      ctrl.resizeObserver.disconnect()
    }
    const activeBackend: SingleBackend =
      onlyBackend ?? (ctrl.opts.backend === 'webgl2' ? 'webgl2' : 'webgpu')
    const siblings = backendChanged
      ? [...(getCanvasInstances(ctrl.canvas) ?? [])].filter((c) => c !== ctrl)
      : []
    for (const sib of siblings) removeInteractionListeners(sib)
    const oldCanvas = ctrl.canvas as HTMLCanvasElement
    if (!isSharedCanvas(ctrl) || backendChanged) {
      replaceCanvasElement(
        ctrl,
        backendChanged || (antiAliasChanged && activeBackend === 'webgl2'),
      )
    }
    const ViewCtor = views[activeBackend] as ViewConstructor
    let view: ViewInstance | undefined
    try {
      view = new ViewCtor(
        ctrl.canvas as HTMLCanvasElement,
        ctrl.model,
        ctrl.opts,
      )
      await view.init()
    } catch (error) {
      try {
        view?.destroy()
      } catch {
        // keep the original error
      }
      if (siblings.length > 0) {
        restoreSharedCanvas(ctrl, oldCanvas, siblings)
        ctrl.opts.backend = siblings[0]?.opts.backend
      }
      throw error
    }
    // With no view, the rebuild below does nothing but its siblings' share.
    if (ctrl.isDestroyed) view.destroy()
    else ctrl.view = view
    let failure: { error: unknown } | undefined
    try {
      await finishViewRebuild(ctrl, activeBackend)
    } catch (error) {
      failure = { error }
    }
    for (const sib of siblings) {
      if (!getCanvasInstances(ctrl.canvas)?.has(sib)) continue
      sib.opts.backend = ctrl.opts.backend
      if (ctrl.opts.backend === 'webgl2') {
        sib.opts.isAntiAlias = ctrl.opts.isAntiAlias
      }
      if (!sib.view) continue
      try {
        await recreateView(sib)
      } catch (error) {
        log.error(
          'Failed to rebuild a sibling view on the shared canvas:',
          error,
        )
        failure ??= { error }
      }
    }
    if (failure) throw failure.error
  }

  async function reinitializeView(
    ctrl: NiiVue,
    options: ReinitializeOptions = {},
  ): Promise<boolean> {
    const newAntiAlias = options.isAntiAlias ?? ctrl.opts.isAntiAlias
    const newBackend: BackendType | undefined =
      options.backend ?? ctrl.opts.backend
    const newPixelRatio =
      options.forceDevicePixelRatio ?? ctrl.opts.forceDevicePixelRatio ?? -1
    const forceRestart = options.forceRestart ?? true

    if (onlyBackend) {
      if (newBackend !== onlyBackend) {
        log.warn(`${onlyMsg} Expected backend '${onlyBackend}'.`)
        return false
      }
      if (isSupported[onlyBackend] && !isSupported[onlyBackend]()) {
        log.warn(`${LABEL[onlyBackend]} is not supported in this browser.`)
        return false
      }
    } else {
      if (newBackend !== 'webgpu' && newBackend !== 'webgl2') {
        log.warn(
          `Invalid backend: ${newBackend}. Expected 'webgpu' or 'webgl2'.`,
        )
        return false
      }
      if (
        newBackend === 'webgpu' &&
        newBackend !== ctrl.opts.backend &&
        isSupported.webgpu &&
        !isSupported.webgpu()
      ) {
        log.warn('WebGPU is not supported in this browser.')
        return false
      }
    }

    const backendChanged = !onlyBackend && newBackend !== ctrl.opts.backend
    const antiAliasChanged = Boolean(newAntiAlias) !== ctrl.isAntiAlias
    const pixelRatioChanged = newPixelRatio !== ctrl.opts.forceDevicePixelRatio

    if (
      !forceRestart &&
      !backendChanged &&
      !antiAliasChanged &&
      !pixelRatioChanged
    ) {
      return true
    }
    if (
      antiAliasChanged &&
      !backendChanged &&
      newBackend === 'webgl2' &&
      isSharedCanvas(ctrl)
    ) {
      log.warn('Cannot change antialiasing on a canvas shared by other views.')
      return false
    }

    ctrl.opts.backend = newBackend
    ctrl.opts.isAntiAlias = Boolean(newAntiAlias)
    ctrl.opts.forceDevicePixelRatio = newPixelRatio

    try {
      if (forceRestart || backendChanged || antiAliasChanged) {
        await recreateView(ctrl, backendChanged, antiAliasChanged)
      }
      if (pixelRatioChanged) ctrl.devicePixelRatio = newPixelRatio
      return true
    } catch (err) {
      log.error('Failed to reinitialize view:', err)
      return false
    }
  }

  return {
    attachTo,
    attachToCanvas,
    recreateView,
    reinitializeView,
    unregister,
  }
}

/** Build the lifecycle for a distribution that ships one backend. */
export function singleBackendLifecycle(
  backend: SingleBackend,
  View: ViewConstructor,
  isSupported: () => boolean = () => true,
): Required<ViewLifecycle> {
  return createViewLifecycle({ [backend]: View }, { [backend]: isSupported })
}
