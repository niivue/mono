// Overlay lifecycle hook types — pure type aliases over @niivue/uikit so
// core and uikit share one structural contract with zero runtime import.

import type {
  UIKitBackendHandle,
  UIKitOverlayBounds,
  UIKitOverlayFrame,
  UIKitOverlayRenderer,
} from '@niivue/uikit'

export type OverlayBackendHandle = UIKitBackendHandle
export type OverlayBounds = UIKitOverlayBounds
export type OverlayFrame = UIKitOverlayFrame
export type OverlayRenderer = UIKitOverlayRenderer
