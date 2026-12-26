import type { NVSlideAttribution } from '@niivue/niivue'

const BASE =
  import.meta.env.VITE_MICROSCOPY_ASSET_BASE ??
  'https://data.niivue.com/microscopy/'

export interface Dataset {
  id: string
  label: string
  url: string
  /** One plane, so also on slide2D.html. */
  is2D?: true
  /** Channels to start hidden: transmitted light, a blank image, or mostly noise. */
  hidden?: number[]
  credit: NVSlideAttribution
}

const DELAWARE = {
  license: 'https://creativecommons.org/licenses/by/4.0/',
  credit: 'Ivan Radin, Kirk Czymmek',
  url: 'https://doi.org/10.5281/zenodo.16966021',
}
const RHODE = {
  license: 'MIT',
  credit: 'Sebastian Rhode',
  url: 'https://github.com/sebi06/napari-czitools',
}

export const DATASETS: Dataset[] = [
  {
    id: 'dividing-cells',
    label: 'CZI: dividing cells, 3 channels (30 MB)',
    url: `${BASE}dividing-cells-airyscan.czi`,
    credit: { title: 'Dividing cells, Airyscan', ...RHODE },
  },
  {
    id: 'rat-brain',
    label: 'CZI: rat brain, Zstandard (11 MB)',
    url: `${BASE}rat-brain.czi`,
    credit: { title: 'Rat brain', ...RHODE },
  },
  {
    id: 'er-timelapse',
    is2D: true,
    label: 'CZI: GFP-labeled ER, 500 frames (67 MB)',
    url: `${BASE}er-timelapse.czi`,
    credit: { title: 'GFP-ER, HILO SIM time series', ...DELAWARE },
  },
  {
    id: 'pollen',
    label: 'LIF: pollen, 87 slices (46 MB)',
    url: `${BASE}pollen-3d.lif`,
    credit: { title: 'Pollen', ...DELAWARE },
  },
  {
    id: 'chloroplasts',
    label: 'OIR: chloroplasts, 4 channels (93 MB)',
    url: `${BASE}chloroplasts-3d.oir`,
    hidden: [3],
    credit: { title: 'Chloroplasts', ...DELAWARE },
  },
  {
    id: 'lambda',
    label: 'OIR: lambda scan, 5 wavelengths, 3 time points (36 MB)',
    url: `${BASE}cells-lambda.oir`,
    hidden: [3, 4],
    credit: {
      title: 'DAPI and mCherry, lambda scan',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      credit: 'Nicolas Chiaruttini',
      url: 'https://doi.org/10.5281/zenodo.12773657',
    },
  },
  {
    id: 'fluocells',
    is2D: true,
    label: 'ND2: DNA, actin and microtubules (12 MB)',
    url: `${BASE}fluocells.nd2`,
    hidden: [3],
    credit: {
      title: 'FluoCells slide 2, VT-iSIM',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      credit: 'Lennart Hilbert',
      url: 'https://doi.org/10.5281/zenodo.6498340',
    },
  },
  {
    id: 'he-stain',
    is2D: true,
    label: 'ND2: stained tissue, color camera (18 MB)',
    url: `${BASE}he-stain.nd2`,
    credit: {
      title: 'H&E section',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      credit: 'George Campbell',
      url: 'https://doi.org/10.5281/zenodo.12734440',
    },
  },
]
