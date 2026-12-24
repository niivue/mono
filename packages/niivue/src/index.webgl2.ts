/**
 * NiiVue — WebGL2-only distribution.
 *
 * @packageDocumentation
 */

// biome-ignore-all lint/performance/noBarrelFile assist/source/organizeImports: package entry point
export * from './index.shared'
// Whole-slide-image tile viewer (standalone 2D deep-zoom over HTTP byte ranges).
export { SlideRenderer } from './gl/slide'
export { default, default as NiiVue } from './NVControlWebGL2'
export { createSlideView } from './slide/slideViewWebGL2'
