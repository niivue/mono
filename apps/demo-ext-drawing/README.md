# demo-ext-drawing

Demo app for the [`@niivue/nv-ext-drawing`](../../packages/nv-ext-drawing) extension — bitmap drawing with the magic wand and slice interpolation.

## Getting Started

```bash
bun install              # From monorepo root
bunx nx dev demo-ext-drawing  # Start dev server
```

## Trying a large volume

The page loads `mni152.nii.gz` by default; `?volume=<url>` loads another volume instead (the server must allow cross-origin requests). The status line shows the frame intervals of the last pen stroke and how long a magic wand preview took to reach the screen, so drawing responsiveness can be judged on a volume of any size. For example, a 1057×1024×116 lightsheet sample ([provenance](https://github.com/pwighton/freebrowse-test-data/blob/main/lightsheet/readme.md)):

```
http://localhost:8082/drawing.html?volume=https://raw.githubusercontent.com/pwighton/freebrowse-test-data/refs/heads/main/lightsheet/lightsheet-sample1.nii.gz
```

`?backend=webgpu|webgl2` picks the renderer.

## Build

```bash
bunx nx build demo-ext-drawing
```

## Part of the [NiiVue](https://github.com/niivue) ecosystem
