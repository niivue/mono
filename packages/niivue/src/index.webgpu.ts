/**
 * NiiVue — WebGPU-only distribution.
 *
 * @packageDocumentation
 */

// biome-ignore-all lint/performance/noBarrelFile assist/source/organizeImports: package entry point
export * from './index.shared'
// Whole-slide-image tile viewer (standalone 2D deep-zoom over HTTP byte ranges).
export { default, default as NiiVue } from './NVControlWebGPU'
export { createSlideView } from './slide/slideViewWebGPU'
export { SlideRendererGPU } from './wgpu/slide'
