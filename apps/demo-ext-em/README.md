# demo-ext-em

Electron microscopy in NiiVue: protein maps, a Gatan image and a stack of slices through [`@niivue/nv-ext-em`](../../packages/nv-ext-em), and a whole cell streamed as OME-Zarr through [`@niivue/nv-ext-tile`](../../packages/nv-ext-tile). It also opens your own files. The surfaces come from [niimath](https://github.com/niivue/niivue-niimath), loaded when first needed.

```bash
bunx nx dev demo-ext-em
```

The data comes from EMDB, EMPIAR, the BioImage Archive and an image.sc forum post, credited below the image. `VITE_EM_ASSET_BASE` sets where the Gatan image and EMPIAR slices load from (default `https://data.niivue.com/em/`). `?backend=webgl2` picks the backend and `?data=<id>` the dataset (ids in `src/data.ts`).
