/** Header keyword to its value, strings unquoted. */
export type FitsCards = ReadonlyMap<string, string>

/** A header number; FITS allows a `D` exponent. `fallback` when absent. */
export function fitsNumber(
  cards: FitsCards,
  key: string,
  fallback: number,
): number {
  const text = cards.get(key)
  const value = text ? Number(text.replace(/d/i, 'E')) : fallback
  if (!Number.isFinite(value)) throw new Error(`${key} is ${text}`)
  return value
}

const DEGREE = Math.PI / 180

/**
 * Right ascension and declination, in degrees in the header's own frame, of a
 * FITS pixel (the first pixel's centre is 1, 1); null off the projection.
 * https://fits.gsfc.nasa.gov/fits_wcs.html
 */
export type FitsSky = (x: number, y: number) => [number, number] | null

/**
 * The sky coordinates `cards` state for image axes 1 and 2, or null unless
 * they are plain RA and Dec in TAN or SIN: a distortion or another projection
 * is left out rather than shown slightly wrong.
 */
export function fitsSky(cards: FitsCards): FitsSky | null {
  const projection = /^RA---(TAN|SIN)$/.exec(cards.get('CTYPE1') ?? '')?.[1]
  if (!projection || cards.get('CTYPE2') !== `DEC--${projection}`) return null
  if (['CUNIT1', 'CUNIT2'].some((k) => !/^(deg)?$/.test(cards.get(k) ?? '')))
    return null
  const num = (key: string, fallback = 0) => fitsNumber(cards, key, fallback)
  try {
    for (const key of cards.keys()) {
      // Lookup tables, SIP polynomials, and the Digitized Sky Survey's plate solution, which
      // corrects the TAN one stated beside it.
      if (/^((CPDIS|CQDIS|D2IMDIS)[12]|[AB]_ORDER|AMD[XY]1)$/.test(key))
        return null
      // Projection parameters, and terms mixing a third axis into the first two.
      const isExtraTerm =
        /^PV[12]_\d+$/.test(key) ||
        /^(CD|PC)([12]_[3-9]|[3-9]_[12])$/.test(key) ||
        /^PC00([12]00[3-9]|[3-9]00[12])$/.test(key)
      if (isExtraTerm && num(key) !== 0) return null
    }
    const dec0 = num('CRVAL2') * DEGREE
    // The default pole is 180, but 0 for an image centred on the pole itself.
    if (num('LONPOLE', num('CRVAL2') >= 90 ? 0 : 180) !== 180) return null

    const matrix = linearTerms(cards, num)
    const [a, b, c, d] = matrix
    if (!(Math.abs(a * d - b * c) > 0)) return null
    const [ra0, px, py] = [num('CRVAL1') * DEGREE, num('CRPIX1'), num('CRPIX2')]
    const [sin0, cos0] = [Math.sin(dec0), Math.cos(dec0)]
    return (x, y) => {
      const [u, v] = [x - px, y - py]
      const east = (a * u + b * v) * DEGREE
      const north = (c * u + d * v) * DEGREE
      const z =
        projection === 'TAN' ? 1 : Math.sqrt(1 - east * east - north * north)
      if (Number.isNaN(z)) return null
      const up = z * sin0 + north * cos0
      const out = z * cos0 - north * sin0
      const ra = (ra0 + Math.atan2(east, out)) / DEGREE
      return [
        ((ra % 360) + 360) % 360,
        Math.atan2(up, Math.hypot(east, out)) / DEGREE,
      ]
    }
  } catch {
    return null // a malformed keyword: the image still opens
  }
}

/** Degrees per pixel: CD, else CDELT with PC, else CDELT with CROTA2. */
function linearTerms(
  cards: FitsCards,
  num: (key: string, fallback?: number) => number,
): [number, number, number, number] {
  const keys = ['1_1', '1_2', '2_1', '2_2']
  if (keys.some((k) => cards.has(`CD${k}`)))
    return keys.map((k) => num(`CD${k}`)) as [number, number, number, number]
  const [sx, sy] = [num('CDELT1', 1), num('CDELT2', 1)]
  // PC001002 is the older spelling of PC1_2.
  const older = (k: string) => `00${k.replace('_', '00')}`
  if (keys.some((k) => cards.has(`PC${k}`) || cards.has(`PC${older(k)}`))) {
    const [a, b, c, d] = keys.map((k, i) =>
      num(`PC${k}`, num(`PC${older(k)}`, i === 0 || i === 3 ? 1 : 0)),
    )
    return [sx * a, sx * b, sy * c, sy * d]
  }
  const turn = num('CROTA2') * DEGREE
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
  return [sx * cos, -sy * sin, sx * sin, sy * cos]
}
