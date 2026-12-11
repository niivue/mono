import type { NiiVue, PropertyChangeDetail } from '@niivue/niivue'
import { SLICE_TYPE, VOLUME_RENDER_MODE } from '@niivue/niivue'
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  applyCinematicLook,
  cinematicLooks,
  hasSegments,
  pickedLook,
} from './cinematicLooks'
import { NIIVUE_SLICE_TYPES } from './commands'
import {
  NIIVUE_VR_PRESETS,
  type PresetDisplay,
  shownPreset,
  togglePreset,
} from './vrPresets'

const VIEWS: Array<[label: string, sliceType: string]> = [
  ['Axial', 'axial'],
  ['Sagittal', 'sagittal'],
  ['Coronal', 'coronal'],
  ['Multiplanar', 'multiplanar'],
  ['3D', 'render'],
  ['3D Cinematic', 'cinematic'],
]
const CINEMATIC = VOLUME_RENDER_MODE.CINEMATIC as number

// '3D' is the plain composite render; '3D Cinematic' the path tracer.
const isActive = (key: string, sliceType: number | undefined, mode: number) =>
  key === 'cinematic'
    ? sliceType === SLICE_TYPE.RENDER && mode === CINEMATIC
    : NIIVUE_SLICE_TYPES[key] === sliceType &&
      !(key === 'render' && mode === CINEMATIC)
export const PRIMARY = '#5acce6'
// The pane menus' dropdown and their toggle button.
export const MENU_PANEL: CSSProperties = {
  padding: '4px 0',
  background: '#090c29',
  border: '1px solid #3a3f99',
  borderRadius: 6,
}
export const MENU_TOGGLE: CSSProperties = {
  background: 'transparent',
  border: 0,
  padding: 2,
  cursor: 'pointer',
}

/**
 * Hover state of the menu's pane (`ref`'s parent, once `ready`); leaving the
 * pane also closes the menu.
 */
export function usePaneHover(
  ref: RefObject<HTMLDivElement | null>,
  ready: unknown,
) {
  const [hover, setHover] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const pane = ready ? ref.current?.parentElement : undefined
    if (!pane) return
    const enter = () => setHover(true)
    const leave = () => {
      setHover(false)
      setOpen(false)
    }
    // Mounted under a pointer already over the pane: no pointerenter will come.
    if (pane.matches(':hover')) enter()
    pane.addEventListener('pointerenter', enter)
    pane.addEventListener('pointerleave', leave)
    return () => {
      pane.removeEventListener('pointerenter', enter)
      pane.removeEventListener('pointerleave', leave)
    }
  }, [ready, ref])
  return [hover || open, open, setOpen] as const
}

const item = (active: boolean): CSSProperties => ({
  display: 'block',
  width: '100%',
  padding: '4px 12px',
  textAlign: 'left',
  background: active ? 'rgba(90, 204, 230, 0.2)' : 'transparent',
  color: active ? PRIMARY : '#d1d5db',
  border: 0,
  font: 'inherit',
  cursor: 'pointer',
})

// OHIF's OrientationSwitch glyph: a plane with its normal.
const Glyph = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    fill="none"
    stroke={PRIMARY}
    strokeWidth="1.5"
    aria-hidden="true"
  >
    <path d="M2 12 L8 15 L16 11 L10 8 Z" />
    <path d="M9 11.5 V2.5 M7 4.5 L9 2.5 L11 4.5" />
  </svg>
)

/**
 * The pane's upper-left orientation menu, as cornerstone's viewport action
 * corner (OHIF draws that only inside its cornerstone viewport): shown while
 * the pointer is over the pane, it sets this pane's view. 3D Cinematic also
 * lists its looks, and a CT pane in 3D cornerstone's volume-rendering presets
 * (VIEWPORT_PRESETS names). Picking the shown one again clears it.
 */
