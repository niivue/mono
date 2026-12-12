// Slides whose tiles are separate images, each at its own URL: Deep Zoom
// (DZI) and IIIF Image API services.
// biome-ignore lint/performance/noBarrelFile: package entry point
export {
  buildDziManifest,
  type DziDescriptor,
  DziSource,
  parseDziDescriptor,
} from './dziSource'
export { type IiifImageOptions, IiifImageSource } from './iiifImageSource'
