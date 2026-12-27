// The slide menu: each listed source with its credit, keyed by menu value.
import { Pool } from '@niivue/geotiff-rs'
import type { NVSlideAttribution } from '@niivue/niivue'
import { registerDcm2niixDecoders } from '@niivue/nv-ext-tile/dicom'
import { type OpenSlideOptions, openSlide } from '@niivue/nv-ext-tile/open'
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
// Credits for the listed slides but the 2D OME-Zarr stores, keyed by menu value; shown like a
// Zarr store's `attribution`. OpenSlide licences and credits are from
// openslide-testdata/index.json (CC0-1.0 unless noted).
export const credits = new Map<string, NVSlideAttribution>()
const BRAIN_ATLAS =
  'https://iiif.wellcomecollection.org/presentation/v3/b33546368'
const CODEX_FORSTER =
  'https://iiif.vam.ac.uk/collections/MSL:1876:Forster:141:III/manifest.json'
/** The page a listed book opens on, when not its cover: one with a drawing. */
export const startPages = new Map([
  [BRAIN_ATLAS, 241],
  [CODEX_FORSTER, 122],
])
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
  'Olympus/OS-1.zip': { license: FREE },
  'Mirax/Mirax2-Fluorescence-1.zip': { credit: 'Yves Sucaet', license: FREE },
  'Leica/Leica-1.scn': { credit: 'Yves Sucaet', license: FREE },
  'Leica/Leica-Fluorescence-1.scn': { credit: 'Yves Sucaet', license: FREE },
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
const DICOM = 'https://data.niivue.com/streaming/dicom-wsi/'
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
const IDR = 'https://livingobjects.ebi.ac.uk/idr/zarr/'
// Its store states 1 um pixels, a 14 cm organoid: it opens uncalibrated too.
const ORGANOID = `${IDR}v0.5/idr0083/9822152.zarr`
const JWST = 'https://stpubdata.s3.amazonaws.com/jwst/public/'
const jwstCredit = (title: string, program: string): NVSlideAttribution => ({
  title: `${title}, JWST program ${program}`,
  url: 'https://archive.stsci.edu/publishing/data-use',
  credit: 'NASA, ESA, CSA, STScI; MAST archive',
})
// Slides kept as a file and a folder: the files of each that the reader needs. It
// finds them by name, so the original names are kept.
const STREAMING = 'https://data.niivue.com/streaming/'
const ets = (stack: number) => `stack${stack}/frame_t.ets`
const dat = (n: number) => `Data${String(n).padStart(4, '0')}.dat`
const mrxs = (
  folder: string,
  data: number[],
  windows?: [number, number][],
) => ({
  folder,
  files: ['Slidedat.ini', 'Index.dat', ...data.map(dat)],
  windows,
})
const FLUORESCENCE = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
// The placenta scans use the lowest fifth of the 8 bits: at full range they look black.
const placenta = (folder: string) =>
  mrxs(
    folder,
    [...FLUORESCENCE, 19],
    [
      [0, 30],
      [4, 45],
      [0, 35],
    ],
  )
// Zeiss CZI: one file, but not opened by URL either.
const MICROSCOPY = 'https://data.niivue.com/microscopy/'
const KIDNEY = `${MICROSCOPY}mouse-kidney`
const ONE_FILE = { folder: '', files: [] }
const kidneyOption = (path: string, original: string, note: string) =>
  credited(
    new Option(`Mouse kidney, ${note}`, KIDNEY + path),
    openslideCredit(`Zeiss/${original}`),
  )
const zeissOption = (name: string, title: string, size: string) =>
  credited(new Option(`${title} (${size})`, `${MICROSCOPY}${name}.czi`), {
    title,
    credit: 'ZEISS, Sebastian Rhode',
    license: 'GPL-3.0',
    url: 'https://github.com/zeissmicroscopy/ZEN_API_Python_CZI_workshop',
  })
const FOLDER_SLIDES: Record<
  string,
  {
    folder: string
    files: string[]
    /** Each channel's first window, for a slide too dim at its stored range. */
    windows?: [number, number][]
  }