export function OrientationMenu({
  nv,
  modality,
  protocol,
}: {
  nv: NiiVue | null
  modality?: unknown
  /** The hanging protocol's load and display keys. */
  protocol?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  // The menu (and so the ref) mounts only once nv is set.
  const [visible, open, setOpen] = usePaneHover(ref, nv)
  const [sliceType, setSliceType] = useState<number | undefined>(nv?.sliceType)
  const [renderMode, setRenderMode] = useState(0)
  const [preset, setPreset] = useState<string>()
  const beforePreset = useRef<PresetDisplay>(undefined)
  // 3D Cinematic's look, by name; undefined is the default.
  const [look, setLook] = useState<string>()
  useEffect(() => {
    if (!nv) return
    const update = () => applyCinematicLook(nv, modality, look)
    const onChange = (e: CustomEvent<PropertyChangeDetail>) => {
      if (e.detail.property === 'volumeRenderMode') update()
    }
    update()
    nv.addEventListener('change', onChange)
    nv.addEventListener('drawingChanged', update)
    nv.addEventListener('volumeLoaded', update)
    return () => {
      nv.removeEventListener('change', onChange)
      nv.removeEventListener('drawingChanged', update)
      nv.removeEventListener('volumeLoaded', update)
    }
  }, [nv, modality, look])
  // The CT preset on show as the volume unloads, and the protocol it was
  // picked under: a same-series reload under that protocol shows it again.
  const shownOnUnload = useRef<string>(undefined)
  const pickedUnder = useRef<string>(undefined)
  useEffect(() => {
    // A pick does not outlive a protocol change, even if the protocol returns.
    if (pickedUnder.current !== protocol) {
      pickedUnder.current = undefined
      beforePreset.current = undefined
    }
    if (!nv) return
    const want = shownOnUnload.current
    const now = shownPreset(nv.volumes[0]?.colormap, undefined)
    // Show the wanted preset again, or clear the protocol's one the user cleared.
    const name = want ?? now
    if (name && want !== now && pickedUnder.current === protocol)
      beforePreset.current = togglePreset(nv, name, now, undefined)
    return () => {
      shownOnUnload.current = shownPreset(nv.volumes[0]?.colormap, undefined)
    }
  }, [nv, protocol])
  if (!nv) return null
  const isRender = sliceType === SLICE_TYPE.RENDER
  const isCinematic = isRender && renderMode === CINEMATIC
  const segments = hasSegments(nv)
  const shown = isCinematic
    ? pickedLook(modality, segments, look)?.label
    : shownPreset(nv.volumes[0]?.colormap, preset)
  const pick = (name: string) => {
    if (isCinematic) setLook(name === shown ? undefined : name)
    else {
      beforePreset.current = togglePreset(nv, name, shown, beforePreset.current)
      pickedUnder.current = protocol
      setPreset(name)
    }
    setOpen(false)
  }
  const presets = isRender && modality === 'CT' ? NIIVUE_VR_PRESETS : {}
  const sections = [
    isCinematic ? cinematicLooks(modality, segments) : [],
    Object.keys(presets).map((label) => ({ label, title: undefined })),
  ]
  return (
    <div
      ref={ref}
      style={{ position: 'absolute', left: 8, top: 6, zIndex: 2, fontSize: 14 }}
    >
      {visible ? (
        <button
          type="button"
          title="Change viewport orientation"
          data-cy="niivue-orientation-menu"
          onClick={() => {
            setSliceType(nv.sliceType)
            setRenderMode(nv.volumeRenderMode)
            setOpen((o) => !o)
          }}
          style={{ ...MENU_TOGGLE, display: 'flex' }}
        >
          <Glyph />
        </button>
      ) : null}
      {open ? (
        <div style={{ ...MENU_PANEL, marginTop: 4, minWidth: 140 }}>
          {VIEWS.map(([label, key]) => (
            <button
              key={key}
              type="button"
              style={item(isActive(key, sliceType, renderMode))}
              onClick={() => {
                // Any pick but '3D Cinematic' restores the plain render, so a
                // later 3D view (toolbar, hotkey, multiplanar tile) is not path traced.
                nv.volumeRenderMode =
                  key === 'cinematic'
                    ? CINEMATIC
                    : (VOLUME_RENDER_MODE.COMPOSITE as number)
                nv.sliceType = (NIIVUE_SLICE_TYPES[key] ??
                  SLICE_TYPE.RENDER) as number
                setOpen(false)
              }}
            >
              {label}
            </button>
          ))}
          {sections.flatMap((section) =>
            section.map(({ label, title }, i) => (
              <button
                key={label}
                type="button"
                title={title}
                style={{
                  ...item(label === shown),
                  ...(i === 0 ? { borderTop: '1px solid #3a3f99' } : {}),
                }}
                onClick={() => pick(label)}
              >
                {label}
              </button>
            )),
          )}
        </div>
      ) : null}
    </div>
  )
}
