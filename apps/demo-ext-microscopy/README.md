# demo-ext-microscopy

Microscope files in NiiVue: Nikon ND2, Zeiss CZI, Leica LIF and Olympus OIR through [`@niivue/nv-ext-microscopy`](../../packages/nv-ext-microscopy). Show and window each channel, play a time series, step through the images of a file, measure, and open your own files (for a long OIR recording, select `name.oir` and `name_00001`... together).

- `index.html`: every sample, as volumes: slices and 3D.
- `slide2D.html`: the 2D samples in `NVSlide`, with a minimap. It draws 2D textures, so a plane too large for a 3D texture (2048 pixels on many devices) keeps all its channels. A stack opened here is shown slice by slice. `src/slideSource.ts` adapts a `MicroscopyImage` to a slide source.

```bash
bunx nx dev demo-ext-microscopy
```

The samples are credited below the image and in [their README](https://data.niivue.com/microscopy/README.md). `VITE_MICROSCOPY_ASSET_BASE` sets where they load from (default `https://data.niivue.com/microscopy/`). `?backend=webgl2` picks the backend and `?data=` a sample (ids in `src/data.ts`) or the URL of a file whose host allows CORS.
