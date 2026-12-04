# 0.6 live demos vs 1.0 examples

Tracks #399. Source lists:

- 0.6: `niivue/niivue` `packages/niivue/demos/features/*.html` at `63f1dbc2a` (2026-11-16). 119 are linked from `demos/index.html` (the live site); 8 more exist unlinked (marked *unlinked*).
- 1.0: `packages/niivue/examples/*.html` (74 pages), plus demo apps (`apps/demo-*`, `apps/dandi-demo`) and docs-site demos (`apps/docs/src/demos/*.ts`, shown as `docs:<name>`).

Matched by what each demo loads and calls, not by file name (only 6 names are shared). Feature status comes from `FEATURE_PARITY.md`; features it did not cover were checked against 1.0 source and by loading the 0.6 demo files with the 1.0 readers (2026-12-02).

Status:

- **Ported**: a 1.0 demo shows the same feature.
- **Partial**: a 1.0 demo shows the core feature; the note says what it leaves out (often only the 0.6 dataset).
- **No demo**: the feature exists in 1.0, but no 1.0 demo shows it.
- **Missing**: the feature is not in 1.0 and `FEATURE_PARITY.md` does not list it as Not planned.
- **Dropped**: `FEATURE_PARITY.md` marks the feature Not planned.

## Volumes

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| basic.multiplanar | Ported | vox.basic | |
| view *(unlinked)* | Ported | vox.basic | |
| clone.multiplanar *(unlinked)* | Dropped | | `cloneVolume()` not planned |
| test_images | Partial | vox.basic, docs:loading | NRRD, FIB and CACTUS samples not shown |
| complex | Missing | | `complex.nii.gz` throws "Unsupported datatype: 32"; only MRSI complex volumes load |
| fixedsize | No demo | | Fixed-size canvas |
| afni | Partial | vox.modulate.afni | HEAD/BRIK loads; 4D AFNI with graph not shown |
| dsistudio | No demo | | `.fib` loads (FA plus V1 from `index0`) |
| shear | Ported | vox.alignment | |
| worldspace | Ported | vox.alignment | `sliceAlignment` |
| worldspace2 | Ported | vox.alignment, tract.oblique | |
| overlay.multiplanar *(unlinked)* | Ported | vox.stats | |
| overlay.3d *(unlinked)* | Ported | vox.stats | |
| alphathreshold | Ported | vox.stats | outline width, negative colormap |
| additive.voxels | Ported | vox.stats-multi | `setAdditiveBlend` became `volumeOverlayColorBlend` |
| mask | Ported | vox.mask | |
| segment | Partial | vox.tissues | tissue overlays; PVE segmentation file not shown |
| colormaps | Ported | docs:colormaps, vox.basic, web.extras | |
| timeseries | Ported | vox.4d | |
| timeseries2 | Partial | vox.4d | one series; multi-series `loadImages` page not shown |
| torso | Ported | vox.torso | |
| hero | Ported | layout | `heroFraction`, `heroSliceType` |
| layout | Ported | layout | |
| mosaics | Ported | layout, docs:layout | `mosaicString` |
| mosaics2 | Ported | layout | |
| orientation.all.markers | Dropped | | not planned |
| ome-zarr | Ported | demo-ext-tile/ome.zarr | |
| vox.tradeoffs | Partial | vox.interp, benchmark | |

## Atlases

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| atlas | Ported | vox.atlas.stat, docs:atlases | AAL |
| atlas.bigbrain | Ported | vox.atlas.bigbrain | |
| atlas.cerebellum | Ported | vox.paqd | same files |
| atlas.thalamus | Partial | vox.paqd | PAQD shown; thalamus dataset not |
| atlas.prob.julich | Partial | vox.paqd | probabilistic atlas shown; Julich dataset not |
| atlas.allen | Partial | vox.atlas.stat | label atlas shown; Allen human dataset not |
| atlas.cit168 | Partial | vox.atlas.stat | CIT168 volume + mesh not shown |
| atlas.julich | Partial | vox.atlas.stat | Julich dataset not shown |
| atlas.mgz | Partial | vox.atlas.stat | MGZ label atlas not shown |
| atlas.pd25 | Partial | vox.atlas.stat | PD25 dataset not shown |
| atlas.sparse | Partial | vox.atlas.stat | sparse label IDs not shown |

