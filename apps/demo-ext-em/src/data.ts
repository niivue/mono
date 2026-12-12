export interface Credit {
  title: string
  url: string
  /** Who made it, under which licence, and what was changed. */
  text: string
}

export type Dataset = { id: string; label: string; credit: Credit } & (
  | { kind: 'file'; url: string; level?: number }
  | { kind: 'slices'; urls: string[]; spacingUm: [number, number, number] }
  | { kind: 'zarr'; url: string }
)

const emdb = (
  id: number,
  label: string,
  level: number,
  title: string,
  citation: string,
): Dataset => ({
  id: `emd-${id}`,
  label,
  kind: 'file',
  // wwPDB's copy of the archive: EBI's server drops about one request in ten.
  url: `https://files.wwpdb.org/pub/emdb/structures/EMD-${id}/map/emd_${id}.map.gz`,
  level,
  credit: {
    title: `EMD-${id}: ${title}`,
    url: `https://www.ebi.ac.uk/emdb/EMD-${id}`,
    text: `${citation} EMDB, free of copyright restrictions.`,
  },
})

const HELA = 'Hennies et al., Sci Rep 2020. EMPIAR-10311, CC0.'
const HELA_SLICES =
  'https://ftp.ebi.ac.uk/empiar/world_availability/10311/data/20140801_hela-wt_xy5z8nm_as/amst_aligned/'

const helaSlices = (count: number, size: string): Dataset => ({
  id: `hela-${count}`,
  label: `HeLa cell, ${count} slices (TIFF, ${size})`,
  kind: 'slices',
  urls: Array.from(
    { length: count },
    (_, i) => `${HELA_SLICES}slice_${String(i).padStart(4, '0')}.tif`,
  ),
  spacingUm: [0.005, 0.005, 0.008],
  credit: {
    title: 'FIB-SEM of a HeLa cell',
    url: 'https://www.ebi.ac.uk/empiar/EMPIAR-10311/',
    text: HELA,
  },
})

/** Contour levels are the depositors' own, from each EMDB entry. */
export const DATASETS: Dataset[] = [
  emdb(
    2225,
    'Arp8 on a nucleosome (MRC, 0.6 MB)',
    0.0005,
    'two Arp8 molecules bound to a mono-nucleosome',
    'Saravanan et al., PNAS 2012.',
  ),
  emdb(
    3061,
    'Gamma-secretase, 3.4 Å (MRC, 22 MB)',
    0.08,
    'human gamma-secretase complex',
    'Bai et al., Nature 2015.',
  ),
  emdb(
    11638,
    'Apoferritin, 1.22 Å (MRC, 62 MB)',
    0.116,
    'mouse heavy-chain apoferritin',
    'Nakane et al., Nature 2020.',
  ),
  {
    id: 'sbem',
    label: 'Block-face tissue (Gatan DM4, 9 MB)',
    kind: 'file',
    url: `${import.meta.env.VITE_EM_ASSET_BASE ?? 'https://data.niivue.com/em/'}3view-crop.dm4`,
    credit: {
      title: 'Serial block-face SEM slice',
      url: 'https://forum.image.sc/t/problem-reading-some-dm4-files-in-bioformats-6-4-0/36590',
      text: 'Chris Wood, CC BY 4.0. Cropped to 2048 x 2048 pixels.',
    },
  },
  helaSlices(4, '75 MB'),
  helaSlices(16, '300 MB'),
  {
    id: 'hela',
    label: 'HeLa cell, whole (OME-Zarr, streamed)',
    kind: 'zarr',
    url: 'https://bioimaging-01-pub.livingobjects.ebi.ac.uk/phase1test/EMPIAR-10311-IM1.zarr',
    credit: {
      title: 'FIB-SEM of a HeLa cell',
      url: 'https://www.ebi.ac.uk/empiar/EMPIAR-10311/',
      text: `${HELA} Converted to OME-Zarr by the BioImage Archive.`,
    },
  },
]
