/**
 * Write a 2D image (JPEG, PNG, TIFF...) as an unsharded Neuroglancer
 * Precomputed pyramid: uint8, 3 channels, one slice deep, JPEG chunks. Each
 * scale halves x and y until the image fits one chunk.
 *
 *   bun scripts/to-precomputed.ts <image> [out] [--replace] [--chunk=512] [--quality=90] [--nm=1000]
 *
 * `out` defaults to fixtures/precomputed/<image name>, which the server
 * serves at /precomputed/<image name>. libvips (through sharp) writes a Deep
 * Zoom pyramid in one streaming pass, so a gigapixel image never sits in
 * memory whole; its tiles are then hardlinked into the Precomputed layout.
 * The Deep Zoom copy stays as <out>.dzi + <out>_files, for NVSlide.
 * An existing output is replaced only with --replace.
 */
import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import sharp from 'sharp'

const args = process.argv.slice(2)
const flag = (name: string, fallback: number): number => {
  const hit = args.find((a) => a.startsWith(`--${name}=`))
  return hit ? Number(hit.split('=')[1]) : fallback
}
const [image, outArg] = args.filter((a) => !a.startsWith('--'))
if (!image) {
  console.error(
    'usage: bun scripts/to-precomputed.ts <image> [out] [--replace] [--chunk=512] [--quality=90] [--nm=1000]',
  )
  process.exit(1)
}
const chunk = flag('chunk', 512)
const quality = flag('quality', 90)
const nm = flag('nm', 1000)
const fixtures = path.resolve(
  path.dirname(url.fileURLToPath(import.meta.url)),
  '..',
  'fixtures',
  'precomputed',
)
const out = path.resolve(outArg ?? path.join(fixtures, path.parse(image).name))
// Removing anything that exists needs --replace: a guess at which files an
// earlier run wrote can delete the user's.
const outputs = (root: string) => [root, `${root}.dzi`, `${root}_files`]
const inTheWay = outputs(out).find((p) => fs.existsSync(p))
if (inTheWay && !args.includes('--replace')) {
  console.error(`${inTheWay} exists; pass --replace to overwrite it`)
  process.exit(1)
}
// Real paths, so a symlinked input or output cannot hide the overlap.
const source = fs.realpathSync(image)
const holdsSource = outputs(out).find(
  (p) =>
    fs.existsSync(p) &&
    !path.relative(fs.realpathSync(p), source).startsWith('..'),
)
if (holdsSource) {
  console.error(`${holdsSource} holds the input image; pick another [out]`)
  process.exit(1)
}
fs.mkdirSync(path.dirname(out), { recursive: true })
// Build in a fresh directory beside the earlier output and swap at the end,
// so a failed run keeps it.
const work = fs.mkdtempSync(`${out}.partial-`)
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }))
const build = path.join(work, path.basename(out))
const dziFiles = `${build}_files`
const started = performance.now()
const { width, height } = await sharp(image, {
  limitInputPixels: false,
}).metadata()
await sharp(image, { limitInputPixels: false })
  .flatten({ background: '#000' })
  .toColourspace('srgb')
  .jpeg({ quality })
  // Full depth (down to 1x1): DZI readers number levels from maxLevel, and
  // 'onetile' renumbers them from 0.
  .tile({ size: chunk, overlap: 0, layout: 'dz' })
  .toFile(`${build}.dz`)

// Deep Zoom numbers levels coarse to fine (the finest is the highest) and
// names tiles <col>_<row>; each level is the next finer one halved, rounded up.
const deepZoomLevels = fs
  .readdirSync(dziFiles)
  .filter((name) => /^\d+$/.test(name)) // skip vips-properties.xml
  .map(Number)
  .sort((a, b) => b - a)
  // Precomputed stops at the first level that fits one chunk.
  .filter((_, k) => k === 0 || Math.max(width, height) / 2 ** (k - 1) > chunk)
const scales = deepZoomLevels.map((level, k) => {
  const f = 2 ** k
  const size = [Math.ceil(width / f), Math.ceil(height / f)]
  const key = `${f}_${f}_1`
  fs.mkdirSync(path.join(build, key), { recursive: true })
  let tiles = 0
  for (const name of fs.readdirSync(path.join(dziFiles, String(level)))) {
    const [col, row] = path.parse(name).name.split('_').map(Number)
    const x0 = col * chunk
    const y0 = row * chunk
    const x1 = Math.min(x0 + chunk, size[0])
    const y1 = Math.min(y0 + chunk, size[1])
    fs.linkSync(
      path.join(dziFiles, String(level), name),
      path.join(build, key, `${x0}-${x1}_${y0}-${y1}_0-1`),
    )
    tiles++
  }
  console.log(`${key}: ${size[0]} x ${size[1]}, ${tiles} chunks`)
  return {
    key,
    size: [size[0], size[1], 1],
    resolution: [nm * f, nm * f, nm],
    voxel_offset: [0, 0, 0],
    chunk_sizes: [[chunk, chunk, 1]],
    encoding: 'jpeg',
  }
})
fs.writeFileSync(
  path.join(build, 'info'),
  JSON.stringify({
    '@type': 'neuroglancer_multiscale_volume',
    type: 'image',
    data_type: 'uint8',
    num_channels: 3,
    scales,
  }),
)
// Move the earlier output aside before placing the new one; on any failure,
// remove what was placed and put the earlier output back.
const movedAside: [string, string][] = []
const placed: string[] = []
try {
  outputs(out).forEach((p, i) => {
    if (!fs.existsSync(p)) return
    const aside = path.join(work, `earlier-${i}`)
    fs.renameSync(p, aside)
    movedAside.push([aside, p])
  })
  outputs(build).forEach((p, i) => {
    fs.renameSync(p, outputs(out)[i])
    placed.push(outputs(out)[i])
  })
} catch (e) {
  for (const p of placed) fs.rmSync(p, { recursive: true, force: true })
  for (const [aside, p] of movedAside) fs.renameSync(aside, p)
  throw e
}
console.log(`${out} in ${((performance.now() - started) / 1000).toFixed(0)} s`)
