// The slide menu shared by index.html and slides.html: each listed source
// with its credit, keyed by menu value.
import { Pool } from '@niivue/geotiff-rs'
import type { NVSlideAttribution } from '@niivue/niivue'
import { registerDcm2niixDecoders } from '@niivue/nv-ext-tile/dicom'
import {
  type OpenSlideOptions,
  openSlide,
  type SlideCandidate,
} from '@niivue/nv-ext-tile/open'
import { registerDcm2niixTiffDecoders } from '@niivue/nv-ext-tile/tiff'

// JPEG 2000 and JPEG-LS tiles (and ICC profiles) decode in dcm2niix's WASM
// workers, for DICOM-WSI and JPEG 2000 TIFF (Aperio 33003/33005) alike; other
// TIFF tiles in geotiff's.
registerDcm2niixDecoders()
registerDcm2niixTiffDecoders()
// A Pool starts its workers at once, so it is made on first use (a TIFF URL
// or dropped files).
let pool: Pool | undefined
export const tiffPool = () => (pool ??= new Pool())

// OpenSlide test slides mirrored on Hugging Face (pinned commit; Range + CORS
// after a redirect to its CDN). Only single-file TIFF-based formats stream;
// the JPEG 2000 SVS files (compression 33003/33005) decode through dcm2niix.
const HF =
  'https://huggingface.co/datasets/neurodeskorg/webapps/resolve/cfff0272e4e7cdbc324863f15f55edd8a848acfb/openslide/'
// Credits for the listed non-Zarr slides, keyed by menu value; shown like a
// Zarr store's `attribution`. OpenSlide licences and credits are from
// openslide-testdata/index.json (CC0-1.0 unless noted).
export const credits = new Map<string, NVSlideAttribution>()
const OPENSLIDE = 'https://openslide.cs.cmu.edu/download/openslide-testdata/'
const FREE = 'Free to use and distribute, with or without modification'
const RADBOUD = {
  credit: 'Computational Pathology Group, Radboud University Medical Center',
}
const HURON = { credit: 'Huron Digital Pathology' }
const OPENSLIDE_CREDITS: Record<string, NVSlideAttribution> = {
  'Aperio/JP2K-33003-1.svs': { license: FREE },
  'Aperio/JP2K-33003-2.svs': { license: FREE },
  'Huron/Huron-1.tif': HURON,
  'Huron/Huron-1-40x.tif': HURON,
  'Huron/Huron-1-Uncompressed.tif': HURON,
  'Philips-TIFF/Philips-1.tiff': RADBOUD,
  'Philips-TIFF/Philips-2.tiff': RADBOUD,
  'Philips-TIFF/Philips-4.tiff': RADBOUD,
  'Leica/Leica-1.scn': { credit: 'Yves Sucaet', license: FREE },
  'Ventana/Ventana-1.bif': { credit: 'PathAI' },
  'DICOM/3DHISTECH-1.zip': { credit: '3DHISTECH' },
  'DICOM/3DHISTECH-2.zip': { credit: 'Dr. Mario Kreutzfeldt' },
  'DICOM/Hamamatsu-2.zip': { credit: 'Hamamatsu' },
  'DICOM/Leica-4.zip': { credit: 'Leica' },
  'DICOM/JP2K-33003-1-v2.zip': { license: FREE },
}
const openslideCredit = (
  file: string,
  title = `OpenSlide test data ${file}`,
) => ({
  title,
  url: `${OPENSLIDE}${file.split('/')[0]}/`,
  license: 'CC0-1.0',
  ...OPENSLIDE_CREDITS[file],
})
const credited = (option: HTMLOptionElement, a: NVSlideAttribution) => {
  credits.set(option.value, a)
  return option
}
const tiffOption = (path: string, note: string) => {
  const name = path.split('/').pop()
  const remote = path.startsWith('https:') // the data.niivue.com copy of an Aperio slide
  return credited(
    new Option(`${name} (${note})`, remote ? path : HF + path),
    openslideCredit(remote ? `Aperio/${name}` : path),
  )
}
// Hosted DICOM-WSI manifests (dicom-wsi-range-v1), each naming its .dcm files.
export const DICOM = 'https://data.niivue.com/streaming/dicom-wsi/'
// Each hosted slide's source: an OpenSlide DICOM archive, or its own credit.
const LUMINANCE = openslideCredit(
  'DICOM/3DHISTECH-1.zip',
  'Luminance of OpenSlide test data DICOM/3DHISTECH-1.zip',
)
const DICOM_CREDITS: Record<string, NVSlideAttribution> = {
  '3dhistech-1': openslideCredit('DICOM/3DHISTECH-1.zip'),
  '3dhistech-2': openslideCredit('DICOM/3DHISTECH-2.zip'),
  // TCIA's collection page: CC BY 4.0, citation (with DOI) required.
  'cptac-brca': {
    title: 'CPTAC-BRCA, The Cancer Imaging Archive',
    url: 'https://www.cancerimagingarchive.net/collection/cptac-brca/',
    citation:
      'National Cancer Institute Clinical Proteomic Tumor Analysis Consortium (CPTAC) (2020). The Clinical Proteomic Tumor Analysis Consortium Breast Invasive Carcinoma Collection (CPTAC-BRCA) (Version 1). The Cancer Imaging Archive. https://doi.org/10.7937/TCIA.CAEM-YS80',
    license: 'CC BY 4.0',
  },
  'hamamatsu-2': openslideCredit('DICOM/Hamamatsu-2.zip'),
  'leica-4': openslideCredit('DICOM/Leica-4.zip'),
  'cmu-1-jp2k-rct': openslideCredit('DICOM/CMU-1-JP2K-RCT-v2.zip'),
  'jp2k-33003-1': openslideCredit('DICOM/JP2K-33003-1-v2.zip'),
  'mono12-jls': LUMINANCE,
  'mono8-jls-m1': LUMINANCE,
}
const dicomOption = (dir: string, label: string) =>
  credited(
    new Option(label, `${DICOM}${dir}/manifest.json`),
    DICOM_CREDITS[dir] ?? {},
  )
