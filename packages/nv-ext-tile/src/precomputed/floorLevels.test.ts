import { describe, expect, test } from 'bun:test'
import { downsampledShape, floorFactors } from './floorLevels'

describe('floorFactors', () => {
  test('pyramids that stop above the core floor caps', () => {
    // MICrONS minnie65 EM coarsest (2048 x 2048 x 1280 nm).
    expect(floorFactors([832, 704, 409])).toEqual([2, 4])
    expect(downsampledShape([832, 704, 409], 4)).toEqual([208, 176, 103])
    // FAFB v14 coarsest (1024 x 1024 x 1280 nm).
    expect(floorFactors([972, 524, 221])).toEqual([2])
    // BigBrain coarsest (1280 um) already fits.
    expect(floorFactors([103, 116, 90])).toEqual([])
  })
})
