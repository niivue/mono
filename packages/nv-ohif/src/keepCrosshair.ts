import type NiiVue from '@niivue/niivue'

/**
 * Run one volume `change` (prepared volumes only), keeping the crosshair's
 * world position. NiiVue stores it as a fraction of the scene box, which the
 * change resizes, and linked panes would follow the move. Core sends `event`
 * with the change, before a frame can broadcast it. Not setCrosshairPos: that
 * fits the point to this pane's voxels and bounds, which also moves the others.
 */
export async function keepCrosshair<T>(
  nv: NiiVue,
  event: 'volumeLoaded' | 'volumeRemoved',
  change: () => Promise<T>,
): Promise<T> {
  const mm = nv.getCrosshairPos()
  const restore = () => {
    nv.crosshairPos = nv.model.mm2scene(mm)
  }
  nv.addEventListener(event, restore, { once: true })
  try {
    return await change()
  } finally {
    nv.removeEventListener(event, restore)
  }
}