## Modulation and gradients

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| modulate | Ported | vox.modulate | |
| modulateAfni | Ported | vox.modulate.afni | |
| modulateAfniDTI | Ported | vox.modulate.afni | |
| modulateScalar | Ported | vox.modulate.scalar | |
| modulateDSI | No demo | | `.fib` V1 reaches `volume.v1`, the modulation path |
| modulateTrix | No demo | | `fa.mif` and 3-frame `v1.mif` load; same V1 path as vox.modulate |
| gradient.opacity | Ported | vox.gradopacity | |
| gradient.order | Ported | vox.blobgrad, vox.gradopacity | |
| gradient.custom | Dropped | | custom gradient texture not planned |
| shiny.volumes | Ported | vox.matcap, rendermode | |

## Clip planes

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| clipplanes | Ported | vox.clip, freesurfer.clip | |
| clipplanes2 | Partial | vox.clip, allen.imsc | `setClipVolume` box shown only in allen.imsc |
| clipplanesmulti | Ported | vox.clip, vox.stats | |

## Drawing and image processing

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| draw2 | Ported | vox.draw | |
| draw.ui | Partial | vox.draw, demo-ext-drawing | GrowCut dropped |
| magic_wand | Ported | demo-ext-drawing/magic-wand, vox.draw | |
| cactus | Partial | vox.draw, demo-ext-image-processing | Otsu/removeHaze moved to the extension; GrowCut dropped |
| freesurfer | Partial | freesurfer.clip, vox.draw | |
| denoise | Partial | demo-ext-image-processing | Otsu shown; precomputed denoise not |
| clusterize | Ported | demo-ext-image-processing | `createConnectedLabelImage` |
| label_clusters | Ported | demo-ext-image-processing | |
| conform | Partial | demo-ext-image-processing | conform shown; `createNiftiArray` round trip not |
| niimath.command *(unlinked)* | Ported | docs:niimath, demo-ext-fullstack | |
| manual.registration | Ported | vox.affine, transform | |
| slab_selection | No demo | | drag-box slab selection |
| angle | Ported | annotations, vox.gestures | `measureAngle` |

## Meshes

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| meshes | Partial | mesh.basic | X3D, PLY, OBJ, GIfTI samples not shown |
| x3d *(unlinked)* | No demo | | X3D supported |
| brainvoyager | No demo | | SRF mesh and 4-map SMP layer load |
| mesh.layers | Ported | mesh.layers | |
| mesh.stats | Ported | mesh.layers | |
| mesh.loader | Partial | mesh.layers | dynamic layer loading UI not shown |
| additive.mesh | Partial | mesh.layers | layer `isAdditiveBlend` exists, not shown |
| additive.mesh.negative | Partial | mesh.layers | `colormapNegative` shown |
| colormaps.mesh | Ported | mesh.layers | |
| mesh.matcap | Ported | mesh.basic, rendermode | |
| mesh.curv | Partial | mesh.layers | CIfTI dscalar layer dropped |
| mesh.4D | No demo | | 4D GIfTI layer loads (2 frames); `setMeshLayerFrame4D` |
| cifti.4D | Dropped | | CIfTI-2 not planned |
| mesh.atlas | Partial | mesh.atlas | decimation and custom mesh shader dropped |
| mesh.atlas.gii | Partial | mesh.atlas | `.annot` and GIfTI label layers load with labels; not shown |
| mesh.atlas.julich | Partial | mesh.atlas | |
| mesh.atlas.mgh | Partial | mesh.atlas | |
| mesh.atlas.onavg | Partial | mesh.atlas | |
| mesh.atlas.suit | Partial | mesh.atlas | SUIT flatmap not shown |
| mesh.layer.voxel | Missing | | a NIfTI layer is read as one value per vertex, not sampled at vertex positions (warns on count mismatch) |
| mesh.create | Partial | mesh.basic | `saveMesh` shown; `createMesh` and File loading not |
| mesh.tradeoffs | Partial | benchmark | |
| mosaics.mesh | Partial | layout | mesh mosaics not shown |
| mosaics2.mesh | Partial | layout | mesh mosaics not shown |

