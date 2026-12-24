import type {
  ImageFromUrlOptions,
  NiiVueOptions,
  NVImage,
} from '@niivue/niivue'
import NiiVue, { SLICE_TYPE } from '@niivue/niivue'
import {
  defaultViewerOptions,
  extractVisualProps,
  type VolumeVisualProps,
  volumeIndexByKey,
  volumeKey,
  volumeVisualUpdates,
} from '@niivue/niivue/scene'
import type { CSSProperties } from 'react'
import { useEffect, useRef } from 'react'
import type { OptionValues } from './nvviewer-options'
import { applyLiveOptions, signature, splitOptions } from './nvviewer-options'

export interface NvViewerProps {
  volumes?: ImageFromUrlOptions[]
  options?: Partial<NiiVueOptions>
  sliceType?: number
  className?: string
  style?: CSSProperties
  onLocationChange?: (data: unknown) => void
  onImageLoaded?: (volume: NVImage) => void
  onError?: (error: unknown) => void
}

export const NvViewer = ({
  volumes,
  options,
  sliceType = SLICE_TYPE.AXIAL,
  className,
  style,
  onLocationChange,
  onImageLoaded,
  onError,
}: NvViewerProps) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const nvRef = useRef<NiiVue | null>(null)
  const loadedVolumesRef = useRef<Map<string, VolumeVisualProps>>(new Map())

  // Store latest callbacks in refs
  const onLocationChangeRef = useRef(onLocationChange)
  onLocationChangeRef.current = onLocationChange
  const onImageLoadedRef = useRef(onImageLoaded)
  onImageLoadedRef.current = onImageLoaded
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const sliceTypeRef = useRef(sliceType)
  sliceTypeRef.current = sliceType

  // Effects key on option values, not identity, so an inline object is free.
  const optionsRef = useRef(options)
  optionsRef.current = options
  const { live, construction } = splitOptions(NiiVue.prototype, options)
  const liveRef = useRef(live)
  liveRef.current = live
  const constructionRef = useRef(construction)
  constructionRef.current = construction
  const liveKey = signature(live)
  const constructionKey = signature(construction)
  const appliedRef = useRef<OptionValues>({})

  // Initialize NiiVue instance; recreated only when a construction-only option changes
  // biome-ignore lint/correctness/useExhaustiveDependencies: constructionKey is the trigger
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const canvas = document.createElement('canvas')
    canvas.className = 'niivue-canvas'
    canvas.style.position = 'absolute'
    canvas.style.top = '0'
    canvas.style.left = '0'
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    container.appendChild(canvas)

    const mergedOptions: Partial<NiiVueOptions> = {
      ...defaultViewerOptions,
      ...optionsRef.current,
    }

    const nv = new NiiVue(mergedOptions)
    appliedRef.current = liveRef.current

    // A load still in flight when this viewer is replaced settles late; only
    // the current viewer reports.
    nv.addEventListener('locationChange', (evt) => {
      if (nvRef.current === nv) onLocationChangeRef.current?.(evt.detail)
    })
    nv.addEventListener('volumeLoaded', (evt) => {
      if (nvRef.current === nv) onImageLoadedRef.current?.(evt.detail.volume)
    })

    // attachToCanvas is async in the new API
    nv.attachToCanvas(canvas).then(() => {
      nv.sliceType = sliceTypeRef.current
    })
    nvRef.current = nv

    const ro = new ResizeObserver(() => {
      nv.resize()
    })
    ro.observe(container)

    return () => {
      ro.disconnect()
      nv.destroy()
      canvas.width = 0
      canvas.height = 0
      canvas.remove()
      nvRef.current = null
      loadedVolumesRef.current.clear()
    }
  }, [constructionKey])

  // Apply live option changes to the existing instance
  // biome-ignore lint/correctness/useExhaustiveDependencies: liveKey is the trigger
  useEffect(() => {
    const nv = nvRef.current
    if (!nv) return
    applyLiveOptions(
      nv,
      appliedRef.current,
      liveRef.current,
      (err) => onErrorRef.current?.(err),
      constructionRef.current,
    )
    appliedRef.current = liveRef.current
  }, [liveKey])

  // Handle sliceType changes
  useEffect(() => {
    const nv = nvRef.current
    if (nv) {
      nv.sliceType = sliceType
    }
  }, [sliceType])

  // Handle volume diffing (add/remove/update visual props); a recreated viewer reloads them
  // biome-ignore lint/correctness/useExhaustiveDependencies: constructionKey marks a new instance
  useEffect(() => {
    const nv = nvRef.current
    if (!nv) return

    const desiredUrls = new Set((volumes ?? []).map(volumeKey))
    const currentVolumes = loadedVolumesRef.current

    // Remove volumes no longer in the list
    for (const url of currentVolumes.keys()) {
      if (!desiredUrls.has(url)) {
        const volIdx = volumeIndexByKey(nv.volumes, url)
        if (volIdx >= 0) {
          nv.removeVolume(volIdx).catch((err: unknown) => {
            onErrorRef.current?.(err)
          })
        }
        currentVolumes.delete(url)
      }
    }

    for (const opts of volumes ?? []) {
      const urlKey = volumeKey(opts)
      if (!currentVolumes.has(urlKey)) {
        // Add new volumes
        const props = extractVisualProps(opts)
        currentVolumes.set(urlKey, props)
        nv.addVolume(opts).catch((err: unknown) => {
          // A rebuilt viewer owns the map now; a late failure from the old
          // one must not drop the new viewer's entry or report.
          if (nvRef.current !== nv) return
          currentVolumes.delete(urlKey)
          onErrorRef.current?.(err)
        })
      } else {
        // Update visual props on already-loaded volumes
        const prev = currentVolumes.get(urlKey) as VolumeVisualProps
        const next = extractVisualProps(opts)

        const volIdx = volumeIndexByKey(nv.volumes, urlKey)
        if (volIdx < 0) continue

        const updates = volumeVisualUpdates(next, prev)
        if (Object.keys(updates).length > 0) {
          // A queued GPU update can reject (#467).
          nv.setVolume(volIdx, updates).catch((err: unknown) => {
            onErrorRef.current?.(err)
          })
        }

        currentVolumes.set(urlKey, next)
      }
    }
  }, [volumes, constructionKey])

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ position: 'relative', ...style }}
    />
  )
}