> = {
  [`${STREAMING}vsi/Image_00.vsi`]: {
    folder: '_Image_00_',
    files: [1, 10000, 10002].map(ets),
  },
  [`${STREAMING}vsi/OS-1.vsi`]: {
    folder: '_OS-1_',
    files: [1, 10001].map(ets),
  },
  [`${STREAMING}mrxs/CMU-1.mrxs`]: mrxs(
    'CMU-1',
    [4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 19],
  ),
  [`${STREAMING}mrxs/3-channel_jpg80.mrxs`]: placenta('3-channel_jpg80'),
  [`${STREAMING}mrxs/3-channel_png.mrxs`]: placenta('3-channel_png'),
  [`${STREAMING}mrxs/3-channel_bmp.mrxs`]: placenta('3-channel_bmp'),
  [`${STREAMING}mrxs/3-channel_png_bayer.mrxs`]: placenta(
    '3-channel_png_bayer',
  ),
  [`${STREAMING}mrxs/Mirax2-Fluorescence-1.mrxs`]: mrxs(
    'Mirax2-Fluorescence-1',
    [...FLUORESCENCE, 20],
    [
      [5, 120],
      [64, 200],
      [11, 140],
    ],
  ),
  [`${KIDNEY}-jpegxr.czi`]: ONE_FILE,
  [`${KIDNEY}-20x-jpegxr.czi`]: ONE_FILE,
  [`${KIDNEY}-flat-jpegxr.czi`]: ONE_FILE,
  [`${MICROSCOPY}brain-sections-dapi.czi`]: ONE_FILE,
  [`${MICROSCOPY}cells-dapi-phase.czi`]: ONE_FILE,
}
const placentaOption = (name: string, format: string) =>
  credited(new Option(`Placenta, ${format}`, `${STREAMING}mrxs/${name}.mrxs`), {
    title: 'Mouse placenta, DAPI, FITC and TRITC',
    credit: "David Milstone, Brigham and Women's Hospital",
    license: 'CC BY 4.0',
    url: 'https://doi.org/10.5281/zenodo.10966338',
  })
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
    tiffOption('Philips-TIFF/Philips-2.tiff', '914 MB'),
    tiffOption('Philips-TIFF/Philips-4.tiff', '291 MB, sparse'),
    tiffOption('Leica/Leica-1.scn', '292 MB'),
    tiffOption('Leica/Leica-Fluorescence-1.scn', '22 MB, 3 channels'),
    tiffOption('Ventana/Ventana-1.bif', '227 MB, tile joints placed'),
    credited(
      new Option(
        'LuCa-7color_Scan1.qptiff (2 GB, 5 fluorescence channels)',
        'https://data.niivue.com/streaming/qptiff/LuCa-7color_Scan1.qptiff',
      ),
      {
        credit: 'PerkinElmer',
        license: 'CC-BY-4.0',
        url: 'https://zenodo.org/records/10629087',
      },
    ),
    // DANDI's own copy: sub-AD24/micr/sub-AD24_sample-S03_FLUO.tif.
    credited(
      new Option(
        'Brain sections (2.4 GB, 16-bit RGB in one strip, slow)',
        'https://dandiarchive.s3.amazonaws.com/blobs/e9c/5ce/e9c5ce38-f6ae-4caf-8a2f-6e6e4cb83d04',
      ),
      {
        title: 'DANDI 001514, sub-AD24 sample S03',
        citation:
          'Kim, Ian T; Huerta, Icnelia; Urena, Osmalyn; Yamamoto, Ryo; Paré, Denis (2025). Collateralization patterns of principal basolateral amygdala neurons delineate distinct output streams (Version 0.250712.1457). DANDI Archive. https://doi.org/10.48324/dandi.001514/0.250712.1457',
        license: 'CC BY 4.0',
        url: 'https://doi.org/10.48324/dandi.001514/0.250712.1457',
      },
    ),
  ]),
  group('Olympus VSI', [
    credited(
      new Option(
        'Mouse liver and intestine (204 MB)',
        `${STREAMING}vsi/Image_00.vsi`,
      ),
      {
        title: 'Mouse liver and small intestine, H&E',
        credit: 'Agnès Hautier et al., EPFL',
        license: 'CC BY 4.0',
        url: 'https://doi.org/10.5281/zenodo.12072433',
      },
    ),
    credited(
      new Option('OS-1.vsi (522 MB, JPEG 2000)', `${STREAMING}vsi/OS-1.vsi`),
      openslideCredit('Olympus/OS-1.zip'),
    ),
  ]),
  group('Zeiss CZI', [
    kidneyOption('-jpegxr.czi', 'Zeiss-5-JXR.czi', 'JPEG XR (69 MB)'),
    kidneyOption('-20x-jpegxr.czi', 'Zeiss-5-Cropped.czi', '20x (80 MB)'),
    kidneyOption('-flat-jpegxr.czi', 'Zeiss-5-Flat.czi', 'no pyramid (52 MB)'),
    zeissOption('brain-sections-dapi', 'Brain sections, DAPI', '82 MB'),
    zeissOption('cells-dapi-phase', 'Cells, DAPI and phase', '32 MB'),
  ]),
  group('3DHISTECH MIRAX', [
    credited(
      new Option('CMU-1.mrxs (565 MB)', `${STREAMING}mrxs/CMU-1.mrxs`),
      openslideCredit('Mirax/CMU-1.zip'),
    ),
    placentaOption('3-channel_jpg80', 'JPEG (24 MB)'),
    placentaOption('3-channel_png', 'PNG (142 MB)'),
    placentaOption('3-channel_png_bayer', 'Bayer PNG (215 MB)'),
    placentaOption('3-channel_bmp', 'BMP (1.1 GB)'),
    credited(
      new Option(
        'Epidermis, red filter first (65 MB)',
        `${STREAMING}mrxs/Mirax2-Fluorescence-1.mrxs`,
      ),
      openslideCredit('Mirax/Mirax2-Fluorescence-1.zip'),
    ),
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
  // Read by WADO-RS. OHIF's public demo server: the credit is TCIA's page for
  // the collection the slide's metadata names. IDC's proxy caps each visitor's
  // daily use, so it must never be the slide opened on load
  // (https://learn.canceridc.dev/portal/proxy-policy).
  group('DICOMweb', [
    credited(
      new Option(
        'TCGA-GBM, OHIF server (40001 x 31019)',
        'https://d14fa38qiwhyfd.cloudfront.net/dicomweb/studies/2.25.103659964951665749659160840573802789777/series/1.3.6.1.4.1.5962.99.1.1131469279.179373488.1637514041823.2.0',
      ),
      {
        title: 'TCGA-GBM, The Cancer Imaging Archive',
        url: 'https://www.cancerimagingarchive.net/collection/tcga-gbm/',
        citation:
          'Scarpace, L., et al. (2016). The Cancer Genome Atlas Glioblastoma Multiforme Collection (TCGA-GBM) (Version 5). The Cancer Imaging Archive. https://doi.org/10.7937/K9/TCIA.2016.RNYFUYE9',
        license: 'TCIA data usage policy',
      },
    ),
    credited(
      new Option(
        'GTEx cerebellum, Imaging Data Commons (77687 x 51045)',
        'https://proxy.imaging.datacommons.cancer.gov/current/viewer-only-no-downloads-see-tinyurl-dot-com-slash-3j3d9jyp/dicomWeb/studies/2.25.63032908563459345473612343729252133985/series/1.3.6.1.4.1.5962.99.1.2222271691.211065414.1720209222859.4.0',
      ),
      {
        title: 'GTEx, NCI Imaging Data Commons',
        url: 'https://doi.org/10.5281/zenodo.11099099',
        citation:
          'Clunie, D., GTEx Consortium, Clifford, W., Pot, D., Wagner, U., Kim, E., Sutton, G., & Fedorov, A. (2024). GTEx: DICOM converted whole slide hematoxylin and eosin stained images from the Genotype-Tissue Expression (GTEx) Project [Data set]. Zenodo. https://doi.org/10.5281/zenodo.11099099',
        license: 'CC BY 4.0',
      },
    ),
  ]),
  group('OME-Zarr', [
    // Read from the BioImage Archive itself. Its chunks are 96 planes deep, so
    // a plane's first view reads 8 MB.
    credited(
      new Option(
        'Kidney biopsy, BioImage Archive (457 planes, EM)',
        'https://livingobjects.ebi.ac.uk/bioimaging-integrator-data/S-BIAD2606/1d0f88b9-24fa-4339-884e-7117371c7696/2a29112e-1042-49d8-92aa-1fcc015d4a23.ome.zarr',
      ),
      {
        title: 'Human kidney biopsy, volume EM',
        url: 'https://www.ebi.ac.uk/biostudies/bioimages/studies/S-BIAD2606',
        citation:
          'Burrell, A., et al. (2026). A nanopathology pipeline for clinical research across scales using human tissue. BioImage Archive. https://doi.org/10.6019/S-BIAD2606',
        license: 'CC0',
      },
    ),
    // Read from the Image Data Resource itself (EBI).
    credited(
      new Option(
        'Multicolor mouse brain, IDR (19120 x 13350, 91 slices)',
        `${IDR}v0.4/idr0048A/9846152.zarr`,
      ),
      {
        title: 'Multicolor mouse brain, ChroMS microscopy, idr0048',
        citation:
          'Abdeladim, L., et al. (2019). Nature Communications. Image Data Resource. https://doi.org/10.17867/10000142',
        // As IDR's study page states; its DataCite record says CC BY.
        license: 'CC BY-NC 4.0',
        url: 'https://doi.org/10.1038/s41467-019-09552-9',
      },
    ),
    credited(
      new Option(
        'Intestinal organoid with SARS-CoV-2, IDR (144384 x 93184, EM)',
        ORGANOID,
      ),
      {
        title:
          'Human intestinal organoid infected with SARS-CoV-2, TEM, idr0083',
        citation:
          'Lamers, M. M., et al. (2020). Science. Image Data Resource. https://doi.org/10.17867/10000135',
        license: 'CC BY 4.0',
        url: 'https://doi.org/10.1126/science.abc1669',
      },
    ),
    credited(
      new Option(
        'Arabidopsis flower, IDR (light-sheet, 4 channels)',
        `${IDR}v0.3/9836842.zarr`,
      ),
      {
        title: 'Arabidopsis flower, light-sheet, idr0077',
        citation:
          'Valuchova, S., et al. (2020). eLife. Image Data Resource. https://doi.org/10.17867/10000144',
        license: 'CC BY 4.0',
        url: 'https://doi.org/10.7554/eLife.52546',
      },
    ),
    credited(
      new Option(
        'Actin and microtubules, IDR (3 channels, 12 slices)',
        `${IDR}v0.5/idr0050/4995115.zarr`,
      ),
      {
        title: 'Endothelial cells under cyclic strain, idr0050',
        citation:
          'Springer, R., et al. (2019). PLOS ONE. Image Data Resource. https://doi.org/10.17867/10000119',
        license: 'CC BY 4.0',
        url: 'https://doi.org/10.1371/journal.pone.0210570',
      },
    ),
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
  // Read from the institutions' own servers. Titles and licences are from
  // NGA's open data (github.com/NationalGalleryOfArt/opendata, `openaccess` 1),
  // Wellcome's catalogue and manifests, and the V&A's catalogue and website terms.
  group('IIIF', [
    credited(
      new Option(
        'NGA, The Feast of the Gods (26900 x 24642)',
        'https://api.nga.gov/iiif/3a640014-a2f0-4cd4-b440-979f62316da2/info.json',
      ),
      {
        title: 'Bellini and Titian, The Feast of the Gods',
        url: 'https://www.nga.gov/artworks/1138-feast-gods',
        license: 'NGA open access, no usage restrictions',
        credit: 'National Gallery of Art, Washington, Widener Collection',
      },
    ),
    credited(
      new Option(
        'Wellcome, anatomy engraving 1679 (7456 x 5628)',
        'https://iiif.wellcomecollection.org/image/b16478009_647800i.JP2/info.json',
      ),
      {
        title: 'Blanchin after Dumoulin, Anatomy of the human body (1679)',
        url: 'https://wellcomecollection.org/works/s5m9uefq',
        license: 'CC BY 4.0',
        credit: 'Wellcome Collection',
      },
    ),
    credited(
      new Option(
        'Wellcome, Vesalius brain plate (4314 x 6584)',
        'https://iiif.wellcomecollection.org/image/L0061046/info.json',
      ),
      {
        title: 'Vesalius, De humani corporis fabrica (1555), brain',
        url: 'https://wellcomecollection.org/works/mv74d54w',
        license: 'PDM 1.0',
        credit: 'Wellcome Collection',
      },
    ),
    credited(
      new Option(
        "Wellcome, Vicq d'Azyr brain atlas 1786 (2 volumes)",
        BRAIN_ATLAS,
      ),
      {
        title: "Vicq d'Azyr, Traité d'anatomie et de physiologie (1786)",
        url: 'https://wellcomecollection.org/works/hgetpjk5',
        license: 'PDM 1.0',
        credit: 'Wellcome Collection',
      },
    ),
    credited(new Option('V&A, Da Vinci notebook 1490-1493', CODEX_FORSTER), {
      title: 'Leonardo da Vinci, Codex Forster III',
      url: 'https://collections.vam.ac.uk/item/O1380777/',
      license: 'Non-commercial use only',
      credit: '© Victoria and Albert Museum, London',
    }),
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
  group('FITS (astronomy)', [
    credited(
      new Option(
        'Pillars of Creation, JWST NIRCam (7065 x 4178, fpack)',
        'https://data.niivue.com/fits/jwst-pillars-of-creation-f335m.fits.fz',
      ),
      {
        title: 'Pillars of Creation (M16), NIRCam F335M, JWST program 2739',
        url: 'https://science.nasa.gov/asset/webb/pillars-of-creation-nircam-image/',
        credit: 'NASA, ESA, CSA, STScI; MAST archive',
      },
    ),
    credited(
      new Option(
        'Cassiopeia A, Chandra X-ray (1024 x 1024)',
        'https://nasa-heasarc.s3.amazonaws.com/chandra/data/byobsid/4/114/primary/acisf00114N006_cntr_img2.fits.gz',
      ),
      {
        title: 'Cassiopeia A, Chandra ACIS, ObsID 114',
        url: 'https://cxc.harvard.edu/cda/acknowledgment.html',
        credit: 'NASA, CXC, SAO; served by HEASARC',
      },
    ),
    credited(
      new Option(
        'Carina Nebula, JWST NIRCam (14339 x 8582, 5.4 GB)',
        `${JWST}jw02731/L3/t/o001/jw02731-o001_t017_nircam_clear-f090w_i2d.fits`,
      ),
      jwstCredit('NGC 3324 in the Carina Nebula, NIRCam F090W', '2731'),
    ),
    credited(
      new Option(
        'Arp 220, JWST MIRI (7 images: data, error, weight)',
        `${JWST}jw02739/L3/t/o008/jw02739-o008_t005_miri_f770w_i2d.fits`,
      ),
      jwstCredit('IC 4553 (Arp 220), MIRI F770W', '2739'),
    ),
    credited(
      new Option(
        'NGC 7319, JWST MIRI spectrometer (542 wavelengths)',
        `${JWST}jw02732/L3/t/c1001/jw02732-c1001_t004_miri_ch4-short_s3d.fits`,
      ),
      jwstCredit('NGC 7319, MIRI MRS channel 4 short cube', '2732'),
    ),
    credited(
      new Option(
        'M51, Legacy Surveys cutout (g, r, z)',
        'https://www.legacysurvey.org/viewer/fits-cutout?ra=202.4696&dec=47.1952&layer=ls-dr9&pixscale=0.524&bands=grz&size=1024',
      ),
      {
        title: 'M51, DESI Legacy Imaging Surveys DR9',
        url: 'https://www.legacysurvey.org/acknowledgment/',
        credit: 'Legacy Surveys / D. Lang (Perimeter Institute)',
        license: 'CC BY 4.0',
      },
    ),
    credited(
      new Option(
        'M51, GALEX far UV, cut out on request (about 10 s)',
        'https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips=CDS%2FP%2FGALEXGR6%2FAIS%2FFUV&width=1000&height=1000&fov=0.5&projection=TAN&coordsys=icrs&ra=202.4696&dec=47.1952&format=fits',
      ),
      {
        title: 'M51, GALEX GR6 All-sky Imaging Survey, far UV',
        url: 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits',
        credit: 'NASA, GALEX, STScI; cut out by hips2fits, a service of CDS',
      },
    ),
  ]),
  // Generated into public/ by dev and build; each tile is one Range request.
  group('Synthetic', [
    new Option(
      'Synthetic pyramid',
      new URL(
        `${import.meta.env.BASE_URL}tile-range-poc/tiles.json`,
        location.href,
      ).href,
    ),
  ]),
]

/**
 * A hosted file standing in for one of a picked folder, each slice a Range
 * read: `openSlide` takes a .vsi, .mrxs or .czi as files, not by URL.
 */
async function hostedFile(
  root: string,
  path: string,
  signal?: AbortSignal,
): Promise<File> {
  const url = root + path
  const head = await fetch(url, { method: 'HEAD', signal })
  if (!head.ok) throw new Error(`${url}: HTTP ${head.status}`)
  const size = Number(head.headers.get('Content-Length'))
  const read = async (from = 0, to = size) => {
    const reply = await fetch(url, {
      headers: { Range: `bytes=${from}-${to - 1}` },
      signal,
      cache: 'no-store', // Chromium's cache can cut a Range reply short
    })
    if (reply.status === 206) return reply
    await reply.body?.cancel() // a 200 is the whole file
    throw new Error(`${url}: HTTP ${reply.status} to a Range read`)
  }
  return Object.defineProperties(new File([], path.split('/').pop() ?? path), {
    webkitRelativePath: { value: path },
    size: { value: size },
    text: { value: async () => (await read()).text() },
    slice: {
      value: (from?: number, to?: number) => ({
        arrayBuffer: async () => (await read(from, to)).arrayBuffer(),
      }),
    },
  })
}

/** The slides at a URL: one, but for a VSI, a DICOMweb series or a IIIF manifest or collection. */
export async function listUrl(url: string, options: OpenSlideOptions) {
  const hosted = FOLDER_SLIDES[url]
  const name = url.split('/').pop() ?? ''
  const input = hosted
    ? await Promise.all(
        [name, ...hosted.files.map((f) => `${hosted.folder}/${f}`)].map((p) =>
          hostedFile(url.slice(0, -name.length), p, options.signal),
        ),
      )
    : url
  const opened = await openSlide(input, options)
  // The first candidate opens by itself: never the label, when the scans failed.
  if (hosted && opened.candidates.every((c) => c.isLabel))
    throw new Error(opened.skipped?.[0]?.reason ?? `${url}: no scan`)
  const [first] = opened.candidates
  const windows = hosted?.windows
  if (first && windows) {
    const open = first.open
    first.open = async (signal) => {
      const source = await open(signal)
      source.manifest.channelInfo = source.manifest.channelInfo?.map(
        (info, i) => {
          const [calMin, calMax] = windows[i] ?? [0, 255]
          return { ...info, window: { calMin, calMax } }
        },
      )
      return source
    }
  }
  // The candidate reads `options` when it opens.
  if (first?.kind.endsWith('tiff')) options.pool = tiffPool()
  if (first && (url === CARINA || url === ORGANOID)) {
    const open = first.open
    first.open = async (signal) => {
      const source = await open(signal)
      delete source.manifest.pixelSpacingMM
      return source
    }
  }
  return opened
}
