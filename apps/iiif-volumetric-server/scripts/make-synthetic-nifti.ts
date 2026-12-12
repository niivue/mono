// Generate a small synthetic NIfTI volume for end-to-end testing.
// Writes fixtures/synthetic.nii.gz containing a 64^3 Float32 volume
// shaped like a Gaussian blob plus a sinusoidal grid, so all three
// orthogonal slices look distinct.

import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'
import { gzipSync } from 'node:zlib'
import { encodeNiftiRaw } from '../src/util/niftiEncoder.ts'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '..', 'fixtures', 'synthetic.nii.gz')

const SX = 64
const SY = 64
const SZ = 64
const SPACING = 2.0

// Voxel-center coordinates that map to world (0,0,0). For a volume of length
// N along an axis, the geometric center sits at (N-1)/2, so the Gaussian blob
// and the sform offset use the same value and the volume renders centered on
// the world origin instead of in the +X/+Y/+Z octant.
const CX = (SX - 1) / 2
const CY = (SY - 1) / 2
const CZ = (SZ - 1) / 2

function makeData(): Float32Array {
  const data = new Float32Array(SX * SY * SZ)
  for (let z = 0; z < SZ; z++) {
    for (let y = 0; y < SY; y++) {
      for (let x = 0; x < SX; x++) {
        const dx = x - CX
        const dy = y - CY
        const dz = z - CZ
        const r2 = dx * dx + dy * dy + dz * dz
        const blob = Math.exp(-r2 / (2 * 14 * 14))
        const grid =
          0.15 * (Math.sin(x / 3) + Math.sin(y / 3) + Math.sin(z / 3))
        data[x + y * SX + z * SX * SY] = blob + grid
      }
    }
  }
  return data
}

async function main(): Promise<void> {
  await fs.mkdir(path.dirname(OUT), { recursive: true })
  // sform = identity scale x SPACING with translation so that the geometric
  // center voxel (CX, CY, CZ) maps to world (0, 0, 0), like the MNI-convention
  // T1w fixtures beside it.
  const out = encodeNiftiRaw({
    data: makeData(),
    shape: [SX, SY, SZ],
    spacing: [SPACING, SPACING, SPACING],
    dtype: 'float32',
    affine: [
      [SPACING, 0, 0, -SPACING * CX],
      [0, SPACING, 0, -SPACING * CY],
      [0, 0, SPACING, -SPACING * CZ],
      [0, 0, 0, 1],
    ],
  })
  const gz = gzipSync(out)
  await fs.writeFile(OUT, gz)
  console.log(`Wrote ${OUT} (${gz.length} bytes, ${SX}x${SY}x${SZ} float32)`)
}

main().catch((err: unknown) => {
  console.error(err)
  process.exit(1)
})
