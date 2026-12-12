/**
 * Browser-side slide fixture factories merged onto `window.__e2eHelpers` in `sharedPage.ts`.
 */
export const SLIDE_FIXTURES_INSTALL = `
  Object.assign(window.__e2eHelpers, {
    rgbaManifest(id, n) {
      return {
        id,
        name: id,
        width: n,
        height: n,
        dtype: 'uint8',
        channels: 'rgba',
        levels: [
          {
            index: 0,
            width: n,
            height: n,
            downsample: 1,
            tileWidth: n,
            tileHeight: n,
            columns: 1,
            rows: 1,
            codec: 'raw-rgba',
            tiles: [{ x: 0, y: 0, width: n, height: n }],
          },
        ],
      }
    },
    solidRgba(n, rgba) {
      const out = new Uint8Array(n * n * 4)
      for (let i = 0; i < n * n; i++) out.set(rgba, 4 * i)
      return out
    },
    swapIccLut() {
      const swap = new Uint8Array(32)
      for (let e = 0; e < 8; e++)
        swap.set([e & 4 ? 255 : 0, e & 2 ? 255 : 0, e & 1 ? 255 : 0, 255], 4 * e)
      return swap
    },
    planeManifest2x2(w, t, z) {
      return {
        id: 'planes',
        name: 'planes',
        width: w,
        height: w,
        dtype: 'uint8',
        channels: 'gray',
        channelInfo: [{ name: 'g', active: true }],
        levels: [
          {
            index: 0,
            width: w,
            height: w,
            downsample: 1,
            columns: 2,
            rows: 2,
            tileWidth: t,
            tileHeight: t,
            bitsStored: 8,
            plane: { z, t: 0 },
            tiles: [0, 1, 2, 3].map((i) => ({
              x: i % 2,
              y: i >> 1,
              width: t,
              height: t,
            })),
          },
        ],
      }
    },
  })
`
