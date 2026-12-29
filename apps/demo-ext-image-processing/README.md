# demo-ext-image-processing

Demo app for the [`@niivue/nv-ext-image-processing`](../../packages/nv-ext-image-processing) extension — Otsu thresholding, haze removal, and more.

`register.html` aligns a scan to the MNI152 template with [niimath](https://github.com/rordenlab/niimath) and compares the two as a checkerboard (`volumeCheckerboardSize`), before and after.

## Getting Started

```bash
bun install                          # From monorepo root
bunx nx dev demo-ext-image-processing # Start dev server
```

## Build

```bash
bunx nx build demo-ext-image-processing
```

## Part of the [NiiVue](https://github.com/niivue) ecosystem
