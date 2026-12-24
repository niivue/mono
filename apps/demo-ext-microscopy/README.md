# demo-ext-microscopy

Microscope files in NiiVue: Nikon ND2, Zeiss CZI, Leica LIF and Olympus OIR through [`@niivue/nv-ext-microscopy`](../../packages/nv-ext-microscopy). Show and window each channel, play a time series, step through the images of a file, measure, and open your own files.

```bash
bunx nx dev demo-ext-microscopy
```

The samples are credited below the image and in [their README](https://data.niivue.com/microscopy/README.md). `VITE_MICROSCOPY_ASSET_BASE` sets where they load from (default `https://data.niivue.com/microscopy/`). `?backend=webgl2` picks the backend and `?data=` a sample (ids in `src/data.ts`) or the URL of a file whose host allows CORS.
