/**
 * Connected component labeling — pure computation.
 *
 * Port of https://github.com/rordenlab/niimath/blob/master/src/bwlabel.c
 */

import { toTypedView } from './typedView'

export interface ConnectedLabelInput {
  img: ArrayLike<number> | ArrayBuffer
  datatypeCode: number
  dims: number[]
  conn?: number
  binarize?: boolean
  onlyLargestClusterPerClass?: boolean
}

export interface ConnectedLabelOutput {
  img: ArrayBufferView
  datatypeCode: number
  bitsPerVoxel: number
  calMax: number
}

function fill_tratab(
  tt: Uint32Array,
  nabo: Uint32Array,
  nr_set: number,
  tn: Uint32Array,
): void {
  let ltn = 0xffffffff
  for (let i = 0; i < nr_set; i++) {
    let j = nabo[i]
    while (tt[j - 1] !== j) {
      j = tt[j - 1]
    }
    tn[i] = j
    if (j < ltn) ltn = j
  }
  for (let i = 0; i < nr_set; i++) {
    let j = nabo[i]
    while (tt[j - 1] !== ltn) {
      const next = tt[j - 1]
      tt[j - 1] = ltn
      if (next === j) break
      j = next
    }
    tt[tn[i] - 1] = ltn
  }
}

