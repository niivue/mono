# @niivue/nv-ext-microscopy

Microscope file formats for [NiiVue](https://github.com/niivue/mono). Nikon ND2, Zeiss CZI, Leica LIF and LOF, and Olympus / Evident OIR.

Documentation: https://niivue.github.io/mono/docs/packages/nv-ext-microscopy/

```bash
bun add @niivue/nv-ext-microscopy @niivue/niivue
```

```js
import { loadMicroscopyVolumes, openMicroscopy } from '@niivue/nv-ext-microscopy'

const images = await openMicroscopy(file) // a File, Blob or URL
images.map((image) => image.name) // positions, scenes or series

await nv.loadVolumes(await loadMicroscopyVolumes(images, { image: 2 }))
await nv.setFrame4D(nv.volumes[0].id, 5) // every channel, read when shown
```

- `image` defaults to 0, the first one in the file. Positions, scenes, series and the tiles of a Leica tile scan are separate images, never joined.
- One volume per channel, with the file's name and nearest color ramp. Color cameras give RGB24 volumes, visible only when first in the list so they do not cover the others.
- An image that cannot be read is left out with a console warning; when none can, `openMicroscopy` throws the reason.

| Format | Reads | Refuses |
| --- | --- | --- |
| ND2 | every version, uncompressed, zlib or JPEG 2000 (before 2009), 8-bit color | lossy compression, custom loops |
| CZI | uncompressed or Zstandard, scenes, 8-bit color | JPEG XR, mosaics, several views, angles or phases, files split in parts |
| LIF, LOF | series, tiles, lambda scans (a channel per wavelength), any axis order, 8-bit color | rotation and other axes, XLEF projects; FLIM data is not listed |
| OIR | one file | lambda scans, recordings stopped early or that go on in more files |

- Slices keep the order they were recorded in. The file does not reliably say which end is the top, so a stack may be mirrored in depth.
- ND2 files from before 2009 need the optional peer dependency `@niivue/dcm2niix`, which decodes JPEG 2000 planes up to 2048 pixels per side.
- 16-bit color is refused in every format.
- Lengths are micrometers, or unitless when the file is not calibrated.
- Only the parts shown are read from a local file; a URL is downloaded whole.
- An ND2 recording stopped early offers the time points it holds whole. A CZI plane that was not recorded is blank.

The layouts follow [nd2](https://github.com/tlambert03/nd2) (BSD-3-Clause, Talley Lambert) and [czifile](https://github.com/cgohlke/czifile), [liffile](https://github.com/cgohlke/liffile), [oirfile](https://github.com/cgohlke/oirfile) and [imagecodecs](https://github.com/cgohlke/imagecodecs) (BSD-3-Clause, Christoph Gohlke). [zstddec](https://github.com/donmccurdy/zstddec) unpacks Zstandard.

Demo: [`apps/demo-ext-microscopy`](../../apps/demo-ext-microscopy). Its `slide2D.html` shows images with `NVSlide`, whose 2D textures allow larger planes than a volume's.

## Adding a format

Return a `MicroscopyImage` for each image in the file (`src/volumes.ts`) and pick the reader in `src/index.ts`, behind a dynamic import. `stackOf` (`src/stack.ts`) builds one from single planes, `parseXml` (`src/xml.ts`) reads XML metadata.

## Development

```bash
bunx nx build nv-ext-microscopy
bunx nx test nv-ext-microscopy
```
