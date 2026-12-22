# @niivue/nv-ext-microscopy

Microscope file formats for [NiiVue](https://github.com/niivue/mono). So far: Nikon ND2.

Documentation: https://niivue.github.io/mono/docs/packages/nv-ext-microscopy/

```bash
bun add @niivue/nv-ext-microscopy @niivue/niivue
```

```js
import { loadMicroscopyVolumes, openMicroscopy } from '@niivue/nv-ext-microscopy'

const images = await openMicroscopy(file) // a File, Blob or URL
images.map((image) => image.name) // stage positions

await nv.loadVolumes(await loadMicroscopyVolumes(images, { image: 2 }))
await nv.setFrame4D(nv.volumes[0].id, 5) // every channel, read when shown
```

- `image` defaults to 0, the first position. Positions are never joined into one time series.
- One volume per channel, with the file's name and nearest color ramp. Color cameras give RGB24 volumes, visible only when first in the list so they do not cover the others.
- Only 8-bit, 16-bit and float samples, uncompressed or zlib, ND2 2.0 to 3.0. Refused: the older JPEG 2000 files, lossy compression, 16-bit color and custom loops.
- Slices keep the order they were recorded in. The file does not reliably say which end is the top, so a stack may be mirrored in depth.
- Lengths are micrometers, or unitless when the file is not calibrated.
- Only the parts shown are read from a local file; a URL is downloaded whole.
- A recording stopped early offers the positions and time points it holds whole.

The ND2 layout follows [nd2](https://github.com/tlambert03/nd2) (BSD-3-Clause, Talley Lambert).

## Adding a format

Return a `MicroscopyImage` for each image in the file (`src/volumes.ts`) and pick the reader in `src/index.ts`, behind a dynamic import.

## Development

```bash
bunx nx build nv-ext-microscopy
bunx nx test nv-ext-microscopy
```
