## 1.0.0-rc.268 (2026-12-30)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.267 (2026-12-29)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.266 (2026-12-28)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.265 (2026-12-26)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.264 (2026-12-24)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.263 (2026-12-24)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.262 (2026-12-24)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.261 (2026-12-24)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.260 (2026-12-23)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.259 (2026-12-18)

### Features

- **uikit:** draw the bucket tool as a tipped pail pouring ink ([f0efc8ec1](https://github.com/niivue/mono/commit/f0efc8ec1))
- **uikit:** add a paint bucket tool look; offer Fill in the palette demo ([e132f175b](https://github.com/niivue/mono/commit/e132f175b))

### Fixes

- **uikit:** keep the bucket puddle inside its slot and give the pail a full base border ([932d115fb](https://github.com/niivue/mono/commit/932d115fb))
- **demo-uikit:** clearer Fill hint; keep a drawTool set since mount ([85b2a9143](https://github.com/niivue/mono/commit/85b2a9143))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.258 (2026-12-16)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.257 (2026-12-16)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.256 (2026-12-15)

### Features

- **annotation:** bezier pen tool ([135785e36](https://github.com/niivue/mono/commit/135785e36))

### Fixes

- **annotation:** pen audit fixes ([4e8118eda](https://github.com/niivue/mono/commit/4e8118eda))
- **annotation:** pen review fixes ([d562dea8a](https://github.com/niivue/mono/commit/d562dea8a))
- **uikit:** split any palette section too wide for its row ([0bdafdbdc](https://github.com/niivue/mono/commit/0bdafdbdc))
- **uikit:** wrap a tool row too wide for the palette ([459468db8](https://github.com/niivue/mono/commit/459468db8))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.255 (2026-12-14)

This was a version bump only for uikit to align it with other projects, there were no code changes.

## 1.0.0-rc.254 (2026-12-09)

### Features

- close out Neuroglancer Precomputed support ([1f33076f](https://github.com/niivue/mono/commit/1f33076f))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.253 (2026-12-05)

### Fixes

- cumulative audit of #931, #932, #933, #936 ([#931](https://github.com/niivue/mono/issues/931), [#932](https://github.com/niivue/mono/issues/932), [#933](https://github.com/niivue/mono/issues/933), [#936](https://github.com/niivue/mono/issues/936))

### Thank You

- neurolabusc

## 1.0.0-rc.252 (2026-12-05)

### Fixes

- **uikit:** track GL texture liveness by context epoch, not isTexture ([49567213](https://github.com/niivue/mono/commit/49567213))
- **uikit:** GL image and lens overlays draw again after a context restore ([8413fd6f](https://github.com/niivue/mono/commit/8413fd6f))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.251 (2026-12-03)

### Features

- **uikit:** UIKitTextLabelOverlay in @niivue/uikit/controls ([#924](https://github.com/niivue/mono/issues/924))

### Fixes

- **uikit:** shared GPU resource lifecycle ([80c9ab83](https://github.com/niivue/mono/commit/80c9ab83))
- **uikit:** share font atlas textures per context; empty-id label is not held ([0e7ddb44](https://github.com/niivue/mono/commit/0e7ddb44))
- no hover redraw for text labels; text handle visibility checked on hit ([e39aa680](https://github.com/niivue/mono/commit/e39aa680))
- text label audit fixes and reuse ([97beef54](https://github.com/niivue/mono/commit/97beef54))
- **uikit:** a text label's own style overrides the overlay's ([14127526](https://github.com/niivue/mono/commit/14127526))
- **uikit:** setLabels restacks labels to the given order ([2c1778ab](https://github.com/niivue/mono/commit/2c1778ab))

### Performance

- **uikit:** share programs, pipelines and the default font atlas per context ([24938139](https://github.com/niivue/mono/commit/24938139))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.250 (2026-12-03)

### Features

- **uikit:** text labels on any canvas; niivue text annotations use them ([a3e31f9d](https://github.com/niivue/mono/commit/a3e31f9d))
- **niivue:** text annotation tool ([d1125067](https://github.com/niivue/mono/commit/d1125067))

### Fixes

- **uikit:** drop the unused style field from TextLabelSpec ([#930](https://github.com/niivue/mono/issues/930))
- **niivue:** text annotation review fixes; move the standalone label overlay out ([#924](https://github.com/niivue/mono/issues/924))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.249 (2026-12-02)

### Fixes

- **uikit:** one-copy text outlines; inset text quads half a texel ([a24d4f1d](https://github.com/niivue/mono/commit/a24d4f1d))

### Thank You

- neurolabusc

## 1.0.0-rc.248 (2026-11-30)

### Features

- **uikit:** wide-range Ubuntu atlas and one-copy text outlines ([36ceb535](https://github.com/niivue/mono/commit/36ceb535))

### Fixes

- **uikit:** rebuild the Ubuntu atlas at 40 px with a 0.4 em range ([cf8f3a34](https://github.com/niivue/mono/commit/cf8f3a34))
- **uikit:** pick an outline by the smallest glyph's scale ([854160dc](https://github.com/niivue/mono/commit/854160dc))

### Thank You

- neurolabusc

## 1.0.0-rc.247 (2026-11-30)

### Features

- rulerLabelStyle 'along' and rulerFontSize for measurement rulers ([db669e37](https://github.com/niivue/mono/commit/db669e37))
- **niivue:** rulerTickWidth, rulerTickLength and rulerTickGap ruler settings ([b7d28e19](https://github.com/niivue/mono/commit/b7d28e19))

### Fixes

- **niivue:** size ruler text in pixels and share uikit's ruler text ([bc93e22d](https://github.com/niivue/mono/commit/bc93e22d))
- **uikit:** even text outlines that keep the fill's alpha, laid out once ([24031933](https://github.com/niivue/mono/commit/24031933))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.246 (2026-11-30)

### Refactors

- ⚠️  **uikit:** remove the terminated-line API ([000c3a1e](https://github.com/niivue/mono/commit/000c3a1e))
- ⚠️  one text renderer, uikit's, for core labels and uikit text ([877e31cf](https://github.com/niivue/mono/commit/877e31cf))

### Breaking Changes

- **uikit:** remove the terminated-line API  ([000c3a1e](https://github.com/niivue/mono/commit/000c3a1e))
- one text renderer, uikit's, for core labels and uikit text  ([877e31cf](https://github.com/niivue/mono/commit/877e31cf))

### Thank You

- neurolabusc

## 1.0.0-rc.245 (2026-11-30)

### Features

- **uikit:** UIKitCanvasHost runs uikit on a bare WebGL2 or WebGPU canvas ([81e8788b](https://github.com/niivue/mono/commit/81e8788b))
- µ ° ± ² ³ in the bundled font; unit labels read µm, mm², µm² ([aa1053a8](https://github.com/niivue/mono/commit/aa1053a8))

### Fixes

- **uikit:** check:standalone passes in a coloured terminal ([d7c1b5f9](https://github.com/niivue/mono/commit/d7c1b5f9))
- **uikit:** UIKitCanvasHost gives overlays and the clear the whole canvas ([3c4838da](https://github.com/niivue/mono/commit/3c4838da))
- **uikit:** import uikit's own overlay frame type where core's was renamed ([5b19c884](https://github.com/niivue/mono/commit/5b19c884))

### Refactors

- ⚠️  NiiVue's uikit widgets move into @niivue/niivue/uikit; uikit drops niivue ([2f1650c3](https://github.com/niivue/mono/commit/2f1650c3))
- ⚠️  **uikit:** stand alone, with root, controls and niivue entries ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- ⚠️  core draws annotations; one annotation event; drop annotationMergesOverlaps ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Breaking Changes

- NiiVue's uikit widgets move into @niivue/niivue/uikit; uikit drops niivue  ([2f1650c3](https://github.com/niivue/mono/commit/2f1650c3))
  import the slide helpers, UIKitSlideMinimapOverlay,
  UIKitDrawingSlices and UIKitSubvolumeSelector from '@niivue/niivue/uikit'
  (was '@niivue/uikit/niivue'). The uikit demo pages are at /demo-uikit/.
- **uikit:** stand alone, with root, controls and niivue entries  ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- core draws annotations; one annotation event; drop annotationMergesOverlaps  ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Thank You

- neurolabusc

## 1.0.0-rc.244 (2026-11-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.241

## 1.0.0-rc.243 (2026-11-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.240

## 1.0.0-rc.242 (2026-11-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.239

## 1.0.0-rc.241 (2026-11-23)

### Fixes

- **niivue,uikit:** draw superscript digits missing from the font atlas ([e453e99a](https://github.com/niivue/mono/commit/e453e99a))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.238

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.240 (2026-11-23)

### Fixes

- **uikit:** cap the lens scene copy at the canvas, still grow-only ([cc00989e](https://github.com/niivue/mono/commit/cc00989e))
- **nv-ohif:** #881 review follow-ups for AdvancedMagnify glasses ([#881](https://github.com/niivue/mono/issues/881))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.239 (2026-11-23)

### Features

- **uikit:** shape keys and a redo icon for the tool palette ([b7962a3d](https://github.com/niivue/mono/commit/b7962a3d))

### Fixes

- **uikit:** draw the ellipse key as an ellipse, not a capsule ([dd13f75f](https://github.com/niivue/mono/commit/dd13f75f))
- **uikit:** keys keep their hit box in the tray; contrast on translucent ink ([ba2587af](https://github.com/niivue/mono/commit/ba2587af))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.238 (2026-11-23)

### Fixes

- **nv-ohif,uikit:** magnifier audit P3s ([b0cbdafe](https://github.com/niivue/mono/commit/b0cbdafe))
- **nv-ohif,uikit:** WebGL lenses share one frame copy; touch gestures stay whole for core ([784d77b9](https://github.com/niivue/mono/commit/784d77b9))

### Thank You

- neurolabusc

## 1.0.0-rc.237 (2026-11-23)

### Features

- **uikit:** drop the radial menu; palette keyboard, scaled offsets, demo ([df7ccdb6](https://github.com/niivue/mono/commit/df7ccdb6))
- **uikit:** tool palette overlay ([3b52c8dd](https://github.com/niivue/mono/commit/3b52c8dd))
- **uikit:** radial menu overlay ([d9e65c57](https://github.com/niivue/mono/commit/d9e65c57))

### Fixes

- **uikit:** tool palette audit fixes ([655396a3](https://github.com/niivue/mono/commit/655396a3))
- **uikit:** keep the tool palette within maxWidth when tools must wrap ([c3c77353](https://github.com/niivue/mono/commit/c3c77353))
- **uikit:** drop the palette highlight from an action an update disabled ([8adfa495](https://github.com/niivue/mono/commit/8adfa495))
- **uikit:** keep the palette highlight on its item across update() ([e16e7ce9](https://github.com/niivue/mono/commit/e16e7ce9))
- **uikit:** never choose a palette action an update disabled ([8d180e3b](https://github.com/niivue/mono/commit/8d180e3b))
- **uikit:** radial menu and tool palette review fixes ([7a4eb8cf](https://github.com/niivue/mono/commit/7a4eb8cf))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.236 (2026-11-22)

### Features

- **niivue,uikit:** report the changed voxel box on drawingChanged ([17cc184e](https://github.com/niivue/mono/commit/17cc184e))

### Fixes

- **niivue:** widen the change box when non-overwrite undo prep restores voxels ([1d4dbf31](https://github.com/niivue/mono/commit/1d4dbf31))
- **uikit:** reserve slider height for value marks ([a3426065](https://github.com/niivue/mono/commit/a3426065))
- **uikit:** recount drawing slices on any dims change; one bit per voxel ([#879](https://github.com/niivue/mono/issues/879))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.237

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.235 (2026-11-22)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.236

## 1.0.0-rc.234 (2026-11-21)

### Fixes

- **demos:** ordered subvolume Clear; slides undo matches edits by seq ([90b6e476](https://github.com/niivue/mono/commit/90b6e476))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.235

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.233 (2026-11-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.234

## 1.0.0-rc.232 (2026-11-20)

### Fixes

- **uikit:** subvolume demo, attach the selector after the buttons exist ([f068a4a6](https://github.com/niivue/mono/commit/f068a4a6))
- **uikit:** subvolume demo, a corner picked before the font loads ([f69c85b1](https://github.com/niivue/mono/commit/f69c85b1))
- Codex 870-r1, stale Save and evicted slide undo steps ([ae4a6855](https://github.com/niivue/mono/commit/ae4a6855))
- review follow-ups 1118 (undo discard window, cinematic samplers, demos) ([#861](https://github.com/niivue/mono/issues/861), [#853](https://github.com/niivue/mono/issues/853), [#865](https://github.com/niivue/mono/issues/865), [#862](https://github.com/niivue/mono/issues/862))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.233

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.231 (2026-11-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.232

## 1.0.0-rc.230 (2026-11-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.231

## 1.0.0-rc.229 (2026-11-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.230

## 1.0.0-rc.228 (2026-11-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.229

## 1.0.0-rc.227 (2026-11-18)

### Features

- **uikit:** Save button in the sub-volume demo ([60f2aaaa](https://github.com/niivue/mono/commit/60f2aaaa))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.228

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.226 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.227

## 1.0.0-rc.225 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.226

## 1.0.0-rc.224 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.225

## 1.0.0-rc.223 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.224

## 1.0.0-rc.222 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.223

## 1.0.0-rc.221 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.222

## 1.0.0-rc.220 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.221

## 1.0.0-rc.219 (2026-11-17)

### Features

- **uikit:** touch drags and pinch-zooms the magnifier, a tap exits; wheel zooms ([cd11ca79](https://github.com/niivue/mono/commit/cd11ca79))
- **uikit:** a press exits the magnifier and never reaches the scene ([51ae7ce9](https://github.com/niivue/mono/commit/51ae7ce9))

### Fixes

- **uikit:** magnifier leaves sibling, dblclick and wheel-unit input correct ([e963e47b](https://github.com/niivue/mono/commit/e963e47b))
- **uikit:** end the magnifier's press swallow only once every swallowed pointer is up ([a759053a](https://github.com/niivue/mono/commit/a759053a))
- **uikit:** swallow a swallowed pointer's moves during the exiting gesture ([c79aa6a9](https://github.com/niivue/mono/commit/c79aa6a9))
- **uikit:** a touch drag seen only at release does not exit the magnifier ([14a3f105](https://github.com/niivue/mono/commit/14a3f105))
- **uikit:** the magnifier's exiting click never starts a scene dblclick ([518bcb31](https://github.com/niivue/mono/commit/518bcb31))
- **uikit:** a held touch's click stays with the magnifier ([#841](https://github.com/niivue/mono/issues/841))
- **uikit:** end the magnifier swallow on an off-canvas release ([#841](https://github.com/niivue/mono/issues/841))
- **uikit:** a magnifier-exiting press released off the canvas ends its swallow ([#841](https://github.com/niivue/mono/issues/841))
- **uikit:** swallow every touch pressed during the press that exits the magnifier ([#841](https://github.com/niivue/mono/issues/841))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.218 (2026-11-17)

### Fixes

- sample the displayed 4D frame in 3D strokes; exclusive tile seam in sliceAxisAt ([f85b3e07](https://github.com/niivue/mono/commit/f85b3e07))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.220

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.217 (2026-11-17)

### Features

- **uikit:** set a one-slice sub-volume's depth from another slice view ([c19f6764](https://github.com/niivue/mono/commit/c19f6764))
- **uikit:** selection steps on the sub-volume demo's empty copy pane ([bd3c0dd9](https://github.com/niivue/mono/commit/bd3c0dd9))
- **uikit:** a 3D sub-volume corner over empty space takes the first corner's depth ([ee9b442c](https://github.com/niivue/mono/commit/ee9b442c))
- **uikit:** a Clear button on the sub-volume demo's copy pane ([5ebce3fd](https://github.com/niivue/mono/commit/5ebce3fd))
- **uikit:** outline the sub-volume box on the 2D slices that cut it ([9e45b43c](https://github.com/niivue/mono/commit/9e45b43c))
- **uikit:** outline the sub-volume box while picking its second corner ([4bfc9f5c](https://github.com/niivue/mono/commit/4bfc9f5c))
- **uikit:** right-click sub-volume selector ([b02264ce](https://github.com/niivue/mono/commit/b02264ce))

### Fixes

- **niivue,uikit:** native-stride depth picks at the shown frame; drop stale picks on reset ([df2f18b7](https://github.com/niivue/mono/commit/df2f18b7))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.219

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.216 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.218

## 1.0.0-rc.215 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.217

## 1.0.0-rc.214 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.216

## 1.0.0-rc.213 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.215

## 1.0.0-rc.212 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.214

## 1.0.0-rc.211 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.213

## 1.0.0-rc.210 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.212

## 1.0.0-rc.209 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.211

## 1.0.0-rc.208 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.210

## 1.0.0-rc.207 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.209

## 1.0.0-rc.206 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.208

## 1.0.0-rc.205 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.207

## 1.0.0-rc.204 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.206

## 1.0.0-rc.203 (2026-11-15)

### Features

- **uikit:** calipers, tiles and slide demo polish ([a6e52e26](https://github.com/niivue/mono/commit/a6e52e26))

### Fixes

- **niivue:** redraw crosshair arms the volume render hides faintly ([3272f10f](https://github.com/niivue/mono/commit/3272f10f))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.205

### Thank You

- neurolabusc

## 1.0.0-rc.202 (2026-11-14)

### Features

- **uikit:** volume demo view selector ([9b79c2cd](https://github.com/niivue/mono/commit/9b79c2cd))
- **uikit:** magnifier toggle on the 3D slide demo ([cae1f5e2](https://github.com/niivue/mono/commit/cae1f5e2))
- **uikit:** magnifier overlay widget ([db8d16ef](https://github.com/niivue/mono/commit/db8d16ef))

### Fixes

- **uikit:** WebGL2 magnifier keeps the blit rectangle under MSAA ([cd01f87b](https://github.com/niivue/mono/commit/cd01f87b))
- **uikit:** magnifier watches moves without joining a control layer ([14e56a6b](https://github.com/niivue/mono/commit/14e56a6b))
- **uikit:** magnifier keeps the scene's alpha ([9cfa2d07](https://github.com/niivue/mono/commit/9cfa2d07))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.204

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.201 (2026-11-14)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.203

## 1.0.0-rc.200 (2026-11-14)

### Features

- **pages:** publish the UIKit demo pages and list them in the gallery ([3811aa12](https://github.com/niivue/mono/commit/3811aa12))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.202

### Thank You

- neurolabusc

## 1.0.0-rc.199 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.201

## 1.0.0-rc.198 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.200

## 1.0.0-rc.197 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.199

## 1.0.0-rc.196 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.198

## 1.0.0-rc.195 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.197

## 1.0.0-rc.194 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.196

## 1.0.0-rc.193 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.195

## 1.0.0-rc.192 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.194

## 1.0.0-rc.191 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.193

## 1.0.0-rc.190 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.192

## 1.0.0-rc.189 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.191

## 1.0.0-rc.188 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.190

## 1.0.0-rc.187 (2026-11-13)

### Refactors

- ⚠️  **uikit:** make the slide minimap model package-private ([c7450f5d](https://github.com/niivue/mono/commit/c7450f5d))

### Breaking Changes

- **uikit:** make the slide minimap model package-private  ([c7450f5d](https://github.com/niivue/mono/commit/c7450f5d))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.189

### Thank You

- neurolabusc

## 1.0.0-rc.186 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.188

## 1.0.0-rc.185 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.187

## 1.0.0-rc.184 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.186

## 1.0.0-rc.183 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.185

## 1.0.0-rc.182 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.184

## 1.0.0-rc.181 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.183

## 1.0.0-rc.180 (2026-11-12)

### Features

- slide viewer shell (createSlideView) for every NVSlide consumer ([7c86bb87](https://github.com/niivue/mono/commit/7c86bb87))

### Fixes

- **niivue, uikit:** PR 744 review round 3 ([f6ffd355](https://github.com/niivue/mono/commit/f6ffd355))
- **niivue, uikit:** PR 744 review findings ([48c0805f](https://github.com/niivue/mono/commit/48c0805f))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.182

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.179 (2026-11-12)

### Features

- **niivue, nv-ext-tile:** tiled-image P0 foundation (split, shared helpers, contracts, baseline) ([7d843ee1](https://github.com/niivue/mono/commit/7d843ee1))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.181

### Thank You

- neurolabusc

## 1.0.0-rc.178 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.180

## 1.0.0-rc.177 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.179

## 1.0.0-rc.176 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.178

## 1.0.0-rc.175 (2026-11-12)

### Features

- **niivue:** GPU window/colormap for scalar slide tiles ([#159](https://github.com/niivue/mono/pull/159))

### Fixes

- **uikit:** draw the slide minimap on SwiftShader WebGPU ([e0bee49b](https://github.com/niivue/mono/commit/e0bee49b))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.177

### Thank You

- neurolabusc

## 1.0.0-rc.174 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.176

## 1.0.0-rc.173 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.175

## 1.0.0-rc.172 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.174

## 1.0.0-rc.171 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.173

## 1.0.0-rc.170 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.172

## 1.0.0-rc.169 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.171

## 1.0.0-rc.168 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.170

## 1.0.0-rc.167 (2026-11-11)

### Fixes

- **uikit:** snap minimap thumbnail tiles to whole pixels ([50c9669d](https://github.com/niivue/mono/commit/50c9669d))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.169

### Thank You

- neurolabusc

## 1.0.0-rc.166 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.168

## 1.0.0-rc.165 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.167

## 1.0.0-rc.164 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.166

## 1.0.0-rc.163 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.165

## 1.0.0-rc.162 (2026-11-11)

### Features

- **uikit:** slide minimap widget for NVSlide ([3960f0cc](https://github.com/niivue/mono/commit/3960f0cc))

### Fixes

- **uikit:** redraw minimap tiles re-rendered by setChannel ([e8e60d43](https://github.com/niivue/mono/commit/e8e60d43))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.164

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.161 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.163

## 1.0.0-rc.160 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.162

## 1.0.0-rc.159 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.161

## 1.0.0-rc.158 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.160

## 1.0.0-rc.157 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.159

## 1.0.0-rc.156 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.158

## 1.0.0-rc.155 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.157

## 1.0.0-rc.154 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.156

## 1.0.0-rc.153 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.155

## 1.0.0-rc.152 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.154

## 1.0.0-rc.151 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.153

## 1.0.0-rc.150 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.152

## 1.0.0-rc.149 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.151

## 1.0.0-rc.148 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.150

## 1.0.0-rc.147 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.149

## 1.0.0-rc.146 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.148

## 1.0.0-rc.145 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.147

## 1.0.0-rc.144 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.146

## 1.0.0-rc.143 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.145

## 1.0.0-rc.142 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.144

## 1.0.0-rc.141 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.143

## 1.0.0-rc.140 (2026-11-10)

### Features

- **demos:** backend, anti-aliasing, interpolation and Retina controls on slide demos ([ad000b06](https://github.com/niivue/mono/commit/ad000b06))

### Fixes

- **demos:** a rejected WebGPU request falls back to WebGL2 ([919c3558](https://github.com/niivue/mono/commit/919c3558))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.139 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.142

## 1.0.0-rc.138 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.141

## 1.0.0-rc.137 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.140

## 1.0.0-rc.136 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.139

## 1.0.0-rc.135 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.138

## 1.0.0-rc.134 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.137

## 1.0.0-rc.133 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.136

## 1.0.0-rc.132 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.135

## 1.0.0-rc.131 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.134

## 1.0.0-rc.130 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.133

## 1.0.0-rc.129 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.132

## 1.0.0-rc.128 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.131

## 1.0.0-rc.127 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.130

## 1.0.0-rc.126 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.129

## 1.0.0-rc.125 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.128

## 1.0.0-rc.124 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.127

## 1.0.0-rc.123 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.126

## 1.0.0-rc.122 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.125

## 1.0.0-rc.121 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.124

## 1.0.0-rc.120 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.123

## 1.0.0-rc.119 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.122

## 1.0.0-rc.118 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.121

## 1.0.0-rc.117 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.120

## 1.0.0-rc.116 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.119

## 1.0.0-rc.115 (2026-11-08)

### Fixes

- **uikit:** load the default font without fetching a data: URL ([bc2e4a1e](https://github.com/niivue/mono/commit/bc2e4a1e))

### Thank You

- neurolabusc

## 1.0.0-rc.114 (2026-11-08)

### Fixes

- **uikit:** run the dev server under Bun ([3c2f09a6](https://github.com/niivue/mono/commit/3c2f09a6))

### Thank You

- neurolabusc

## 1.0.0-rc.113 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.118

## 1.0.0-rc.112 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.117

## 1.0.0-rc.111 (2026-11-07)

### Fixes

- **niivue,uikit:** ruler majors every fifth drawn tick under decimation ([c6a0cb48](https://github.com/niivue/mono/commit/c6a0cb48))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.116

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.110 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.115

## 1.0.0-rc.109 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.114

## 1.0.0-rc.108 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.113

## 1.0.0-rc.107 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.112

## 1.0.0-rc.106 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.111

## 1.0.0-rc.105 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.110

## 1.0.0-rc.104 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.109

## 1.0.0-rc.103 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.108

## 1.0.0-rc.102 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.107

## 1.0.0-rc.101 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.106

## 1.0.0-rc.100 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.105

## 1.0.0-rc.99 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.104

## 1.0.0-rc.98 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.103

## 1.0.0-rc.97 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.102

## 1.0.0-rc.96 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.101

## 1.0.0-rc.95 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.100

## 1.0.0-rc.94 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.99

## 1.0.0-rc.93 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.98

## 1.0.0-rc.92 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.97

## 1.0.0-rc.91 (2026-11-06)

### Fixes

- **nv-ohif:** declare @niivue/niivue peer as a range ([#106](https://github.com/niivue/mono/issues/106))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.96

### Thank You

- neurolabusc

## 1.0.0-rc.90 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.95

## 1.0.0-rc.89 (2026-11-06)

### Fixes

- report micrometer voxel volumes in mm3 and thin ruler ticks in 1/2/5 steps ([532fb356](https://github.com/niivue/mono/commit/532fb356))
- **niivue:** read the world unit from xyzt_units for ruler and labels ([#202](https://github.com/niivue/mono/issues/202))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.94

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.88 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.93

## 1.0.0-rc.87 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.92

## 1.0.0-rc.86 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.91

## 1.0.0-rc.85 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.90

## 1.0.0-rc.84 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.89

## 1.0.0-rc.83 (2026-11-05)

### Fixes

- **uikit:** zero rect and GL line slots before packing a record ([d844633c](https://github.com/niivue/mono/commit/d844633c))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.82 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.88

## 1.0.0-rc.81 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.87

## 1.0.0-rc.80 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.86

## 1.0.0-rc.79 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.85

## 1.0.0-rc.78 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.84

## 1.0.0-rc.77 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.83

## 1.0.0-rc.76 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.82

## 1.0.0-rc.75 (2026-11-03)

### Fixes

- **uikit:** keep caret affinity across a position-only text-area patch ([ca47e206](https://github.com/niivue/mono/commit/ca47e206))
- **uikit:** a rejected key or empty paste keeps caret affinity ([#522](https://github.com/niivue/mono/issues/522))
- **uikit:** keep the text area caret on a soft row end ([#266](https://github.com/niivue/mono/issues/266))
- **uikit:** edit text by grapheme cluster ([#268](https://github.com/niivue/mono/issues/268))

### Performance

- **uikit:** segment once per wrap, not once per row ([#521](https://github.com/niivue/mono/issues/521))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.74 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.81

## 1.0.0-rc.73 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.80

## 1.0.0-rc.72 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.79

## 1.0.0-rc.71 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.78

## 1.0.0-rc.70 (2026-11-03)

### Features

- **uikit:** clipboard copy, cut and paste in number inputs ([#264](https://github.com/niivue/mono/issues/264))

### Fixes

- **uikit:** ignore a non-number or empty paste instead of filtering it ([7ac117d5](https://github.com/niivue/mono/commit/7ac117d5))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.69 (2026-11-03)

### Fixes

- **uikit:** zero each line slot before writing a short record ([1a203e84](https://github.com/niivue/mono/commit/1a203e84))

### Performance

- **uikit:** reuse staging arrays in the WebGPU line and text renderers ([#123](https://github.com/niivue/mono/issues/123))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.68 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.77

## 1.0.0-rc.67 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.76

## 1.0.0-rc.66 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.75

## 1.0.0-rc.65 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.74

## 1.0.0-rc.64 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.73

## 1.0.0-rc.63 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.72

## 1.0.0-rc.62 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.71

## 1.0.0-rc.61 (2026-11-02)

### Features

- **niivue:** layoutInset; demo toolbars, uikit pages and local site fixes ([#488](https://github.com/niivue/mono/issues/488))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.70

### Thank You

- neurolabusc

## 1.0.0-rc.60 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.69

## 1.0.0-rc.59 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.68

## 1.0.0-rc.58 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.67

## 1.0.0-rc.57 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.66

## 1.0.0-rc.56 (2026-11-02)

### Fixes

- **niivue:** annotation screen shapes and stats cover every polygon ([#115](https://github.com/niivue/mono/issues/115))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.65

### Thank You

- neurolabusc

## 1.0.0-rc.55 (2026-11-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.64

## 1.0.0-rc.54 (2026-11-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.63

## 1.0.0-rc.53 (2026-10-31)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.62

## 1.0.0-rc.52 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.61

## 1.0.0-rc.51 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.60

## 1.0.0-rc.50 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.59

## 1.0.0-rc.49 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.58

## 1.0.0-rc.48 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.57

## 1.0.0-rc.47 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.56

## 1.0.0-rc.46 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.55

## 1.0.0-rc.45 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.54

## 1.0.0-rc.44 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.53

## 1.0.0-rc.43 (2026-10-29)

### Fixes

- **uikit:** let a file picker reopen while a chooser is pending ([#267](https://github.com/niivue/mono/issues/267))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.42 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.52

## 1.0.0-rc.41 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.51

## 1.0.0-rc.40 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.50

## 1.0.0-rc.39 (2026-10-29)

### Features

- ⚠️  **uikit:** drop UIKitAnnotationOverlay from the public API ([9fb0c004](https://github.com/niivue/mono/commit/9fb0c004))

### Breaking Changes

- **uikit:** drop UIKitAnnotationOverlay from the public API  ([9fb0c004](https://github.com/niivue/mono/commit/9fb0c004))
  UIKitAnnotationOverlay is no longer exported from
  @niivue/uikit. Draw buildAnnotationGeometry's output with UIKitLineOverlay
  and UIKitTextOverlay instead.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.38 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.49

## 1.0.0-rc.37 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.48

## 1.0.0-rc.36 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.47

## 1.0.0-rc.35 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.46

## 1.0.0-rc.34 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.45

## 1.0.0-rc.33 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.44

## 1.0.0-rc.32 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.43

## 1.0.0-rc.31 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.42

## 1.0.0-rc.30 (2026-10-28)

### Fixes

- **uikit:** let the browser file picker offer .nii.gz files on macOS ([#341](https://github.com/niivue/mono/issues/341))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.29 (2026-10-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.41

## 1.0.0-rc.28 (2026-10-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.40

## 1.0.0-rc.27 (2026-10-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.39

## 1.0.0-rc.26 (2026-10-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.38

## 1.0.0-rc.25 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.37

## 1.0.0-rc.24 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.36

## 1.0.0-rc.23 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.35

## 1.0.0-rc.22 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.34

## 1.0.0-rc.21 (2026-10-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.33

## 1.0.0-rc.20 (2026-10-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.32

## 1.0.0-rc.19 (2026-10-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.31

## 1.0.0-rc.18 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.30

## 1.0.0-rc.17 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.29

## 1.0.0-rc.16 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.28

## 1.0.0-rc.15 (2026-10-20)

### Features

- **uikit:** add a point label and its overlay ([44440227](https://github.com/niivue/mono/commit/44440227))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.27

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.14 (2026-10-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.26

## 1.0.0-rc.13 (2026-10-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.25

## 1.0.0-rc.12 (2026-10-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.24

## 1.0.0-rc.11 (2026-10-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.23

## 1.0.0-rc.10 (2026-10-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.22

## 1.0.0-rc.9 (2026-10-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.21

## 1.0.0-rc.8 (2026-10-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.20

## 1.0.0-rc.7 (2026-10-07)

### Features

- **uikit:** clipboard bridge for the text input and text area ([16433f6](https://github.com/niivue/mono/commit/16433f6))
- **uikit:** enable textarea scrollbar dragging ([b0c09bd](https://github.com/niivue/mono/commit/b0c09bd))
- **uikit:** multi-line text areas that soft-wrap and scroll by rows ([06c79b3](https://github.com/niivue/mono/commit/06c79b3))
- **uikit:** contrast halo on toggle labels ([3eaa387](https://github.com/niivue/mono/commit/3eaa387))
- **uikit:** file pickers and host bridges for the chooser and downloads ([3c3b7f2](https://github.com/niivue/mono/commit/3c3b7f2))
- **uikit:** color controls with channel sliders and palette swatches ([a3933f6](https://github.com/niivue/mono/commit/a3933f6))
- **uikit:** modal dialogs hosting widgets, with action buttons ([a25d19b](https://github.com/niivue/mono/commit/a25d19b))
- **uikit:** single-line text inputs on the shared text-edit model ([3921fbc](https://github.com/niivue/mono/commit/3921fbc))
- **uikit:** number inputs with a shared text-edit model, slider label halo ([98231b3](https://github.com/niivue/mono/commit/98231b3))
- **uikit:** row scrolling for popups through a shared scroll model ([a32c79a](https://github.com/niivue/mono/commit/a32c79a))
- **uikit:** selects and segmented controls, keys stop at the canvas edge ([#261](https://github.com/niivue/mono/issues/261))
- **uikit:** toggles, sliders and menus on a shared control layer ([7038866](https://github.com/niivue/mono/commit/7038866))
- **uikit:** stylable push buttons with labels and a press animation ([290e573](https://github.com/niivue/mono/commit/290e573))

### Fixes

- **uikit:** address review on dialog keys, AltGr, picker cancel, focus and menu relayout ([fe3bb69](https://github.com/niivue/mono/commit/fe3bb69))
- **uikit:** pointer ids, code-driven focus and caret placement after the audit ([8b7df88](https://github.com/niivue/mono/commit/8b7df88))
- **uikit:** audit fixes for the control layer, dialog, sliders and text widgets ([#261](https://github.com/niivue/mono/issues/261), [#263](https://github.com/niivue/mono/issues/263), [#264](https://github.com/niivue/mono/issues/264), [#265](https://github.com/niivue/mono/issues/265), [#266](https://github.com/niivue/mono/issues/266), [#267](https://github.com/niivue/mono/issues/267), [#268](https://github.com/niivue/mono/issues/268))
- **uikit:** make the demo reset button restore the whole view ([74cb5a4](https://github.com/niivue/mono/commit/74cb5a4))

### Thank You

- Chris Drake
- Claude Fable 5.1
- Claude Opus 5.5

## 1.0.0-rc.6 (2026-10-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.19

## 1.0.0-rc.5 (2026-10-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.18

## 1.0.0-rc.4 (2026-10-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.17

## 1.0.0-rc.3 (2026-09-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.16

## 1.0.0-rc.2 (2026-09-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.15

## 1.0.0-rc.1 (2026-09-23)

### Fixes

- **release:** derive the npm publish allowlist from the nx.json release group ([56c7883](https://github.com/niivue/mono/commit/56c7883))
- lint and format caches ignored most of what Biome checks ([8133ef3](https://github.com/niivue/mono/commit/8133ef3))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.14

### Thank You

- Claude Fable 5.1
- Claude Opus 5 (1M context)
- neurolabusc
- Taylor Hanayik @hanayik

## 0.1.0-rc.0 (2026-09-02)

### Features

- **uikit:** add a crosshair widget with optional graduations ([1cba564](https://github.com/niivue/mono/commit/1cba564))
- **nv-ohif:** unify Length onto the annotation system ([cd0509c](https://github.com/niivue/mono/commit/cd0509c))
- Bidirectional measurement (two perpendicular axes) end to end ([0064166](https://github.com/niivue/mono/commit/0064166))
- **uikit:** annotation overlay renderer (ellipse/rect/circle/line/arrow) ([70fe22a](https://github.com/niivue/mono/commit/70fe22a))
- **uikit:** make @niivue/uikit publishable and depend on it from nv-ohif ([ebc8ca0](https://github.com/niivue/mono/commit/ebc8ca0))
- **uikit:** drop the ruler arrowheads (end caps mark the extent) ([85b5b09](https://github.com/niivue/mono/commit/85b5b09))
- **uikit:** long perpendicular end caps marking the ruler's start and end ([798d0ef](https://github.com/niivue/mono/commit/798d0ef))
- **uikit:** larger default ruler label size (22 -> 36 px) ([43c9457](https://github.com/niivue/mono/commit/43c9457))
- **nv-ohif:** UIKit ruler on the WSI viewport with physical-unit measurement ([3fec150](https://github.com/niivue/mono/commit/3fec150))
- **uikit:** auto-contrast font outlines (SDF expansion) ([2896b44](https://github.com/niivue/mono/commit/2896b44))
- **uikit:** font-size slider for the WSI ruler demo ([490f2ee](https://github.com/niivue/mono/commit/490f2ee))
- measure WSI slides in real physical units (um/mm) ([d030a76](https://github.com/niivue/mono/commit/d030a76))
- **uikit:** source the WSI demo tissue from the test-images repo ([953cf01](https://github.com/niivue/mono/commit/953cf01))
- **uikit:** load real tissue slides in the WSI ruler demo ([cf18345](https://github.com/niivue/mono/commit/cf18345))
- **uikit:** ruler on the WSI viewer + no-depth WebGPU passes ([cfabdb5](https://github.com/niivue/mono/commit/cfabdb5))
- **uikit:** volume + slide ruler demos with real measurement ([90cdabe](https://github.com/niivue/mono/commit/90cdabe))
- **uikit:** ruler widget with readability guard + demo ([555edc5](https://github.com/niivue/mono/commit/555edc5))
- **uikit:** transformed MSDF text renderer on both backends ([56317c8](https://github.com/niivue/mono/commit/56317c8))
- **uikit:** line renderer on both backends + overlay-hook proof ([2ca8aab](https://github.com/niivue/mono/commit/2ca8aab))
- **uikit:** scaffold @niivue/uikit package with line primitives ([1dce813](https://github.com/niivue/mono/commit/1dce813))

### Fixes

- **uikit:** place ROI labels below the box, stack lines, render spaces ([77f6809](https://github.com/niivue/mono/commit/77f6809))
- **uikit:** space-separate annotation label parts ([#3](https://github.com/niivue/mono/issues/3))
- address second-review findings on the ruler/WSI fixes ([d1027c6](https://github.com/niivue/mono/commit/d1027c6))
- **uikit:** WebGPU text renderer draws each run's own vertices/uniform (review finding 1) ([b408440](https://github.com/niivue/mono/commit/b408440))
- **niivue,uikit:** shrink arrowheads on short lines so buildTerminatedLine can't invert (review finding 2) ([9b3de35](https://github.com/niivue/mono/commit/9b3de35))
- **uikit:** lift the length label clear of the graduation numbers ([b3ff6a3](https://github.com/niivue/mono/commit/b3ff6a3))
- **uikit:** thin ruler graduation numbers so they never collide ([0c1ef0f](https://github.com/niivue/mono/commit/0c1ef0f))
- **uikit:** draw font outlines as an offset halo, not SDF expansion ([552263a](https://github.com/niivue/mono/commit/552263a))
- **uikit:** correct glyph texture V mapping (text was mirrored) ([c0215bf](https://github.com/niivue/mono/commit/c0215bf))

### Performance

- **uikit,nv-ohif:** cache ruler layout + reuse GL line scratch (review findings 8/10) ([#8](https://github.com/niivue/mono/issues/8), [#10](https://github.com/niivue/mono/issues/10), [#9](https://github.com/niivue/mono/issues/9))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.13

### Thank You

- Chris Drake
- Claude Fable 5
- Claude Opus 5