## Tracts and connectomes

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| tracts | Ported | tract, docs:tracts | |
| tracts2 | Ported | tract.trk | |
| tracts.dsi | Ported | tract.dsi | |
| tracts.mrtrix | Ported | tract.tsf | |
| tracts.atlas | Ported | tract.groups | |
| tracts.dpg | Ported | tract.groups | |
| tracts.stroke | Ported | tract.groups | |
| tracts.group | Partial | tract.groups | AFQ dataset not shown |
| tracts.cylinder | Ported | tract | cylinders are 1.0's default tract geometry (`fiberRadius`) |
| tracts.layer.voxel | Missing | | a NIfTI tract layer is silently ignored; tract layers take TSF/TXT only |
| connectome | Ported | connectome | FreeSurfer control points not shown |
| connectome.api | Ported | connectome | |
| pointset | No demo | | FreeSurfer pointset loads via `loadMeshes` |

## Documents, saving, labels

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| document.load | Ported | document.copy, annotations, allen.ccf | |
| document.3d | Partial | dev, document.copy | |
| document.atlas | Partial | allen.ccf | |
| document.meshes | Partial | document.copy | |
| document.meshes.debug *(unlinked)* | No demo | | debug page |
| document.drawing | Partial | vox.draw | drawing saved inside a document not shown |
| document.customdata | Missing | | no free-form custom data field in 1.0 documents |
| save.html | Ported | demo-ext-save-html | |
| save.custom.html | Partial | demo-ext-save-html | custom generated JS not shown |
| labels | Partial | demo-mcp | `addLabel` replaced by uikit `UIKitPointLabelOverlay`; no standalone demo |
| labels.anchored | Partial | demo-mcp | as above |
| labels.connectomes | Partial | connectome | node labels; saveHTML not shown |

## Layout, sync, interaction, fonts

| 0.6 demo | Status | 1.0 counterpart | Notes |
|---|---|---|---|
| bounds | Ported | bounds | |
| bounds.customlayout | Ported | layout.custom, bounds | |
| bounds.dragcallback | Ported | bounds, vox.events | |
| bounds.grid | Partial | bounds, sync | 25-instance grid not shown |
| dragCallback | Ported | vox.events | |
| sync.bidirectional | Ported | sync | |
| sync.mesh | Ported | sync | |
| mouse_event_config *(unlinked)* | Dropped | vox.gestures | `setMouseEventConfig` retired for drag-mode properties |
| ui | Ported | dev, vox.basic | |
| scripts | No demo | | script automation (closest: animate, demo-mcp) |
| selectfont | Ported | font, web.extras | |
| nonlatin | Partial | font | non-Latin glyph sample not shown |
| web.extras | Ported | web.extras | |

## 1.0 demos with no 0.6 counterpart

cinematic, rendermode, vox.interp, vox.blobgrad, vox.gradopacity.explode, vox.draw.explode, vox.block.pick, vox.tiled, vox.worker, vox.window, vox.reorder, vox.events, vox.gestures, vox.ct, vox.tissues, vox.thumbnail, transform, annotations, animate, live.data, legend, document.copy, freesurfer.crosscut.oblique, tract.oblique, allen.ccf, allen.imsc, ome.tiff, slides, slide3d, svs, mrsi, physio, physio.bold, perf.min, perf.interaction, benchmark, vox.min.webgpu, vox.min.webgl2; apps: dandi-demo, demo-ext-tile, demo-uikit, iiif-volumetric-demo, demo-mcp, demo-nv-web-component.