export const group = (label: string, options: HTMLOptionElement[]) => {
  const g = Object.assign(document.createElement('optgroup'), { label })
  g.append(...options)
  return g
}
// 2D OME-Zarr stores mirrored on Hugging Face (pinned commit); credits are
// read from each store's `attribution` attribute.
const ZARR =
  'https://huggingface.co/datasets/neurodeskorg/webapps/resolve/f7cb7ad92d8ceacb1f922ecb17b0a60fd9710c71/omezarr2d/'
const zarrOption = (name: string, note: string) =>
  new Option(`${name} (${note})`, `${ZARR}${name}.ome.zarr`)
// Precomputed states every resolution in nm, so this sky image claims 1 um
// pixels; it opens uncalibrated (no ruler, measurements in pixels).
const CARINA = 'precomputed://https://data.niivue.com/precomputed/carina'
export const sourceGroups = [
  group('TIFF / SVS', [
    tiffOption(
      'https://data.niivue.com/streaming/svs/CMU-1-Small-Region.svs',
      '2 MB',
    ),
    tiffOption('Aperio/CMU-1.svs', '178 MB, ICC'),
    tiffOption('Aperio/CMU-2.svs', '391 MB'),
    tiffOption('Aperio/CMU-3.svs', '254 MB'),
    tiffOption('Aperio/CMU-1-JP2K-33005.svs', '133 MB, JPEG 2000 RGB'),
    tiffOption('Aperio/JP2K-33003-1.svs', '64 MB, JPEG 2000 YCbCr'),
    tiffOption('Aperio/JP2K-33003-2.svs', '289 MB, JPEG 2000 YCbCr'),
    tiffOption('Generic-TIFF/CMU-1.tiff', '204 MB, 9 levels'),
    tiffOption('Huron/Huron-1.tif', '36 MB'),
    tiffOption('Huron/Huron-1-40x.tif', '116 MB'),
    tiffOption('Huron/Huron-1-Uncompressed.tif', '214 MB, uncompressed'),
    tiffOption('Argos/Argos-1.avs', '93 MB, very wide'),
    tiffOption('Philips-TIFF/Philips-1.tiff', '327 MB'),
    tiffOption('Philips-TIFF/Philips-2.tiff', '914 MB, largest'),
    tiffOption('Philips-TIFF/Philips-4.tiff', '291 MB, sparse'),
    tiffOption('Leica/Leica-1.scn', '292 MB'),
    tiffOption('Ventana/Ventana-1.bif', '227 MB, tile joints placed'),
  ]),
  group('DICOM-WSI', [
    dicomOption('3dhistech-1', '3DHISTECH-1'),
    dicomOption('3dhistech-2', '3DHISTECH-2 (sparse, split level 0)'),
    dicomOption('cptac-brca', 'CPTAC-BRCA (IDC)'),
    dicomOption('hamamatsu-2', 'Hamamatsu-2 (extended offset table)'),
    dicomOption('leica-4', 'Leica-4 (sparse)'),
    dicomOption('cmu-1-jp2k-rct', 'CMU-1 (JPEG 2000 reversible colour)'),
    dicomOption('jp2k-33003-1', 'JP2K-33003-1 (JPEG 2000)'),
    dicomOption('mono12-jls', 'Monochrome 12-bit (JPEG-LS)'),
    dicomOption(
      'mono8-jls-m1',
      'Monochrome 8-bit MONOCHROME1 (JPEG-LS near-lossless)',
    ),
  ]),
  group('OME-Zarr', [
    zarrOption('webb-cosmic-cliffs', '238 MB, RGB'),
    zarrOption('nasa-moon-lroc-color', '187 MB, RGB'),
    zarrOption('nasa-black-marble-europe', '161 MB, RGB'),
    zarrOption('idr0157-asterella-thallus', '174 MB, brightfield RGB'),
    zarrOption('idr0073-lung-tlo', '178 MB, IHC RGB'),
    zarrOption('sentinel2-richat-structure', '231 MB, uint16, 6 bands'),
    zarrOption('idr0033-cell-painting', '28 MB, uint16, 5 channels'),
    zarrOption('idr0158-lymphoma-mxif', '189 MB, 5 channels'),
    zarrOption('idr0054-tonsil-imc', '93 MB, 27 channels'),
    zarrOption('idr0066-chick-embryo-mip', '25 MB, light-sheet'),
    zarrOption('empiar10404-sars-cov-2-organoid', '186 MB, TEM'),
    zarrOption('empiar12850-mouse-brain-tem', '164 MB, TEM, 27000 px'),
  ]),
  // Deep Zoom: core reads DZI itself (DziSource), no extension needed.
  group('Deep Zoom (DZI)', [
    credited(
      new Option(
        'OpenSeadragon highsmith (web)',
        'https://openseadragon.github.io/example-images/highsmith/highsmith.dzi',
      ),
      // OpenSeadragon states no credit or licence for this image (owner, 2026-11-12).
      {
        title: "OpenSeadragon's home-page demo image",
        url: 'https://openseadragon.github.io/',
        license: 'No licence stated',
      },
    ),
  ]),
  // Neuroglancer Precomputed: each scale a level, each z slice a plane.
  group('Precomputed', [
    credited(
      new Option('Carina Nebula, Roman (45680 x 28406 RGB jpeg)', CARINA),
      {
        title: 'Carina Nebula complex',
        url: 'https://science.nasa.gov/asset/roman/carina-nebula-complex/',
        credit: 'NASA, STScI, Nancy Grace Roman Space Telescope',
      },
    ),
  ]),
]

/** The source of a slide URL (a URL is one slide). */
export async function openUrlSource(url: string, options: OpenSlideOptions) {
  const [candidate] = (await openSlide(url, options)).candidates
  // The candidate reads `options` when it opens.
  if (candidate.kind.endsWith('tiff')) options.pool = tiffPool()
  const source = await (candidate as SlideCandidate).open(options.signal)
  if (url === CARINA) delete source.manifest.pixelSpacingMM
  return source
}
