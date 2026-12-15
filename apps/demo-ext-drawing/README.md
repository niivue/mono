# demo-ext-drawing

Demo app for the [`@niivue/nv-ext-drawing`](../../packages/nv-ext-drawing) extension — drawing interpolation and segmentation tools.

## Getting Started

```bash
bun install              # From monorepo root
bunx nx dev demo-ext-drawing  # Start dev server
```

## Trying a large volume

Both pages load `mni152.nii.gz` by default; `?volume=<url>` loads another volume instead (the server must allow cross-origin requests). Each page shows, beside the status line, the frame intervals of the last pen stroke, and the magic wand page also shows how long a hover preview took to reach the screen, so drawing responsiveness can be judged on a volume of any size. For example, a 1057×1024×116 lightsheet sample ([provenance](https://github.com/pwighton/freebrowse-test-data/blob/main/lightsheet/readme.md)):

```
http://localhost:8082/magic-wand.html?volume=https://raw.githubusercontent.com/pwighton/freebrowse-test-data/refs/heads/main/lightsheet/lightsheet-sample1.nii.gz
```

`?backend=webgpu|webgl2` picks the renderer.

## Build

```bash
bunx nx build demo-ext-drawing
```

## Part of the [NiiVue](https://github.com/niivue) ecosystem
