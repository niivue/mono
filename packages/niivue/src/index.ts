/**
 * NiiVue — WebGPU/WebGL2 medical image visualization library.
 *
 * @packageDocumentation
 */

// biome-ignore-all lint/performance/noBarrelFile assist/source/organizeImports: package entry point
export * from './index.shared'
// Whole-slide-image tile viewer (standalone 2D deep-zoom over HTTP byte ranges).
// NVSlide is the backend-agnostic model; SlideRenderer (WebGL2) /
// SlideRendererGPU (WebGPU) draw it.
export { SlideRenderer } from './gl/slide'
export { default, default as NiiVue } from './NVControl'
export { createSlideView } from './slide/slideViewBoth'
export { SlideRendererGPU } from './wgpu/slide'
