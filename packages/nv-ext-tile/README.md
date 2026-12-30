# @niivue/nv-ext-tile

Tiled and chunked image formats for NiiVue (slides and streamed volumes), one subpath per format, so a page loads only the format it uses:
- `@niivue/nv-ext-tile/tiff`: tiled or stripped TIFF (below).
- `@niivue/nv-ext-tile/dicom`: DICOM-WSI folders, hosted manifests and DICOMweb ([Local DICOM-WSI folders](#local-dicom-wsi-folders), [DICOMweb](#dicomweb)). It is a whole-slide adapter, not a DICOM loader: convert other DICOM to NIfTI with `@niivue/dcm2niix`.
- `@niivue/nv-ext-tile/zarr`: OME-Zarr volumes, whole levels or streamed brick by brick, and 2D OME-Zarr slides streamed tile by tile into `NVSlide` ([OME-Zarr](#ome-zarr)).
- `@niivue/nv-ext-tile/url`: formats whose tiles are separate images, each at its own URL: Deep Zoom (`DziSource.fromUrl(url, id?, signal?, fetch?)`) and IIIF Image API 2 and 3 services (`IiifImageSource.fromUrl(infoJsonUrl, { fetch, signal, attribution })`, read as JPEG; one that declares no `tiles` gets 512 px ones at compliance level 1 or 2, else is refused).
- `@niivue/nv-ext-tile/open`: one opener for all of the above and FITS ([Opening any slide](#opening-any-slide), [FITS](#fits)); each format loads only when a slide of it opens.

Documentation: https://niivue.github.io/mono/docs/packages/nv-ext-tile/

Replaces `@niivue/nv-ext-wsi` and `@niivue/nv-ext-tiff`, and core's OME-Zarr and Deep Zoom exports; the import paths differ, and the migration notes below list the API changes.

## Installation

```bash
bun add @niivue/nv-ext-tile
```

Requires `@niivue/niivue` as a peer dependency, at least the core version current when this package was published (`workspace:^`, which `bun publish` writes as `^<that version>`).

## Opening any slide

```ts
import { NVSlide } from '@niivue/niivue'
import { openSlide } from '@niivue/nv-ext-tile/open'

// A URL (TIFF, OME-Zarr, DZI, IIIF, FITS, DICOMweb series, hosted manifest), or local TIFFs, FITS, VSI, MRXS, CZI and DICOM-WSI files.
const { candidates, index } = await openSlide(input, { fetch, signal, pool })
// Every slide found is listed; none is chosen for you. A label photo can name the patient.
const first = candidates.find((c) => !c.isLabel)
const slide = first ? NVSlide.fromSource(await first.open()) : null
```

- `sniffSlide(input, { fetch, signal })` names the kind: a `precomputed://<url>` URL is Neuroglancer Precomputed (read through `precomputedStore`), another URL by its path (`/studies/{uid}/series/{uid}` is a DICOMweb series, then `.zarr`, `.ozx`, `.zip` or a trailing `/`, `.dzi`, TIFF and FITS suffixes), a `fits-cutout` path segment or `format=fits` query as FITS, else by a `bytes=0-131` Range probe through `fetch` (TIFF, VSI, CZI, FITS or DICM magic, then JSON or XML by Content-Type or first byte). JSON, and any `.json`, is read whole (up to 64 MiB) and named by its content: a IIIF image, a IIIF manifest or collection, or a hosted manifest (`openSlide` does not read it again); other JSON is an error. A file is named by its magic bytes (a gzipped FITS file or a `.mrxs` by its name, a ZIP archive as Zarr when it holds a store or is named `.ozx`); several files are a DICOM folder (`openSlide` still lists the TIFFs, FITS images, VSI, MRXS and CZI slides and zipped Zarr stores among them). A TIFF with `DICM` at byte 128 is indexed as DICOM and listed as a TIFF too.
- `openSlide` returns `{ kind, candidates, index?, skipped? }`. Each local TIFF is a candidate; a DICOM folder gives one per optical path and focal plane (`candidate.slide` is its indexed slide); its label, overview and thumbnail images and skipped files stay in `index`, never in `candidates`. `candidate.open(signal)` makes the source; the slide that adopts it owns it (`NVSlide.dispose` disposes it).
- A IIIF Presentation 2 or 3 manifest lists its canvases, each a candidate that reads its own `info.json` when opened; canvases with no image service, one that needs a login, a choice of images, or images that fill only part of it, are in `skipped`, with the reason. A collection lists its members: such a candidate has `list(signal)`, which resolves to what the member holds, in place of `open` (which rejects); nesting stops at 8, and a collection never lists one it is inside. What a listed member skips is not reported, but canvases keep their numbers. A canvas takes its manifest's title, licence and credit, as plain text. The caller's `fetch` reads only the origin of the document that named a URL, also when a saved document reopens the canvas (`resolveSlideSource`). An `http://` URL on the host of an `https://` document is read over https. Not read: physical size, several images on one canvas, and IIIF Auth.
- A DICOMweb series URL (`.../studies/{uid}/series/{uid}`) lists a slide per optical path and focal plane, with no `index`. Instances it cannot index are in `skipped` (`label` the SOPInstanceUID); label, overview and thumbnail images are in neither list. A saved document reopens the same slide, without the URL's query: a token there must come from `fetch`.
- Saved scenes: a source `openSlide` opens carries a `descriptor`, so `saveDocument` records it and its focal plane / time point. `nv.loadDocument(file, { resolveSource: resolveSlideSource({ fetch }) })` reopens a URL slide through your fetch and shows the saved plane (the document names the URL, so a `fetch` that adds credentials must check its origin); a TIFF opened with `tiff: { placement: false }` reopens unplaced, and a manifest opened with a same-origin `baseUrl` reopens its tiles against it (saved as a path; a cross-origin one is not saved, since a document keeps no URL that may be signed). A local file's slide resolves null (skipped with a warning) unless your own resolver offers the file again; compose with a volume resolver by `descriptor.kind` (`SLIDE_SOURCE_KIND`).
- Options: `fetch` (a `SlideFetch`, `(url, init?) => Promise<Response>`) serves every read of TIFF, OME-Zarr, DZI, FITS and the sniff probe, DICOMweb reads on the series' origin, IIIF reads on the origin of the document that names them, and a hosted manifest's reads on its own origin (tile files elsewhere are read without credentials). `signal`; `pool` (TIFF, borrowed); `tiff` (TIFF options such as `placement`, `z`, `t`); `attribution` (set on the manifest in place of the file's own, and kept by a saved document, even if the file's own has since changed; text only, `url` only when http(s)); `baseUrl` (a hosted manifest's relative URLs; default the manifest URL); `onProgress(done, total)` (DICOM indexing).
- Not opened by URL: a bare DICOM file (host a manifest), a local OME-Zarr folder or DZI.

## VSI

`openSlide` reads Olympus / Evident cellSens slides from their folder: `Name.vsi` with `_Name_/stack<N>/frame_t.ets` beside it. Each scan is a candidate, largest first: slides and the overview, then the label photo. That can name the patient, so its candidate has `isLabel`: show it only when the user picks it. 8-bit color as JPEG, or JPEG 2000 and lossless JPEG after `registerDcm2niixDecoders()`. Fluorescence and several focal planes are in `skipped`, as are scans whose tiles were not given. By URL a `.vsi` is refused. There is no public specification: the layout comes from sample files.

## MRXS

`openSlide` reads 3DHISTECH MIRAX slides from their folder: `Name.mrxs` with the folder `Name` beside it. The camera's overlapping photos are placed as the scanner recorded them (`level.placement`). Brightfield and fluorescence, with JPEG, PNG or BMP tiles, from slide version 1.9. Each fluorescence filter is a channel with its name and color. Older versions, slides with more than three filters and filters that share a storage slot are refused with the reason. The label and preview photos are not offered. Not by URL.

## CZI

`openSlide` reads Zeiss CZI slides, each scene a candidate: 8-bit color, or fluorescence in 8- or 16-bit gray; uncompressed, Zstandard or JPEG XR. A fluorescence channel keeps its stored values and has its recorded name and color; its window is measured on a sample of the coarsest level before its first tile is drawn. The camera's overlapping tiles are placed as recorded (`level.placement`) and cut into parts of up to 1024 px. A file saved without a pyramid gets one made from its tiles, so its first view reads the whole scene. A mosaic that ZEN saved as one file per tile (`name.czi`, `name(1).czi`, ...) opens as one slide when all its files are given together; otherwise `skipped` gives the missing tile numbers, or the two files that repeat a tile or do not match. 16-bit color, several focal planes or time points, and channels that do not cover the same tiles are in `skipped` with the reason; stacks of a single tile open with [`@niivue/nv-ext-microscopy`](../nv-ext-microscopy), which also holds the reader and the JPEG XR decoder. The label and preview photos are not offered. Not by URL.

## FITS

`openSlide` reads [FITS](https://fits.gsfc.nasa.gov/fits_standard.html) images (`.fits`, `.fit`, `.fts`, also gzipped) and tiled binary-table images (`.fits.fz`, `.fz`). Each image HDU is a candidate; tables and other HDUs are in `skipped`. Axes past the second are planes, the third fastest. Samples are float32 physical values (`BSCALE`, `BZERO`; `BLANK` is NaN, drawn as the slide's background), so integers past 2^24 and float64 values are rounded, and values past 3.4e38 are lost. Row 0 is at the bottom, as FITS defines.

- **Reading**: headers first, then pixels by HTTP Range. A plane up to 64 MiB as float32 is read once and averaged down. A larger one is streamed, its coarse levels showing every 2^k-th pixel, so a faint star can vanish when zoomed out. The first read is 64 KiB. A server that answers it with `200` (no Range), and any gzipped file, is read whole, up to 512 MiB (also once inflated); a `200` to a later read is refused. See [Range, CORS and full downloads](#range-cors-and-full-downloads). A damaged HDU is in `skipped`; when its size is unreadable the list ends there. A local file with no image is in `skipped` when opened with others, else an error.
- **Tile compression** (`fpack`): `RICE_1`, `GZIP_1` and `GZIP_2`, with dithered floats and lossless fallback tiles, read by Range. At most 64 MiB per decoded tile and 65,536 tiles per plane. The first zoomed-out view of a plane over 64 MiB reads every tile that holds a sampled pixel.
- **Sky position**: `source.skyAt(x, y)` (`FitsSlideSource`) gives right ascension and declination in degrees at a base-level point, in the header's own frame, for plain TAN and SIN images; null for another projection, a distortion (SIP, lookup tables, a DSS plate solution) or axes other than RA and Dec (galactic).
- **Saved scenes** keep the HDU and plane, but not a URL's query, so a cutout (`?ra=...`) needs your own resolver to reopen.
- Not read: other tile codecs (HCOMPRESS, PLIO), null-mask columns, tables, spectra and random groups (`skipped` says which), and multi-member gzip (`bgzip`), which browsers do not inflate.

## TIFF

Stream large tiled, pyramidal or stripped TIFF, BigTIFF, OME-TIFF and Aperio SVS whole-slide images into NiiVue's `NVSlide`, one tile at a time, using [@niivue/geotiff-rs](https://github.com/rordenlab/geotiff-rs) (a read-only port of geotiff.js 3.1 with Rust/WASM decoders).

Core NiiVue already reads TIFF volumes (strips, tiles, LZW, Deflate, PackBits) with no dependencies, but decodes the whole file. This package is for slides too large to fetch: it reads only the IFDs and the tiles in view, over HTTP Range, and adds the compressions core lacks (JPEG with `JPEGTables`, JPEG 2000, ZSTD, WebP, LERC). Apps that need it pay for `@niivue/geotiff-rs`; core users do not.

### Usage

```ts
import { NVSlide, SlideRenderer } from '@niivue/niivue'
import { registerDcm2niixTiffDecoders, TiffSlideSource } from '@niivue/nv-ext-tile/tiff'
import { fromBlob, Pool } from '@niivue/geotiff-rs'

const pool = new Pool() // optional: decode in web workers
registerDcm2niixTiffDecoders() // optional: JPEG 2000 tiles (Aperio SVS, Xenium); needs @niivue/dcm2niix

// Remote file, streamed by HTTP Range
const source = await TiffSlideSource.fromUrl('https://example.org/slide.svs', { pool })
// or a local file
// const source = await TiffSlideSource.fromGeoTIFF(await fromBlob(file), { id: file.name, pool })

const slide = NVSlide.fromSource(source)
// draw with SlideRenderer (WebGL2) / SlideRendererGPU, or nv.setSlidePlane(slide, ...)

// When done: the slide disposes the source it owns. Pass { ownsSource: false }
// to fromSource to keep a shared source, and call source.dispose() yourself.
slide.dispose()
pool.destroy()
```

`fromUrl` accepts `fetch` (a `SlideFetch`, `(url, init?) => Promise<Response>`, e.g. to add auth headers) and `signal` to abort a superseded open. The manifest id defaults to the decoded file name. Both open methods take `z` / `t` to pick an OME-TIFF, ImageJ, tifffile or Argos plane (default 0; Argos, the middle), `placement` (vendor layouts, below) and `attribution` (kept as `manifest.attribution`: text fields, `url` only when http(s)).

### What it reads

- **Levels:** OME-TIFF pyramids in each plane's `SubIFDs`, else every tiled image in the IFD chain, one per downsample, finest first. Stripped images (SVS thumbnail, label, macro) and tiled images off the base aspect ratio (an SVS macro) are skipped, except a whole-tile image that a downsample of the base, padded to tiles, explains (Philips TIFF), or a power-of-two downsample padded to 8 px blocks (Ventana iScan); its level covers the unpadded area. The downsample is the one Philips's XML states for that padded size (its pixel spacing ratio, any factor), else the first free power of two.
- **Strips:** a file with no tiled image opens as virtual 512 x 256 tiles, the tiles of a row sharing one read, with coarser levels that keep one row and column in 2, 4, 8... (nearest, not averaged). Uncompressed rows are read by offset, in 64 KiB blocks, so an overview of a wide image skips most of the file; a compressed strip is read and decoded whole, then kept (up to 128 MiB of them per slide, or one larger), so the first view of a compressed file can read all of it; one over 256 MiB decoded is refused. ImageJ and tifffile (`{"shape": ...}`) stacks open their channels and z/t planes; a plane whose page the file lacks fails when picked.
- **Vendor layouts:**
  - *Argos AVS z-stack* (one pyramid per focal plane, `MinZ`/`MaxZ` in tag 65000): `SlidePlaneCapable` with `planes.z` focal planes; it opens on the middle plane (the unstacked scan's focus, usually the sharpest) unless `z` is given. Plane `i` is taken as focal step `MinZ + i` (which end is `MinZ` is not stated; units unstated); each level states its `plane`.
  - *Hamamatsu NDPI* (one JPEG strip per level): read as virtual `image/jpeg` tiles of whole restart intervals (tag 65426), each wrapped as a small JPEG, so no strip is decoded whole; a strip without restart markers is one tile if it fits 4096 px. Locally a tile reads only its intervals; by URL the first tile of a 512 px band reads that band through geotiff's 64 KiB blocks (CMU-1 level 0: 2.4 MB, then 0 for the band's other 24 tiles). Files over 4 GiB are not supported: their 32-bit offsets wrap, and geotiff-rs cannot parse their IFDs.
  - *Placement* (default; `placement: false` opens these files as their storage grid) adds `level.placement`, per-piece crops and origins, and makes the manifest's width/height the placed extent: Ventana BIF tile joints (XMP `TileJointInfo`; overlaps split at their midpoint; frames past `NumCols` dropped; iScan Coreo files, whose background frames are not joined, placed best effort with one warning and `placementReport.seams`; joints that do not resolve keep the grid with one warning), Trestle `OverlapsXY` per level, and Leica SCN regions (several brightfield images side by side in one storage grid, placed by their `<view>` in the collection; one region opens as its own pyramid).
- **Pixels:** geotiff-rs's `readRGB` converts RGB, YCbCr, palette and CMYK to 8-bit RGB; those tiles reach `NVSlide` as `raw-rgba`, cropped at the right/bottom edge, an absent tile (`TileByteCounts` 0) transparent. With a `Pool`, a whole 8-bit colour JPEG tile arrives as an `ImageBitmap` made in the worker (`fetchTileForDisplay`). A one-sample grey image (BlackIsZero, WhiteIsZero as `MONOCHROME1`; plain TIFF or an OME-TIFF with one channel) is `raw-gray` with one `manifest.channelInfo` entry, windowed by `NVSlide`: uint8/uint16/int16/float32 samples native (int8 widens to int16, float16 to float32), uint32/int32/float64 quantized to uint16 (`storedToValue`). A uint8 image opens at 0-255, as it showed before, with no extra reads; wider types default to the 2-98% range of a coarsest-level sample, read at open (up to 16 tiles). RGB of 16 or more bits opens as Red, Green and Blue channels, windowed the same way. An absent grey tile reads as zeros (no alpha), as a multi-channel plane or a Zarr fill value.
- **OME-TIFF channels:** the OME-XML (first IFD's ImageDescription) maps channel, `z` and `t` to a main-chain IFD by `DimensionOrder` and `TiffData` (`IFD`, `First*`, `PlaneCount`). With more than one 1-sample channel, as for the ZarrSlideSource: `manifest.channelInfo` gets each `Channel`'s `Name` and `Color` (snapped to a colormap); OME-XML has no `active`, so the first 4 start visible and the rest hidden (not fetched); `fetchTileSamples` serves the visible channels' samples for `NVSlide` to composite. Default windows are the 2-98% range (the volume rule) of a sample of the coarsest level, as for the ZarrSlideSource, read at open for the visible channels only; a hidden channel's is read the first time it is shown and stated through `SlideSourceHost.channelInfoChanged` before its first tile (a 27-channel uint8 file: 114 open reads, 7.3 MB, against 313 and 21 MB when every channel was sampled). Sample types follow the grey rule above (int16/float32 native); uint32/int32/float64 are quantized to uint16 over the sample's min..max, with `channelInfo[c].storedToValue` mapping samples back (`NVSlide.sampleAt` reports approximate data values). OME-XML is read with core `parseOmeXml` (an invalid `DimensionOrder` reads as `XYZCT`). An OME-TIFF with more than one `z` or `t` is `SlidePlaneCapable`: `planes` states the counts (and `zPositionsUm` from `PhysicalSizeZ`, in µm from any OME length unit), `preparePlane(p, signal)` reads that plane's IFDs (no pixels) and returns its manifest, whose levels state `plane`, so one source serves every plane; a plane whose pyramid differs from the open one's rejects `RangeError`. 8-bit RGB OME-TIFF stays `raw-rgba`; with several RGB channels, the first shows. A multi-file set (`TiffData` `UUID` not this file's, e.g. Xenium's `morphology_focus_000N`) opens from any file that carries the full OME-XML (one with `BinaryOnly` metadata opens alone, with a warning naming the file that lists the channels; a companion `.ome` XML file is not read): the others are read by `FileName`, and checked by `UUID`, from the same folder, of the URL (its query is dropped, so per-file signed URLs do not work) or of the local files given together (`openSlide`, or `fromGeoTIFF`'s `openLinked`). On open, a channel whose file does not open is left out with a console warning (with none left, opening fails); a later z/t plane with a missing file rejects. Limits: the first `Image` only, plane IFDs below 4096, every channel's pyramid must match the first's. geotiff walks the IFD chain to a plane, so a deep `z` costs a read per IFD before it (z 977 of the 3910-plane Avivator brain: ~6 s).
- **QPTIFF channels:** a fluorescence Akoya/PerkinElmer `.qptiff` (one grey page per channel at each size in the main IFD chain) opens with the same channel display, each named by its page's `Biomarker`, else `Name`, and coloured by its `Color`. The first page's description must hold `<PerkinElmer-QPI-ImageDescription>`; an RGB (brightfield) one opens as a plain pyramid, and channels whose pages differ in tiling, sample type or photometric are refused, as are `FullResolution` pages (`NewSubfileType` 0) that differ in size.
- **Leica SCN channels:** a fluorescence `.scn` opens with the same channel display, each `<channel>` with its recorded `name` and `rgb`; the RGB overview images are left out. Brightfield regions open placed (above). What is not shown is named in a console warning: focal planes after the first, fluorescence regions after the first or beside brightfield ones, and, with `placement: false`, every region but one.
- **Compression:** none, LZW, JPEG, Deflate, PackBits (Rust/WASM), LERC, ZSTD, WebP (JS). JPEG 2000 (Aperio 33003 and 33005, TIFF 34712) after `registerDcm2niixTiffDecoders()`, which decodes in @niivue/dcm2niix's OpenJPEG workers (loaded on the first such tile, one pool shared with `/dicom`'s `registerDcm2niixDecoders`) rather than the geotiff `Pool`; colour matches OpenSlide within 1, and 16-bit grey (10x Genomics Xenium) keeps its 16 bits. Without it those tiles fail with geotiff-rs's "has no built-in decoder" error. Not supported: old-style JPEG (6), 12-bit and lossless JPEG.
- **Pixel spacing:** `manifest.pixelSpacingMM` (level 0) from the first source that states it: Aperio `MPP`, OME-XML `PhysicalSizeX/Y` (with units), Philips `DICOM_PIXEL_SPACING` (row\col), Leica's main-image view over its pixels, Ventana XMP `iScan ScanRes`, then the level-0 `XResolution/YResolution` in cm or inch (Huron, Argos, NDPI). A recognised vendor never falls back to the tags; a tag coarser than 10 um/px (72/96/300 dpi defaults, Generic-TIFF's 10 px/cm) or `ResolutionUnit` none is a placeholder, so the slide has no spacing rather than a wrong one.
- **Limits:** tiles 16-4096 px per side in multiples of 16 (as TIFF 6.0 requires; a one-tile level may be its exact size, as bioformats writes), at most 2^21 tiles across all levels, unsigned integer samples for RGB and palette (any type for grey), color 8 bits per sample; other files are rejected. dcm2niix decodes JPEG 2000 tiles up to 2048 px per side. Only the first 64 IFDs (main chain or SubIFDs) are examined, 4096 of a multi-channel QPTIFF (at most 256 channels) or a fluorescence Leica SCN.
- **JS decoders trust the compressed stream.** The Rust codecs and dcm2niix bound a tile's decoded size, but LERC, ZSTD and WebP do not: a hostile tile can exhaust memory. Only open files you trust, or decode in workers with a `Pool`, so the damage stays in a worker rather than the tab.

**Migration (rc), vendor TIFF.** `placement` defaults to true: Ventana BIF, Trestle and multi-region Leica SCN files now open placed, the manifest width/height being the placed extent; pass `placement: false` for the storage grid. Ventana iScan lower levels padded to 8 px now open (OS-2: 10 levels, was 3).

**Migration (rc), other sources.** `DziSource` moved here from `@niivue/niivue`, to `@niivue/nv-ext-tile/url` (`buildDziManifest`, `parseDziDescriptor` and `DziDescriptor` are no longer exported); a DZI now takes a custom `fetch`. An OME-Zarr slide that states no default plane opens on its middle one, not plane 0 (pass `z: 0` to `ZarrSlideSource`, or call `slide.setPlaneIndex({ z: 0, t: 0 })` after `openSlide`). A scene saved earlier keeps its plane, but a contrast window left at the default is sampled from the middle one. DICOM-WSI indexing needs resizable `ArrayBuffer`s (Chrome 111, Firefox 128, Safari 16.4) and rejects with that message without them. Label, overview and thumbnail instances moved from `index.skipped` to `index.associated`. DICOMweb `headers` is removed: pass `fetch` (it adds auth per request, as `headers` did).

**Migration (rc).** Single-channel grey TIFF is now `raw-gray` with a channel, not an 8-bit RGB bitmap: it is windowed, and 16-bit data keeps its 16 bits. int16 and float32 samples (single and multi-channel) are native, no longer quantized to uint16, so their windows and `NVSlide.sampleAt` `stored` values are data values and `storedToValue` is gone. A saved document's stored-unit window for such a slide changes meaning: convert it with the old map, `value = stored * scale + offset` (from the saved `storedToValue`), or reset it.

Not supported yet: TIFF z-stacks as streamed volumes (`VolumeChunkSource`).

## Local DICOM-WSI folders

```ts
import { DicomWsiSource, indexDicomWsi, registerDcm2niixDecoders } from '@niivue/nv-ext-tile/dicom'

registerDcm2niixDecoders() // JPEG 2000 and JPEG-LS tiles, and ICC colour management; needs @niivue/dcm2niix
const files = [...folderInput.files] // <input type="file" webkitdirectory>
const index = await indexDicomWsi(files, { signal, onProgress: (done, total) => {} })
const slide = NVSlide.fromSource(new DicomWsiSource(index.slides[0], files, { attribution }))
```

- `signal` stops indexing (the worker is terminated) and rejects with its reason;
  `onProgress(done, total)` runs after each file, from the worker or this thread.

- `indexDicomWsi` parses only headers and item tags, never pixel data.
  It uses the Basic or Extended Offset Table when present, and otherwise walks the items.
  Native unsigned 8/16-bit MONOCHROME1/2 and interleaved 8-bit RGB levels
  (Explicit VR Little Endian, BitsStored = BitsAllocated) use fixed-size frame
  spans and reach NVSlide as `raw-gray` or `raw-rgb`, including hosted manifests and DICOMweb.
  uint16 samples retain their precision; padded edge tiles are cropped before display.
  In a page it runs in an inlined worker that reads 1 MiB blocks (`FileReaderSync`), so
  an item walk reads each file through; without a worker (Bun, or a CSP that blocks
  `blob:` workers) it reads with `File.slice` on the calling thread.
- It handles multi-fragment frames, TILED_SPARSE (holes show the slide's
  `backgroundColor`, from RecommendedAbsentPixelCIELabValue (0048,0015) when
  stated, local or DICOMweb; the 3D slide plane leaves them empty), and
  concatenations. A level's instances must use the same tile codec; mixed-codec
  concatenations are rejected when opening or exporting a manifest. Pyramid
  levels may use different codecs. TILED_FULL frames keep their implicit order; per-frame
  positions, when given, win (items holding only other metadata, such as Frame
  Content, do not change the order). A file with no DimensionOrganizationType is
  placed by its per-frame positions (path and plane from per-frame values) when
  it gives them, else in the implicit order.
- Label, overview and thumbnail instances (ImageType value 3 `LABEL`, `OVERVIEW`,
  `THUMBNAIL`, single frame) are never slides: they are listed in `index.associated`.
  `associatedImages(index, slide)` picks a slide's (same study and container, else
  series); `readAssociatedImage(image, files, signal)` returns its encoded frame
  (`codec`, `bytes`) or, for native 8-bit grey/RGB pixel data (labels often are),
  `raw-rgba`; `associatedImageBitmap` decodes it through NVSlide's tile decoders
  (JPEG and native built in, JPEG 2000/JPEG-LS once registered). Associated
  images are not in `index.skipped`, except a native one that is not 8-bit grey or
  RGB (`uncompressed`); a tiled (multi-frame) one is in neither list.
- Each optical path and focal plane becomes its own slide. A shared
  OpticalPathIdentifier assigns every frame to that path; an identifier missing
  from OpticalPathSequence is its own path. `focalPlane` is a plane index, not µm:
  stated ZOffsets (shared or per frame, to the nm) are ranked across the slide's
  levels (lowest first), so a lower level holding only some planes joins the right
  ones. A multi-plane TILED_FULL level stating no ZOffset keeps its implicit plane
  index (scanners give TotalPixelMatrixOriginSequence no Z), so it is matched by
  index and may join the wrong plane if other levels hold a different set of planes.
  A single shared ZOffset in a multi-plane TILED_FULL file is ignored. ZOffset on
  only some of a file's frames is `malformed`. A plane's stated ZOffset is kept as
  `zOffsetUm`.
- **ImageOrientationSlide** (0048,0102). Slides are shown label-left: the
  Reference Slide Orientation turned so the label edge is on the left. The
  usual `0\-1\0\-1\0\0` is shown as stored. Any other right-angle turn or flip
  turns the manifest (size, tile grid, `pixelSpacingMM`), and the level's
  `tileOrientation` turns each decoded tile. Each level turns by its own
  orientation (level 0's when it states none). An oblique orientation is
  warned and that level is shown as stored. TotalPixelMatrixOriginSequence is not used.
- **Focal planes as one source.** `focalStacks(index.slides)` groups the slides of
  one study, series, container and optical path, planes in rank order;
  `new DicomPlaneStack(stack.map((s) => new DicomWsiSource(s, files)), { zPositionsUm })`
  (or `DicomWebWsiSource`s) is `SlidePlaneCapable`: `planes` `{ z, t: 1 }`,
  `preparePlane(p, signal)` returns plane `p`'s manifest, whose levels state `plane`,
  so one bound source serves every plane. A plane out of bounds, or whose level-0
  size, spacing or sample semantics differ from the open one's, rejects `RangeError`.
  The stack owns its plane sources.
- **Monochrome.** A MONOCHROME1/2 slide states one grey `channelInfo` entry (as NVSlide
  shows one without it), with `storedToValue` `{ scale: RescaleSlope, offset:
  RescaleIntercept, quantized: false }` when the top-level rescale is stated. A signed
  one (PixelRepresentation 1) states `sampleType: 'i16'` on its levels, so NVSlide reads
  the decoded samples as two's complement.
- `pixelSpacingMM` is the level-0 PixelSpacing: shared PixelMeasures, else the first
  frame's, else top-level, else ImagedVolumeWidth/Height over the total pixel matrix. A
  1\1 PixelSpacing is a placeholder: it yields to the volume size, else the slide has no spacing.
- Files it cannot index are listed in `index.skipped` with a reason: `not-dicom`,
  `transfer-syntax` (explicit VR little endian only), `uncompressed` (native levels
  outside unsigned 8/16-bit monochrome and interleaved 8-bit RGB, or associated images other than 8-bit grey or RGB), `malformed`,
  `too-large` (a level of more than 2^22 tiles) or `not-tiled`.
- Undefined-length UN elements (implicit VR sequences, PS3.5 6.2.2) are skipped.
- Hostile input is bounded: the header read stops at 64 MiB, grown in place in 4 MiB
  reads (a header costs its bytes plus one read, not twice its size; a 60 MiB header's
  peak RSS 145 -> 117 MB), per-frame items past NumberOfFrames are refused as they
  come, sequences at 8 levels,
  a file at 4096 optical paths and 4096 (optical path, focal plane) pairs, TILED_FULL
  frames at tiles x planes x NumberOfOpticalPaths, text values the index reads at
  1 KiB, and counts and offsets are checked against the file size (`malformed`
  otherwise). Only the elements the index reads are kept, so a 64 MiB header of
  millions of elements costs at most about 100 MB beyond its bytes, not GBs. A
  slide's levels total at most 2 x 2^22 tiles; levels past that are dropped and
  listed in `skipped`.
- The index holds only per-frame data, bounded by the files' sizes, so a folder of
  many slides indexes in memory proportional to its headers. Each level reports
  `duplicates` and `holes`; its grid-sized tile map is built only when
  a slide is opened (`DicomWsiSource`) or a manifest is written.
- `dispose()` (or disposing the slide that owns the source) rejects reads in flight and
  later with AbortError; the files are the caller's. `attribution` becomes
  `manifest.attribution` (text fields, `url` only when http(s)).
- **ICC colour management.** `DicomWsiSource`, `DicomWebWsiSource` and `TiffSlideSource` serve the slide's ICC profile (the optical path's (0028,2000), or TIFF tag 34675). `registerDcm2niixDecoders` also registers @niivue/dcm2niix's LittleCMS as NVSlide's ICC transform (unless the host registered one), so a slide with a profile is shown in sRGB unless `colorManagement` is off. Call it before opening slides: a slide bakes its profile when it is created. This needs @niivue/dcm2niix (`iccLut`). `fetchIccProfile(signal)` stops waiting on abort; disposing the source (or the slide that owns it) cancels the read.
- `DicomWsiSource` reads one tile at a time and checks each compressed frame's item tag, so a file
  that changed since indexing fails rather than decoding garbage.
- Supported transfer syntaxes: native Explicit VR Little Endian (unsigned 8/16-bit monochrome and interleaved 8-bit RGB),
  JPEG baseline/extended (browser), JPEG 2000 and JPEG-LS
  (`registerDcm2niixDecoders`, with `@niivue/dcm2niix` as an optional peer dependency;
  a decoder the host already registered wins). The dcm2niix pool has half
  the cores, 2 to 8 workers; one whose workers die is replaced, and the tile or profile retried once.
- Slides are shown with row 0 of the total pixel matrix at the top (`displayYAxis: 'down'`),
  as OpenSlide shows them.
- Index speed for the 8 OpenSlide DICOM-WSI test sets (local SSD; Chrome reads through
  a `webkitdirectory` input, in the worker; Bun on the calling thread):

  | Set | Frames | Holes | Bun | Chrome |
  |---|---|---|---|---|
  | Hamamatsu-2 (EOT) | 6,199 | 0 | 2 ms | 11 ms |
  | 3DHISTECH-2 (BOT, sparse, split L0) | 56,233 | 449,040 | 65 ms | 43 ms |
  | Leica-4 (sparse) | 8,546 | 0 | 73 ms | 72 ms |
  | 3DHISTECH-1 | 4,434 | 0 | 100 ms | 210 ms |
  | JP2K-33003-1 (item walk) | 4,569 | 0 | 93 ms | 43 ms |
  | CMU-1-JP2K-ICT (item walk) | 24,813 | 0 | 159 ms | 206 ms |
  | CMU-1-JP2K-33005 (item walk) | 28,284 | 0 | 280 ms | 88 ms |
  | CMU-1-JP2K-RCT (item walk) | 24,813 | 0 | 429 ms | 383 ms |

  Chrome on the main thread (`File.slice`, ~0.1 ms a read whatever its size) took
  0.3-2.9 s for the last six; the page stayed responsive either way (no task over 50 ms).

- Test fixtures: `fixtures/dicom-wsi` (synthetic, about 70 KB, with the generator
  `make_fixtures.py`; `colors.dcm`, `overview.dcm` and `monosigned.dcm` have real JPEG
  frames, made by `cjpeg`, for the browser checks; `label.dcm` is native RGB). A `.json` is its `.dcm` as DICOM JSON, for the parity test.

## DICOM JSON metadata

`indexDicomWsiMetadata(instances)` indexes DICOM-WSI from metadata alone, as a DICOMweb server returns it: PS3.18 DICOM JSON (`{"00480006": {"vr": "UL", "Value": [40]}}`) or dcmjs-naturalized objects (keyword keys, as OHIF's `displaySet.instances`). It places frames with the same code as `indexDicomWsi`, so slides, levels, sparse holes, focal planes, concatenations, spacing and bounds match; frames have no byte spans (`instance` and `frame` name each one, for WADO-RS `/frames/{n}`).

- Transfer syntax: TransferSyntaxUID; else, from AvailableTransferSyntaxUID, the first a tile codec reads, Explicit VR Little Endian, the first not refused, or the first; `''` (the source resolves it) when neither is stated. Native levels are indexed or skipped as local files' are.
- ICC profile: `iccProfile.bulkDataURI` to fetch, or `data` when inline.
- No DimensionOrganizationType and no per-frame positions (or per-frame groups left as bulk data) means implicit TILED_FULL order, as for local files.
- One call indexes at most 2 x 2^22 frames; instances past that are skipped.
- `skipped[].file` holds the instance's name: its SOPInstanceUID, else `instances[k]`.

## DICOMweb

`openSlide(seriesUrl, { fetch })` reads the metadata and lists every slide of the series. By hand:

```ts
const index = indexDicomWsiMetadata(seriesMetadata) // WADO-RS .../series/{uid}/metadata
const source = await DicomWebWsiSource.open(index.slides[0], {
  seriesUrl: 'https://host/dicomweb/studies/1.2/series/3.4',
  fetch: (url, init) =>
    fetch(url, { ...init, headers: { ...init?.headers, Authorization: getToken() } }),
}, signal)
const slide = NVSlide.fromSource(source)
```

- Tiles are fetched by WADO-RS `{seriesUrl}/instances/{sop}/frames/{n}`, with the slide's abort signal. A query on `seriesUrl` (an access token) is kept on each frame URL.
- A level whose metadata states no transfer syntax costs one frame request in `open` (all levels at once), which reads the syntax from the bytes. A server that refuses it (HTTP 400, 406 or 415) is assumed to serve JPEG Baseline; other errors fail the open.
- JPEG tiles are requested in their stored transfer syntax (a server asked for plain `image/jpeg` may send lossless JPEG, which Safari cannot decode).
- JPEG 2000 and JPEG-LS tiles are requested untranscoded (`transfer-syntax=*`); a tile the server transcoded anyway is refused.
- Native tiles are requested as `application/octet-stream` in Explicit VR Little Endian; one that is not the exact frame size (plus DICOM's pad byte) is refused. The metadata must state the syntax: raw bytes cannot be sniffed.
- `fetch` (a `SlideFetch`) serves every request to `seriesUrl`'s origin, the transfer-syntax
  sniff included; a URL on another origin uses `globalThis.fetch`, so credentials never leave
  the series' origin. `dispose()` aborts fetches in flight; later reads reject AbortError.
  `attribution` becomes `manifest.attribution`.
- Responses are capped at 64 MB, also when streamed without Content-Length. `readFirstPart(response, what)` applies the same cap and returns the first multipart/related part, for a host's own WADO-RS requests.
- ICC profile: the inline value, else the BulkDataURI resolved against `seriesUrl`, through `retrieveBulkData(url, signal)` when given (e.g. OHIF's data source) and the URL is on `seriesUrl`'s origin, else (or when it fails or resolves undefined or empty) fetched; a relative URI that answers 403 or 404 is tried again relative to the study, as static DICOMweb states it. `fetch` and the `seriesUrl` query when the URI has none, go only to `seriesUrl`'s origin, so an ICC BulkDataURI on another origin that needs auth is unsupported (it is fetched without credentials). A relative `seriesUrl` resolves against the page.
- One slide per optical path and focal plane, as for local files; in the order the metadata states them (`focalStacks` sorts planes); a viewer that shows only `slides[0]` should say others exist.

## OME-Zarr

```ts
import { loadOmeZarrVolumes, streamOmeZarr } from '@niivue/nv-ext-tile/zarr'

await nv.loadVolumes(await loadOmeZarrVolumes(storeUrl, { level: 2 })) // one whole level
await streamOmeZarr(nv, storeUrl) // or stream bricks; its workers stop once the volume is removed
```

World placement, both paths (NiiVue converts the header to mm on loading): millimetres when every spatial axis is in mm or larger, else micrometres (no unit stated when no axis states one); a store without an affine places each axis whose RFC-4 orientation states left/right, anterior/posterior or inferior/superior, and turns the rest as image axes, `diag(1, -1, -1)` (row 0 at the top of an axial view, slice 0 superior; a rotation, not a mirror), placed by level 0's OME-NGFF `translation`, and a coarser whole level covers the same box. An NGFF 0.6 multiscale `affine` (axes `x`, `y`, `z` read as RAS+ unless all three state RFC-4 directions) places the volume instead; streaming refuses one too oblique for any axis order. Details in [the format note](notes/ome-zarr-format.md#what-is-supported). Migration: this release moves world coordinates saved against an older load (crosshair, annotations, meshes): calibrated stores are in mm rather than um (1000x smaller numbers), and stores without an affine are turned (world y and z change sign, unless RFC-4 orientations say otherwise) and placed by their translation. A saved document reopens in place: it embeds each volume's header, and its positions are converted to mm.

`loadOmeZarrVolumes` loads the channels omero marks active (a missing flag counts as active; all marked inactive loads channel 0). `channels: [i, ...]` loads exactly those, visible; `channels: 'all'` loads every one, inactive ones hidden.

Time series: `timepoint` picks the timepoint loaded. With `lazyTime: true` the others load on demand: each volume carries a `frameSource`, so `await nv.setFrame4D(volume.id, t)` fetches frame `t` for every channel of the store and resolves once it is shown (a newer request cancels an older one; a failed fetch rejects and keeps the frame shown). Decoded frames are cached per store up to `frameCacheBytes` (256 MiB), least recently used evicted first. Once a frame shows, the next one in the direction of travel (t+1, or t-1 while scrubbing back; playback wraps) is prefetched: one frame per channel, only when it fits the budget without evicting, cancelled when the next frame shown makes it stale. Pass the same object as `lazyTime` to two stores (raw + segmentation) to switch them together. A document saves the frame shown as a plain volume. Streamed volumes (`streamOmeZarr`) keep a fixed timepoint.

A store with `image-label` metadata (a segmentation), or any store loaded with `labels: true`, gets the generated `Random` label colormap (ID 0 clear) instead of the omero ramp and window; `labels: false` overrides the detection. A store stating `image-label.colors` gets them exactly through `omeZarrLabelColormap(source.info)`: `nv.addColormap(name, map)`, then the volume's `colormap: name` (IDs the table omits, and IDs below or above it, are clear; colours past a 2097152-ID span are dropped with a warning). `streamOmeZarr` does both itself for an `image-label` store (or `labels: true`; `false` overrides), registering the colours as `<url> labels`.

```ts
const time = {}
await nv.loadVolumes([
  ...(await loadOmeZarrVolumes(rawUrl, { lazyTime: time })),
  ...(await loadOmeZarrVolumes(segUrl, { lazyTime: time })),
])
await nv.setFrame4D(nv.volumes[0].id, 5) // raw and seg both show t = 5
```

To share one source (a volume and a slide), open it with `fetchOmeZarrChunkedSource`, pass it to `nv.loadChunkedVolume`, and call `source.dispose()` when done (a slide over it through `VolumeSliceSource` never disposes it): dropping the reference leaves its workers running. `omeZarrChannelOptions(source.zarr, c)` gives a streamed channel the loader's `name`, `colormap`, `calMin`/`calMax` and `visible`.

**Zipped stores.** A URL ending in `.ozx` ([RFC-9](https://ngff.openmicroscopy.org/rfc/9/index.html)) or `.zip` works wherever a store URL does, chunk workers included, except with an `adapter` (it must hold Zarr): the archive's directory is read once per thread, then each chunk or shard range on its own. The server must answer `HEAD` with a size and serve byte ranges. The store may sit in one folder of the archive, and must be the image itself: a group inside it (a bioformats2raw image, `labels/*`) has no URL. Store the entries uncompressed: a deflated one is read whole for each range (ranges asked for together share one read), and refused past 64 MiB, as is a directory past 64 MiB (use shards). An archive cut short, or holding no store or several, is an error, as is a whole entry that fails its CRC-32; a byte range of a shard is not checked. `openSlide` also takes a local archive (a damaged `.zip` is skipped as not a slide; `.ozx` says why); for a volume from one, use `openOmeZarr(zipStore(file))` with `omeZarrChunkedSource`.

**JPEG-XL.** Grey or RGB uint8 chunks written by Python's [imagecodecs](https://github.com/cgohlke/imagecodecs) (`imagecodecs_jpegxl`, Zarr v2 or v3, lossless or lossy; also under the bare v3 name `jpegxl`) are decoded by the browser, with no added download. Recent Chromium can (156 does, 149 does not), over https or localhost; Firefox and WebKit fail a small test image, and reads there fail saying so. Refused: uint16 (browsers decode to 8 bits), fewer than 8 `bitspersample`, `planar` stacks, and chunks with alpha (which is how imagecodecs stores a stack 2 or 4 voxels wide). To use another decoder, set your own codec in `@niivue/zarrita-rs/inline`'s `registry` as `imagecodecs_jpegxl` or `jpegxl` (v3) or `numcodecs.imagecodecs_jpegxl` (v2); it applies only to reads on the page's thread (`workers: 0`), and not to `dist/standalone`.

**N5.** `n5Store(store)` reads a multiscale N5 group (`downsamplingFactors` or `scales`; levels `s0..sN`; raw, gzip or zlib, blosc or zstd blocks; (u)int8 to (u)int32, float32, float64) as OME-Zarr v2, so `openOmeZarr(n5Store(new zarr.FetchStore(url)))` then `omeZarrChunkedSource` streams it on this thread. Put it above the byte cache (`n5Store(cachedStore)`), so the cache holds compressed blocks. `fetchOmeZarrChunkedSource`, `streamOmeZarr` and `ZarrSlideSource.fromUrl` take it as `adapter: n5Store`, with every read on this thread (a function cannot cross to a worker): the volume source caches the raw bytes below the adapter, the slide source the adapter's decoded chunks.

**Neuroglancer Precomputed.** `precomputedStore(store)` reads a Precomputed image volume (`info` at the root; raw (u)int8 to (u)int32 and float32, or uint8 `jpeg` with 1 or 3 channels; unsharded or `neuroglancer_uint64_sharded_v1` with identity or murmurhash3 hashing) as OME-Zarr v2 in the same way, one dataset per scale `key`. More than one channel adds a leading `c` axis, so 3 uint8 channels open as an RGB slide. Sharded scales read byte ranges, so the store needs `getRange` (`FetchStore` and the byte cache have it). Unsharded gzip comes as HTTP `Content-Encoding`, which `fetch` inflates; an unsharded raw chunk stored gzipped without that header is inflated here when it inflates to the chunk size (or is the wrong size itself). Inflation stops at the chunk size for raw chunks, 64 MiB otherwise (sharded chunks and minishard indexes too). A 403 from S3 reads as a missing key only for anonymous reads (no `fetch` option) whose error is `AccessDenied` (or a bodiless HEAD), as S3 answers a missing key that way when listing is off. `png`, `compressed_segmentation` and uint64 fail at open. `info` states no anatomy, so the axes take the default turn unless the second argument gives x, y and z an RFC-4 direction (`precomputedStore(store, ['left-to-right', 'posterior-to-anterior', 'inferior-to-superior'])` for RAS voxels such as BigBrain). As with N5, the URL entry points take it as `adapter`; `openSlide` opens `precomputed://<url>` this way, each z slice a focal plane. Every scale must cover the finest scale's extent (ordinary 2x downsampling): a cropped level is placed by its shape, not its `voxel_offset`.

**Plates.** `openOmeZarrPlate(source)` lists the wells and fields of a multi-well plate (NGFF 0.4 and 0.5) in the `Plate` shape of [`@niivue/nv-ext-microscopy`](../nv-ext-microscopy#multi-well-plates), from a URL, a zipped store (URL or `File`) or the files of its folder. Its second argument takes a `signal` that stops the opening:

```ts
import { loadMicroscopyVolumes } from '@niivue/nv-ext-microscopy'
import { openOmeZarrPlate } from '@niivue/nv-ext-tile/zarr'

const plate = await openOmeZarrPlate(plateUrl)
const field = plate.wells[0].fields[0]
await field.open() // reads the field's metadata: `images` is empty before
await nv.loadVolumes(await loadMicroscopyVolumes(field.images))
```

- Opening reads the plate's metadata and one small file per well, no pixels.
- A field the store lacks becomes `unavailable` when opened, and `problems` names the file. An absent chunk is not reported: Zarr defines it as the fill value.
- `plate.problems` lists contradictions, such as a well listed twice or a `field_count` the wells do not match, and malformed wells or images, which are skipped. Fields come only from each well's own list.
- One image per field, named by its resolution: the finest level of 256 MiB or less per channel, or the coarsest when none is that small. Check `dims` before loading a store with a single level. Without a unit and a usable scale on every axis longer than one slice it is uncalibrated.
- Labels are neither fields nor channels; open one by its own URL with `loadOmeZarrVolumes`. NGFF states no field positions, so `position` is null.

For a 2D image (one y/x plane per level), `ZarrSlideSource` streams chunks into `NVSlide` as tiles instead:

```ts
import { NVSlide } from '@niivue/niivue'
import { ZarrSlideSource } from '@niivue/nv-ext-tile/zarr'

const source = await ZarrSlideSource.fromUrl(storeUrl) // or fromStore(store); { channel, z, t } as below
const slide = NVSlide.fromSource(source) // disposes the source with the slide
```

Three uint8 channels show as RGB. Other multi-channel stores open as `slide.channels`: omero label, colour (snapped to a colormap), window and `active` (as for volumes; inactive channels start hidden and are not fetched; a store that marks no channel inactive, with no flags or every channel active, shows its first 4 to keep a usable tile budget), composited by `slide.channelBlend` (MAX by default). A single-channel store, or `channel`, shows one channel in grey: a one-entry `channelInfo` (window, `storedToValue`) served as `raw-gray` tiles, so NVSlide applies the window itself (`source.window` is deprecated). Windows come from omero (placeholders such as 0..1 on integer data are ignored), else the 2-98% range (the volume rule; min..max when its ends are equal) of a sample of the coarsest level of at least 1024 pixels: a 4 x 4 grid of chunks spread over it, at most 1024 x 1024 from the middle of each, so a level of up to 4 x 4 chunks is read whole and a background-heavy centre does not collapse the window; if that sample holds a single value (a sparse mask can vanish there), up to two finer levels are sampled. int8/int16 and float32 stay native (`sampleType` `i16` / `f32`, windows in data units); uint32, int32 and float64 are quantized to uint16 over the omero min..max, else the sample's min..max (one step per unit when the coarsest sample is a single integer, if that spans the finer one); the inverse is `channelInfo[c].storedToValue`, so `NVSlide.sampleAt` reports approximate data values (`exact: false`, `clipped` at the range ends). Visible channels get their windows at open; a hidden channel that needs a data sample reads it when first shown, before its first tile, and states it through `SlideSourceHost.channelInfoChanged` (a window the user set is kept). The group's `attribution` (a NiiVue convention beside `ome`: `title`, `url`, `license`, `credit`, `citation`, `modified`; strings only, `url` only when http(s)) becomes `manifest.attribution` (a volume's is `source.info.attribution`). A segmentation (`image-label`) states `kind: 'label'` and its `image-label.colors` as `labelColors`; label IDs are never quantized: int8/int16 as i16, uint32/int32/float32 as f32, exact up to 2^24 (a tile holding a larger ID fails with a tile error, the open does not), and a float64 or 64-bit integer label image is refused at open.

A store with z or t > 1 opens at `z` / `t` (default omero `defaultZ` / `defaultT`, else the middle plane and time 0) and states `source.planes` (with `zPositionsUm` and `tSeconds` when the axes have units); `preparePlane({ z, t })` returns that plane's manifest, whose levels each state `plane`, and tiles are read from the plane their level states (every plane keeps the opened plane's quantization). Raw store bytes (chunks, shard indices, absent chunks) are kept in a `cacheBytes` LRU (64 MiB), so a channel shown again or a tile NVSlide evicted is not fetched again. Chunks that span channels are read once for every requested channel. RGB tiles are read and made into `ImageBitmap`s on the chunk workers (`fetchTileForDisplay`), except from shards whose chunks span channels. Those, and in other stores any level whose chunks span channels, are read on this thread. `fromUrl` reads and decodes tiles on `workers` chunk workers (default half the cores, at most four; they start as the slide opens, from the metadata already read), falling back to this thread with `workers: 0`, a custom `fetch`, CSP that blocks workers, or a worker that fails. `source.dispose()` (NVSlide calls it when it owns the source) aborts reads, ends the workers and drops the cache.

Custom fetch (every Zarr option, BREAKING in this release): `fetch: (url, init) => Response`, called as `globalThis.fetch` is; `init` carries the method, the Range header (plain-object `headers`), the abort signal and `cache: 'no-store'` on ranged chunk reads (Chromium's cache served truncated 206 bodies; whole chunks and metadata stay HTTP-cacheable). It replaces `ZarrSlideSource`'s `fetch: (request) => Response` and the loaders' `fetchImpl`. Migrate with `fetch: (url, init) => old(new Request(url, init))`. An old-shape callback left as is, `(request) => fetch(request)`, now gets the URL string and drops `init`: it fetches whole files without the Range header (refused) or the abort signal. A ranged reply that is a 200, starts elsewhere or is short is refused.

**Migration (rc): `ByteLruCache` and `ByteCacheStats` are gone** from `@niivue/nv-ext-tile/zarr`. Use core's `ByteLru` and `ByteLruStats` from `@niivue/niivue` (this package now needs a core with them): `new ByteLruCache(bytes)` becomes `new ByteLru<string, Uint8Array | undefined>(bytes)`, with the same absence entries, `has()` counting, oversize refusal and stats fields. `resetStats()` is gone (diff two `stats` snapshots instead); `source.byteCache` is a `ByteLru`.

**Migration (rc), `/zarr` entry.** These exports had no consumer and are gone: `omeroWindowUsable`, `omeZarrAxisIndices`, `omeZarrResolveAxes`, `omeZarrSpatialOrder`, `omeZarrSpatialScaleUm`, `parseOmeroColor`, `omeZarrBlockToDisplay`, `omeZarrChannelCount`, `omeZarrNiftiDatatype`, `OME_ZARR_CHUNK_ERROR` and the default constants `OME_ZARR_LEVEL_BUDGET_BYTES`, `OME_ZARR_PERSIST_BYTES`, `PERSISTENT_CACHE_NAME`, `ZARR_SLIDE_CACHE_BYTES`. `parseOmeZarrAttrs` returns the parsed axes, datasets (scales) and channels (omero windows and colours); `loadOmeZarrVolumes` and `streamOmeZarr` apply them. `clearPersistentByteCaches` clears the persistent cache by its name.

Volume reads run in a worker pool (inlined, no asset to deploy; the workers open from the metadata the page already read) with a main-thread fallback. A fetch's `frame` reads that timepoint: `source.frames` is the store's timepoint count, `source.revision` a hash of its structure (axes, levels, dtype, omero) for dedup and restore checks, not a cache validator. `persist` (opt-in, Cache Storage) applies only to an http(s) URL with no query or credentials and no custom `fetch` (otherwise it is ignored with a warning); its budget, like `cacheBytes`, is split across the workers, not multiplied by them. `@niivue/zarrita-rs` (zarrita.js with Rust/WebAssembly codecs, its `inline` entry) is a dependency. `OmeZarrSource.arrays` are built with `@niivue/zarrita-rs/inline`: read them with that entry's `get`. The default `@niivue/zarrita-rs` entry and zarrita.js both throw on them, since each keys its array context with its own private symbol. The worker carries its own copy of the few core helpers it calls (chunk timing, voxel utilities, `ByteLru`), built from the core this package was built against, so it can lag the core a page installs within the peer range; the main thread always uses the page's core. Details: [notes/ome-zarr-format.md](notes/ome-zarr-format.md). Demos: `ome.zarr.html`, `range.html` and `vox.block.pick.zarr.html` in `apps/demo-ext-tile`.

## Without a bundler

`dist/standalone/` holds `tiff.js`, `dicom.js`, `zarr.js`, `url.js` and `open.js` with geotiff-rs and zarrita-rs (their WASM inlined) bundled in and the Zarr worker inlined. Only `@niivue/niivue` stays a bare import, plus `@niivue/dcm2niix` in `/dicom` and `/tiff`, imported only when a registered decoder first runs. Map them with an import map onto core's standalone build, so the page and the extension share one core (one NVSlide decoder registry, one chunk-timing recorder):

```html
<script type="importmap">
{ "imports": {
  "@niivue/niivue": "./niivue/niivue.js",
  "@niivue/nv-ext-tile/tiff": "./nv-ext-tile/tiff.js",
  "@niivue/nv-ext-tile/zarr": "./nv-ext-tile/zarr.js",
  "@niivue/nv-ext-tile/dicom": "./nv-ext-tile/dicom.js",
  "@niivue/dcm2niix": "./dcm2niix/index.jpeg.js"
} }
</script>
```

Copy `@niivue/niivue`'s `dist/standalone/` to `niivue/`, this package's to `nv-ext-tile/`, and, for JPEG 2000 / JPEG-LS tiles (DICOM and TIFF) and ICC profiles, `@niivue/dcm2niix`'s `dist/` to `dcm2niix/` (its workers and WASM load relative to `index.jpeg.js`). A page using `@niivue/niivue/webgpu` or `/webgl2` maps those entries too; they share core's chunks with `niivue.js`. Without the dcm2niix mapping, tiles that need it fail (the slide counts them in `stats.failures`) and JPEG tiles still decode. `scripts/check-standalone.ts` runs with the build: it rejects any other bare import, any format reaching another's code, and `open.js` loading any format before it is used. `bunx nx e2e nv-ext-tile` checks NIfTI, Zarr, TIFF and DICOM pages built this way under a nested base.

## Hosting an indexed slide

`manifestFromIndex(slide, files, fileUrlFor)` turns an indexed slide into a `dicom-wsi-range-v1` manifest that NVSlide reads by HTTP Range, as the hosted demo slides are served:
- Each tile has its offset and length, or `fragments` for a frame split across fragments.
- Sparse levels list only their present tiles; NVSlide places them by `x`, `y`.
- A level split across files (a concatenation) names each tile's `fileUrl`.
- A tile's `frame` is its 1-based DICOM frame number within its instance (informational).
- Pixel spacing is the top-level `pixelSpacingMM`; manifests carry no `description`, `fileName`, `fileSize` or per-level `spacingMM`.

`bun scripts/build-manifest.ts <slide-dir> <id>` indexes `<slide-dir>/files` and writes `<slide-dir>/manifest.json` for the first slide found, with tiles read from `files/<name>` (URL-encoded). Serve the directory with Range and CORS (see below).

## Range, CORS and full downloads

Reads bypass the HTTP cache (`cache: 'no-store'`), because Chromium runs concurrent cached Range reads of one URL one at a time and can truncate them; a reload, or a second source on the same URL, therefore reads its tiles again. They go through geotiff-rs's 64 KiB block cache: the header and each level's tile offset table cost a few blocks, and a tile costs its compressed size rounded out to block boundaries (in a stripped file, its whole row of tiles, once). A cross-origin read with a custom header (such as `Authorization`) also repeats its CORS preflight each time in Chromium.

A remote TIFF server **must** support HTTP Range (`206 Partial Content`). If it answers `200`, `fromUrl` cancels that response, asks once more (Cloudflare ignores Range on its first read of a file too big to cache) and then rejects with "server ignored the HTTP Range request"; there is no fallback to downloading the full slide. Cross-origin servers must send `Access-Control-Allow-Origin` and allow the `Range` request header. Exposing `Content-Range` (`Access-Control-Expose-Headers`) is optional: when visible, each response's start offset and length are checked against the request (a short or misplaced body is read once more, then refused); without it, a body longer than the range is refused and a shorter one accepted. A server that caps replies (a short `206`) is read on from the last byte; with `Content-Range` hidden, a `HEAD` asks for the size (`Content-Length`, waiting at most 5 s); if that fails, at an apparent EOF a request past it checks: a readable `416` confirms EOF, while two network errors (a `416` without CORS headers looks like one) end that read without establishing the file size. A redirect (a signed CDN URL, as Hugging Face's `/resolve/` answers) is followed once and its target reused for later reads, one round trip instead of two (about 133 to 28 ms median per read on Hugging Face); with a custom `fetch` only a same-origin target is reused, and any failed reply from the target (an expired signed URL, a CORS error) sends the read back to the original URL, which resolves it again; after two targets fail in a row, none is reused. For a server you cannot change, download the file and open it with `fromGeoTIFF(await fromBlob(file))`.

A hosted manifest (`ManifestRangeSource` in core) also bypasses the HTTP cache, once one uncached read has got a `206` (Chromium also makes `206` replies from a cached whole file), and checks each `206`: a body that is not exactly the range, or a visible `Content-Range` at another start, is read once more and then refused. A server without Range support gets a whole-file fallback, which stays cacheable. One past 64 MiB is asked for once more, as a CDN can answer the first read of an uncached file whole, then refused.

FITS (`openSlide`) does not need Range: a `200` to its first read is the whole file. After a `206` shorter than asked, a visible `Content-Range` total decides whether more remains. With `Content-Range` hidden cross-origin, the reader asks again from the last byte it has, so a server that caps replies is read in pieces and no request starts past the end (where a `416` may lack CORS headers); a reply of just that byte ends the file. That costs one request per short read. If replies end on fixed block boundaries and the total is hidden, each overlap returns only that byte: the file may fail to open, or open with later images silently omitted. Expose `Content-Range` with the file size to avoid both.

TIFF and Zarr share two modules: `src/channelDisplay.ts` (quantizing non-uint8/16 samples to uint16 and its inverse `storedToValue`, windows, grey plane copy) and `src/rangeFetch.ts` (Range reply checks: both refuse a `200` to a ranged read).

## Demo

[`apps/demo-ext-tile`](../../apps/demo-ext-tile): `bunx nx dev demo-ext-tile`.

## Development

```bash
bunx nx test nv-ext-tile
bunx nx build nv-ext-tile
bunx nx typecheck nv-ext-tile
```

Tests write small tiled TIFFs in memory (pyramid, SubIFDs, multi-channel OME-TIFF, JPEG/YCbCr, JPEG 2000) and serve them through a fake Range server that records every request. With the OpenSlide Aperio samples in `$OPENSLIDE_APERIO` (`JP2K-33003-1.svs`, `CMU-1-JP2K-33005.svs`), they also check JPEG 2000 colour against OpenSlide; otherwise those tests are skipped.

## Part of the [NiiVue](https://github.com/niivue) ecosystem
