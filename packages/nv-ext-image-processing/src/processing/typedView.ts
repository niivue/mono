/**
 * Wrap an ArrayBuffer as a typed view based on NIfTI datatype code.
 * Self-contained (no niivue imports) to keep the inline worker bundle small.
 */
export function toTypedView(
  img: ArrayLike<number> | ArrayBuffer,
  dt: number,
): ArrayLike<number> {
  if (!(img instanceof ArrayBuffer)) return img
  switch (dt) {
    case 2:
      return new Uint8Array(img)
    case 4:
      return new Int16Array(img)
    case 8:
      return new Int32Array(img)
    case 16:
      return new Float32Array(img)
    case 64:
      return new Float64Array(img)
    case 256:
      return new Int8Array(img)
    case 512:
      return new Uint16Array(img)
    case 768:
      return new Uint32Array(img)
    default:
      return new Float32Array(img)
  }
}
