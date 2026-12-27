import type { SignalSidecar } from '@/NVTypes'
import { splitUrlSuffix } from '@/volume/pairedImage'

/**
 * Derive the sibling `.json` sidecar path for a signal data file by stripping
 * the data extension and appending `.json`. Handles the double extensions
 * (`.tsv.gz`, `.nii.gz`) that NiiVue signals use.
 */
export function siblingJsonUrl(dataPath: string): string {
  const lower = dataPath.toLowerCase()
  for (const suffix of ['.tsv.gz', '.tsv', '.nii.gz', '.nii']) {
    if (lower.endsWith(suffix)) {
      return `${dataPath.slice(0, dataPath.length - suffix.length)}.json`
    }
  }
  const dot = dataPath.lastIndexOf('.')
  // A dot before the last slash is in a folder or host name.
  return dot > dataPath.lastIndexOf('/')
    ? `${dataPath.slice(0, dot)}.json`
    : `${dataPath}.json`
}

function firstNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return v
  if (Array.isArray(v) && typeof v[0] === 'number') return v[0]
  return undefined
}

function firstString(v: unknown): string | undefined {
  if (typeof v === 'string') return v
  if (Array.isArray(v) && typeof v[0] === 'string') return v[0]
  return undefined
}

/**
 * Normalize a parsed BIDS JSON object into a {@link SignalSidecar}.
 *
 * Note: `SpectrometerFrequency` is the authoritative MRS field and the only one
 * used for spectroscopy detection. `ImagingFrequency` is present in essentially
 * every MR sidecar (including plain fMRI), so it is deliberately NOT treated as
 * an MRS marker here; a ppm fallback to it can be added once a file is already
 * known to be spectroscopy.
 */
export function parseSidecar(json: unknown): SignalSidecar {
  const out: SignalSidecar = {}
  if (!json || typeof json !== 'object') return out
  const j = json as Record<string, unknown>
  // physio
  if (Array.isArray(j.Columns)) {
    out.columns = j.Columns.filter((c): c is string => typeof c === 'string')
  }
  const fs = firstNumber(j.SamplingFrequency)
  if (fs !== undefined) out.samplingFrequency = fs
  const st = firstNumber(j.StartTime)
  if (st !== undefined) out.startTime = st
  // spectroscopy (MRS)
  const sf = firstNumber(j.SpectrometerFrequency)
  if (sf !== undefined) out.spectrometerFrequency = sf
  // ppm fallback only (not an MRS marker — see SignalSidecar.imagingFrequency).
  const imf = firstNumber(j.ImagingFrequency)
  if (imf !== undefined) out.imagingFrequency = imf
  const nuc = firstString(j.ResonantNucleus)
  if (nuc !== undefined) out.resonantNucleus = nuc
  const dwell = firstNumber(j.DwellTime)
  if (dwell !== undefined) out.dwellTime = dwell
  return out
}

/**
 * Parse MRS metadata from a NIfTI header-extension payload (NIfTI-MRS / BEP005,
 * ecode 44). Extension payloads are NUL-padded to a 16-byte multiple, so the
 * trailing NULs/whitespace are trimmed before `JSON.parse`. Returns an empty
 * sidecar when the bytes are not parseable JSON.
 */
export function parseMrsExtension(edata: ArrayBuffer): SignalSidecar {
  try {
    const text = new TextDecoder()
      .decode(new Uint8Array(edata))
      .replace(/\0+$/, '')
      .trim()
    return parseSidecar(JSON.parse(text))
  } catch {
    return {}
  }
}

/** True when the sidecar carries MRS-defining fields (used for NIfTI routing). */
export function hasMrsFields(s: SignalSidecar): boolean {
  return (
    s.spectrometerFrequency !== undefined || s.resonantNucleus !== undefined
  )
}

/**
 * Fetch and parse the sibling `.json` sidecar for a URL-loaded signal. Returns
 * an empty sidecar when none is present or it cannot be read (404 / sandbox
 * tolerant).
 */
export async function fetchSidecar(dataUrl: string): Promise<SignalSidecar> {
  try {
    const { path, suffix } = splitUrlSuffix(dataUrl)
    const resp = await fetch(siblingJsonUrl(path) + suffix)
    if (!resp.ok) return {}
    return parseSidecar(await resp.json())
  } catch {
    return {}
  }
}
