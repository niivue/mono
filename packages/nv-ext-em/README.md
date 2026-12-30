# @niivue/nv-ext-em

Electron microscopy formats for [NiiVue](https://github.com/niivue): MRC and CCP4 maps, Gatan DM3 and DM4 images, and stacks of single-slice files.

Documentation: https://niivue.github.io/mono/docs/packages/nv-ext-em/

```bash
bun add @niivue/nv-ext-em @niivue/niivue
```

```ts
import NiiVue from '@niivue/niivue'
import { registerEmLoaders, stackSlices } from '@niivue/nv-ext-em'

const nv = new NiiVue()
registerEmLoaders(nv)
await nv.attachTo('gl1')
await nv.loadVolumes([{ url: 'emd_2225.map.gz' }])

const stack = await stackSlices(files, { spacingUm: [0.005, 0.005, 0.008] })
await nv.loadVolumes([{ url: stack }])
```

| Extension | Opens as |
|-----------|----------|
| `.mrc` `.map` `.ccp4` `.rec` | Volume |
| `.mrcs` `.st` `.ali` | Series of images |
| `.dm3` `.dm4` | Image or volume; a series when the third axis is not a length |
| list of `.tif` `.dm3` `.dm4` | Volume, through `stackSlices` |

- Headers are in micrometres, which NiiVue converts to mm on loading; a file that states no pixel size takes one pixel as 1 mm, with a console warning. MRC keeps the file's origin. TIFF and DM images open with row 0 at the top.
- `.mrc` is also used for image stacks. One that says so (space group 0) still opens as a volume, with a console warning; `readMrc(buffer, 'frames')` reads it as a series.
- A DM file with several images opens the first and warns; `readDm(buffer, index)` reads the others.
- Refused: complex, RGB, multi-channel and 4-bit images, spectra, MRC volume stacks, skewed cells and any axis over 32,767.
- `stackSlices` needs aligned, evenly spaced slices of one size and data type (and pixel size, where stated), and the spacing, which files seldom state in full. It refuses a gap in numbered names, and output above 1.9 GB (convert to OME-Zarr and stream it with [`@niivue/nv-ext-tile`](../nv-ext-tile)).
- A file is decoded on the page's main thread, whole and in memory.

Demo: [`apps/demo-ext-em`](../../apps/demo-ext-em).

## Development

```bash
bunx nx build nv-ext-em
bunx nx test nv-ext-em
```