function do_initial_labelling(
  inImg: ArrayLike<number>,
  binarize: boolean,
  dx: number,
  dy: number,
  dz: number,
  conn: number,
): [number, Uint32Array, Uint32Array] {
  const dxy = dx * dy
  const nvox = dxy * dz
  let label = 1
  let ttn = 8192
  let tt = new Uint32Array(ttn)
  const il = new Uint32Array(nvox)
  const nabo = new Uint32Array(27)
  const tn = new Uint32Array(27)
  const rxMax = dx - 1
  const cyMax = dy - 1
  const c18 = conn >= 18
  const c26 = conn === 26

  for (let sl = 0; sl < dz; sl++) {
    const zOff = sl * dxy
    const hasPrevZ = sl > 0
    for (let c = 0; c < dy; c++) {
      const yOff = zOff + c * dx
      const hasPrevY = c > 0
      const hasNextY = c < cyMax
      for (let r = 0; r < dx; r++) {
        const flat = yOff + r
        const raw = inImg[flat] as number
        const val = binarize ? (raw !== 0 ? 1 : 0) : raw >>> 0
        if (val === 0) continue

        let nr_set = 0
        if (hasPrevZ) {
          const prevZ = flat - dxy
          const v0 = binarize
            ? inImg[prevZ] !== 0
              ? 1
              : 0
            : (inImg[prevZ] as number) >>> 0
          if (val === v0) nabo[nr_set++] = il[prevZ]
          if (c18) {
            if (r > 0) {
              const p = prevZ - 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (hasPrevY) {
              const p = prevZ - dx
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (r < rxMax) {
              const p = prevZ + 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (hasNextY) {
              const p = prevZ + dx
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
          }
          if (c26) {
            if (r > 0 && hasPrevY) {
              const p = prevZ - dx - 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (r < rxMax && hasPrevY) {
              const p = prevZ - dx + 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (r > 0 && hasNextY) {
              const p = prevZ + dx - 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
            if (r < rxMax && hasNextY) {
              const p = prevZ + dx + 1
              const vp = binarize
                ? inImg[p] !== 0
                  ? 1
                  : 0
                : (inImg[p] as number) >>> 0
              if (val === vp) nabo[nr_set++] = il[p]
            }
          }
        }

        if (r > 0) {
          const p = flat - 1
          const vp = binarize
            ? inImg[p] !== 0
              ? 1
              : 0
            : (inImg[p] as number) >>> 0
          if (val === vp) nabo[nr_set++] = il[p]
        }
        if (hasPrevY) {
          const p = flat - dx
          const vp = binarize
            ? inImg[p] !== 0
              ? 1
              : 0
            : (inImg[p] as number) >>> 0
          if (val === vp) nabo[nr_set++] = il[p]
          if (c18) {
            if (r > 0) {
              const q = p - 1
              const vq = binarize
                ? inImg[q] !== 0
                  ? 1
                  : 0
                : (inImg[q] as number) >>> 0
              if (val === vq) nabo[nr_set++] = il[q]
            }
            if (r < rxMax) {
              const q = p + 1
              const vq = binarize
                ? inImg[q] !== 0
                  ? 1
                  : 0
                : (inImg[q] as number) >>> 0
              if (val === vq) nabo[nr_set++] = il[q]
            }
          }
        }

        if (nr_set > 0) {
          il[flat] = nabo[0]
          if (nr_set > 1) fill_tratab(tt, nabo, nr_set, tn)
        } else {
          il[flat] = label
          if (label >= ttn) {
            ttn *= 2
            const ext = new Uint32Array(ttn)
            ext.set(tt)
            tt = ext
          }
          tt[label - 1] = label
          label++
        }
      }
    }
  }
  for (let i = 0; i < label - 1; i++) {
    let j = i
    while (tt[j] !== j + 1) j = tt[j] - 1
    tt[i] = j + 1
  }
  return [label - 1, tt, il]
}

function translate_labels_in_place(
  il: Uint32Array,
  tt: Uint32Array,
  ttn: number,
): number {
  const nvox = il.length
  let ml = 0
  for (let i = 0; i < ttn; i++) {
    if (tt[i] > ml) ml = tt[i]
  }
  const fl = new Uint32Array(ml)
  let cl = 0
  for (let i = 0; i < nvox; i++) {
    const v = il[i]
    if (v !== 0) {
      const root = tt[v - 1] - 1
      let mapped = fl[root]
      if (mapped === 0) {
        cl += 1
        mapped = cl
        fl[root] = mapped
      }
      il[i] = mapped
    }
  }
  return cl
}

function largest_original_cluster_labels_in_place(
  inImg: ArrayLike<number>,
  binarize: boolean,
  cl: number,
  ls: Uint32Array,
): number {
  const nvox = ls.length
  const ls2bw = new Uint32Array(cl + 1)
  const sumls = new Uint32Array(cl + 1)
  for (let i = 0; i < nvox; i++) {
    const lbl = ls[i]
    if (lbl === 0) continue
    const raw = inImg[i] as number
    ls2bw[lbl] = binarize ? (raw !== 0 ? 1 : 0) : raw >>> 0
    sumls[lbl]++
  }
  // One winner per original class: largest component, ties to the highest index.
  // Map keeps storage proportional to observed classes (values can reach 2^32-1).
  const winner = new Map<number, number>()
  for (let i = 1; i <= cl; i++) {
    const bwVal = ls2bw[i]
    const best = winner.get(bwVal)
    if (best === undefined || sumls[i] >= sumls[best]) winner.set(bwVal, i)
  }
  const keep = new Uint32Array(cl + 1)
  let mxbw = 0
  for (const [bwVal, i] of winner) {
    keep[i] = bwVal
    if (bwVal > mxbw) mxbw = bwVal
  }
  for (let i = 0; i < nvox; i++) {
    const lbl = ls[i]
    if (lbl !== 0) ls[i] = keep[lbl]
  }
  return mxbw
}

export function computeConnectedLabel(
  input: ConnectedLabelInput,
): ConnectedLabelOutput {
  const {
    datatypeCode,
    dims,
    conn = 26,
    binarize = false,
    onlyLargestClusterPerClass = false,
  } = input

  const inImg = toTypedView(input.img, datatypeCode)
  const dx = dims[1]
  const dy = dims[2]
  const dz = dims[3]
  const nvox = dx * dy * dz

  const [ttn, tt, il] = do_initial_labelling(inImg, binarize, dx, dy, dz, conn)
  const cl = translate_labels_in_place(il, tt, ttn)

  const maxLabel = onlyLargestClusterPerClass
    ? largest_original_cluster_labels_in_place(inImg, binarize, cl, il)
    : cl

  // Choose output type based on label count
  let outImg: ArrayBufferView
  let outDatatypeCode: number
  let bitsPerVoxel: number

  if (maxLabel > 65535) {
    const f32 = new Float32Array(nvox)
    for (let i = 0; i < nvox; i++) f32[i] = il[i]
    outImg = f32
    outDatatypeCode = 16 // DT_FLOAT32
    bitsPerVoxel = 32
  } else if (maxLabel > 255) {
    const u16 = new Uint16Array(nvox)
    for (let i = 0; i < nvox; i++) u16[i] = il[i]
    outImg = u16
    outDatatypeCode = 512 // DT_UINT16
    bitsPerVoxel = 16
  } else {
    const u8 = new Uint8Array(nvox)
    for (let i = 0; i < nvox; i++) u8[i] = il[i]
    outImg = u8
    outDatatypeCode = 2 // DT_UINT8
    bitsPerVoxel = 8
  }

  return {
    img: outImg,
    datatypeCode: outDatatypeCode,
    bitsPerVoxel,
    calMax: maxLabel,
  }
}
