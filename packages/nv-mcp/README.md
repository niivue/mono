# @niivue/nv-mcp

An [MCP](https://modelcontextprotocol.io) server for a [NiiVue](https://github.com/niivue) page, so an agent can load volumes, move the crosshair, cut planes, find atlas regions and take screenshots of a scene a person is looking at.

Documentation: https://niivue.github.io/mono/docs/packages/nv-mcp/

An agent connects to the server over streamable HTTP; the page keeps a WebSocket open to the same server; each tool call is written to the page as one JSON request and answered with one JSON response. The server holds no anatomy and no scene of its own, so it stays small and the page stays the one place the state lives.

The package has four entry points, and nothing in it knows about the app that hosts it:

| Entry | Runs in | Holds |
|---|---|---|
| `@niivue/nv-mcp` | both | The wire messages, the plane arithmetic, region matching and the AAL spoken-name table |
| `@niivue/nv-mcp/server` | Bun (the bridge and tools also on Node) | The bridge that knows tabs by id, the core tools, `startServer` |
| `@niivue/nv-mcp/browser` | the page | The client that keeps the socket open, the handlers that answer the core tools from a NiiVue instance, and `bindControls` |
| `@niivue/nv-mcp/uikit` | the page | `uikitControls`, a control surface that draws an agent's controls on the canvas with `@niivue/uikit` |

An app adds its own tools as an *extension* without touching the core. `apps/demo-mcp` in this repository is a complete page and server.

## Installation

```bash
bun add @niivue/nv-mcp
```

`startServer` runs under [Bun](https://bun.sh), because it uses `Bun.serve` for the HTTP and WebSocket ends together. The browser side is plain DOM and WebSocket. `@niivue/niivue` is an optional peer dependency: the browser entry is written against its 1.0 API but imports nothing from it, so any object with the same members will do (see `View` in `browser/view.ts`); its add methods must resolve with the object added, or `null`. `@niivue/uikit` is an optional peer dependency too, needed only by the `uikit` entry.

## Usage

### The server

```ts
import { startServer } from '@niivue/nv-mcp/server'

startServer({
  name: 'my-niivue-app',
  version: '0.1.0',
  pageUrl: 'http://localhost:8091',
  bridge: { noTabHint: 'Open http://localhost:8091 in a browser.' },
})
```

That listens on `127.0.0.1:4242` (both configurable) and serves three paths:

| Path | What |
|---|---|
| `/mcp` | The streamable HTTP endpoint an agent's client connects to. Stateless: each request gets its own `McpServer`, all sharing one bridge. |
| `/app` | The WebSocket the page keeps open |
| `/` | A plain-text status page listing the connected tabs, with `*` on the one a call without `tab` goes to |

`startServer` returns the running server with its `bridge`, `url`, `appUrl` and a `stop()`. Pass `log` to route its lines somewhere other than the console, `bridge` options to tune timeouts or the message an agent reads when no page is connected, `pageUrl` so `new_tab` can hand out the address that opens the page as a named tab, `instructions` for what an agent reads when it connects (what the page shows and can fetch, which the tools cannot know), and a `Bridge` of your own if you wire the HTTP yourself.

Loopback keeps the network out but not other web pages: any site open in the same browser can ask it to open a socket to `127.0.0.1`, and a hostname an attacker controls can resolve there. So `/app` refuses a page whose `Origin` is not loopback (`localhost`, `127.0.0.1` or `[::1]` on any port; a client that sends no `Origin`, which is not a browser, is let in), and `/mcp` and the status page `/` refuse a request whose `Host` header does not name this server. A page served from elsewhere goes in `allowedOrigins`; a name for the server other than loopback goes in `allowedHosts`, with its port:

```ts
startServer({
  allowedOrigins: ['https://viewer.example.org'],
  allowedHosts: ['niivue.local:4242'],
})
```

These checks are not a login. Any program that can reach the port, including one run by another account on the same machine, can drive every connected page. Keep the server on loopback, on a machine only you use, or put your own authentication in front of it.

`Bridge` and `buildServer` also run on Node, with your own sockets, MCP transport, and `Origin` and `Host` checks: see [Running the server on Node](docs/your-app.mdx#running-the-server-on-node).

Calls to one tab go one at a time, in the order they were made. The page's handlers all change the one scene, so an agent that fires several tools together gets each answered against the scene the one before left rather than racing them.

### The page

```ts
import NiiVue from '@niivue/niivue'
import {
  AgentClient,
  coreHandlers,
  type NiiVueHost,
  sceneState,
} from '@niivue/nv-mcp/browser'

const nv = new NiiVue()
await nv.attachTo('gl1')
await nv.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])

const host: NiiVueHost = { view: nv }
const client = new AgentClient(coreHandlers(host), {
  state: () => sceneState(host),
  onStatus: (connected) => {
    status.textContent = connected ? `agent connected (tab ${client.id})` : 'no agent server'
  },
})
client.attach()
```

Only `view` is required. The core works on a plain NiiVue with no atlas, with `list_regions` and `go_to_region` declining politely. The other hooks are where an app adds what NiiVue does not know:

```ts
const host: NiiVueHost = {
  view: nv,
  atlas: () => loadAtlas(),          // regions, regionAt, valueAt, nearestIn over millimetres
  atlasApplies: () => isMni,         // false on a scan the atlas does not fit
  beforeAnswer: () => fitCanvas(),   // anything to do before reading the scene
  moved: (frac) => sample(frac),     // called after a navigation lands
  describe: () => whereWeAre(),      // the prose for where_am_i and the announcement
  announce: (text) => say(text),     // how the page tells the person
  loaded: ({ mni }) => { isMni = mni },
  extraState: () => ({ light }),     // state the server should watch across a reload
  planeName: () => currentCutName(), // the page's own name for the plane
  labels: (labels) => pins.setLabels(labels), // draws set_labels' labels, an empty list clears
  controls: memoryControls(),        // where add_control puts its widgets
  data: dataPalette(catalog),         // the data an agent can load by id
}
```

`controls` is a `HostedControls`: a `ControlSurface`, with `add`, `update`, `remove`, `clear` and `list` over the controls an agent asks for, or a `BoundControls` from `bindControls`, whose `add` and `update` may return a promise. Each control is a `ControlSpec` of one of the `CONTROL_KINDS` (button, toggle, slider, menu, select, segmented, number, text, textarea, dialog, color, file) in a grid cell or at a position on the canvas, with a `bind` naming what it drives. A page without `controls` declines the control tools. Two surfaces come with the package:

- **`memoryControls()`** keeps the controls and draws nothing. It is enough to list them in the page and to run the tools in a test.
- **`uikitControls(nv, { font })`** from `@niivue/nv-mcp/uikit` draws each control on the NiiVue canvas with the `@niivue/uikit` widget for its kind. It registers its own overlay renderer, so it needs a NiiVue that is attached, and a font such as `await loadDefaultFont()`.

Either surface can be wrapped in `bindControls` so the controls drive the page:

```ts
import { bindControls } from '@niivue/nv-mcp/browser'
import { uikitControls } from '@niivue/nv-mcp/uikit'
import { loadDefaultFont } from '@niivue/uikit'

host.controls = bindControls(uikitControls(nv, { font: await loadDefaultFont() }), {
  view: nv,
  actions: {
    reload: { description: 'Loads the template again.', run: () => loadTemplate() },
  },
  onError: (error, event) => say(`${event.id}: ${error.message}`),
})
```

A `bind` names one of these:

| Bind | Drives |
|---|---|
| a setting, such as `gamma` or `crosshairColor` | That NiiVue setting, as `get_options` names it. A slider takes the setting's bounds, a select its choices, a color control its colour. A select or segmented row whose options carry values drives a number or true-or-false setting (see below) |
| `view.slice`, `view.layout`, `view.radiological` | The slice type, the multiplanar layout and the radiological flag, by the names `set_view` uses |
| `volume.<i>.<prop>` | A property of the volume at index `i`: `opacity`, `colormap`, `colormap_negative`, `cal_min`, `cal_max`, `cal_min_neg`, `cal_max_neg`, `frame`, `invert`, `colorbar`, `legend`, `nearest`, `colormap_alpha`, `transparent_below_cal_min`, `atlas_outline`, `modulate_alpha` or `spread` (how far its bricks are spread apart in the 3D render, 1 to 4, tiling it 3 by 3 by 3 first when it is one texture) |
| `mesh.<i>.<prop>` | A property of the mesh at index `i`, by the names `set_mesh` takes: `opacity`, `color` (a colour control, keeping the mesh's alpha), `shader`, `visible`, `colorbar`, `legend` |
| `mesh.<i>.layer.<j>.<prop>` | A property of layer `j` of the mesh at index `i`, by the names `set_mesh_layer` takes: `opacity`, `colormap`, `colormap_negative`, `cal_min`, `cal_max`, `cal_min_neg`, `cal_max_neg` (a slider takes the layer's data range; a write that would cross the other end is refused), `frame` (0 to the layer's last frame), `invert`, `colorbar`, `transparent_below_cal_min`, `zero_transparent`, `additive`, `outline_width`. Like the mesh, the layer is followed by identity: once it is removed or loaded again at its index, bind the control again |
| `mesh.<i>.tract.<option>` | An option of the tract at index `i`, as `set_mesh` takes it: `fiberRadius`, `fiberSides`, `minLength`, `decimation`, `colormap`, `colormapNegative`, `colorBy`, `calMin`, `calMax`, `calMinNeg`, `calMaxNeg`, `fixedColor`, `groupColors`, `visibleGroups`. A select bound to `colorBy` takes `direction`, `global`, `fixed` and the tract's scalars (`dpv:<name>`, `dps:<name>`); one bound to `group` takes `all` or one of the tract's groups, shown alone in its current colouring (it sets visibleGroups) |
| `mesh.<i>.connectome.<option>` | An option of the connectome at index `i`: `nodeColormap`, `nodeColormapNegative`, `nodeMinColor`, `nodeMaxColor`, `nodeScale`, `edgeColormap`, `edgeColormapNegative`, `edgeMin`, `edgeMax`, `edgeScale` |
| `dialog.<id>` | Opens that dialog when a button or menu item is pressed. Add the dialog first with `open: false`, so it waits hidden |
| `data.<id>` | Loads that entry of the page's data palette when a button or menu item is pressed. Pass the palette to `bindControls` as `data`. `coreHandlers` connects the palette to the core loaders; a page that wraps a loader calls `palette.connect` with its own map after |
| `action.<name>` | One of the page's `actions`. A button or menu runs it when pressed, a value control when its value is committed, a file picker with the files, a dialog with the button that closed it |

The binding works both ways. A control the person moves writes its target: a slider or colour control as it moves, any other once the value is committed. A value changed elsewhere, by the person in NiiVue or by an agent's `set_options`, is read back before the next frame and shown on the control. A control bound with no range or choices takes them from its target, and starts at the target's value. A write the person makes that fails, at once or when NiiVue finishes it later, goes to `onError`, or to the console without one. A write an agent makes through `add_control` or `set_control` is waited for: when NiiVue finishes it later, `add` and `update` return a promise, so the control appears or changes only once the write is done. A failure rejects the promise and becomes the tool's error. NiiVue may have set the target before it failed: a failed `add_control` adds no control, and a failed `set_control` makes none of the change asked for and shows on the control what the target now holds. A write that succeeds also shows what the target holds when it finishes, so a change the person made meanwhile is not hidden. A write that has not finished after `writeWait` milliseconds (`WRITE_WAIT_MS`, 10000) fails the call the same way, so a stalled GPU cannot hold the controls for good. That is inside the server's 15 s call timeout (`CALL_TIMEOUT_MS`), so the agent hears this error rather than that the page did not answer; a page that sets `writeWait` should keep it under that too. After that failure the controls take changes again. NiiVue may still finish the write later: the target then holds the agent's value and its control, if one was there, shows it on the next frame; a failed `add_control` still adds no control. When writes overlap, NiiVue folds the later ones into one queued upload and settles each of them with it, so a failure there is reported to every write that upload carries (or to `onError`). While such a write is unfinished, the other agent changes to the controls (add, set, remove, remove all) are turned away with an error that says to call again, so none can land between the write and its control. A `volume.<i>` or `mesh.<i>` bind follows only the volume or mesh it was bound to: once that one is removed, reordered, reloaded or replaced at its index, the control neither shows nor drives the one there now; bind the control again. `capabilities` lists the bind forms and the page's actions as `controlBindings`.

A select or segmented row drives a target that takes a number, or true or false, when each of its options carries the `value` it writes: `{ id: 'matte', value: 0 }`, `{ id: 'low', value: 0.3 }` bound to `volumeIllumination`, or `{ id: 'Opaque', value: 1 }` bound to `mesh.0.opacity`. The control still holds and reports the option's id; choosing it writes the `value`. An option may carry a string `value` too, so its id can differ from the choice it writes. A select bound to a number or true-or-false target is refused unless every option has a value of that kind, and the error names the option that has none; an option whose number falls outside the target's range is refused when the control is added, with the range, as is a fraction for a whole-number target and two options that write the same value. Read back, the control shows the option whose value the target holds (numbers matching within a rounding error), or none chosen (an empty value) when no option does.

`urls` defaults to `agentUrls()`: `/agent` on the page's own origin, then the server directly on port 4242. The client retries with a backoff that settles at half a minute, so the order the two are started in does not matter. An address that neither opens nor refuses within five seconds is closed and the next one tried, so a proxy that hangs cannot keep the page from the server.

### Connecting an agent

For Claude Code:

```bash
claude mcp add --transport http my-niivue-app http://127.0.0.1:4242/mcp
```

[docs/connecting-agents.md](docs/connecting-agents.md) has the same for the Claude desktop app, Codex CLI, Gemini CLI, VS Code, Cursor, Windsurf, stdio-only clients through `mcp-remote`, and a program of your own with the TypeScript or Python SDK, plus how to check the connection with the MCP Inspector and what the common failures mean.

The page's first address, `/agent` on its own origin, is for browsers that let a page reach one origin only, such as the pane inside Claude's desktop app. It needs the dev server to proxy it. In Vite:

```ts
server: {
  proxy: {
    '/agent': {
      target: 'ws://127.0.0.1:4242',
      ws: true,
      rewrite: (path) => path.replace(/^\/agent/, '/app'),
    },
  },
},
```

A page served over HTTPS cannot open `ws://127.0.0.1` at all; the proxy is the way through for that too.

Run Vite under Node for this (`bunx vite`, not `bunx --bun vite`). Vite's WebSocket proxy goes through http-proxy's upgrade path, which hangs under Bun's `node:http`: the socket neither opens nor closes, and the page only reaches the server through its second address. Building with `--bun` is fine; only the dev server is affected.

## The core tools

Coordinates are in millimetres whatever unit a file uses: NiiVue converts micrometres and metres as it loads. Every crosshair, landing point and extent the tools return carries `unit: 'mm'`.

| Tool | Input | What it does |
|---|---|---|
| `list_tabs` | | The connected tabs: id, title, address, when each connected and which one answers |
| `use_tab` | `id` | Makes one tab the one that answers every later call |
| `new_tab` | | Makes up an id for a tab that is not open yet and gives the address that opens the page as that tab, `pageUrl` with `?tab=<id>` on it |
| `load_volume` | `url`, `name?`, `colormap?`, `mni?`, `limit_frames_4d?`, `lazy_4d?`, `index_url?` | Loads a volume, optionally just the first N frames, or with `lazy_4d` each frame of a large 4D NIfTI file when it is shown (`index_url`: its `.gzidx` index). For extensionless URLs pass a filename in `name`. Use `set_options` with `graphPosition` (`right` or `multiplanar`) and `isFrameHotKeyEnabled` for the graph and arrow keys. `mni` says whether the atlas applies; guessed from the name when left out. Reports the name and the volume's bounds in millimetres. It cannot read a file on the person's computer by its path: for one, add a file control bound to the page's action that opens files (see `capabilities` `controlBindings`) and ask the person to pick it |
| `load_ome_zarr` | `url`, `level?`, `channel?`, `timepoint?`, `stream?`, `lazy_time?`, `labels?` | Loads an OME-Zarr store, replacing what is shown: one pyramid level whole (each active channel a volume; the finest level that fits otherwise; with `lazy_time`, `set_volume` `frame` fetches that timepoint for every channel; `labels`, or the store's `image-label` metadata, shows it with a label colormap, coloured as the store states when it does), or with `stream` brick by brick through NiiVue's chunked volume (a segmentation, by `labels` or its metadata, in its stated colours, else `Random`; its workers stop once the volume is removed or the viewer destroyed). The page provides `@niivue/nv-ext-tile/zarr` as `host.omeZarr` (`() => import('@niivue/nv-ext-tile/zarr')`); a page without it declines. Reports the name, the volume count and the bounds |
| `load_tiff` | `url`, `channel?`, `timepoint?` | Loads a microscopy TIFF (OME-TIFF, ImageJ hyperstack or Zeiss LSM), replacing what is shown: each channel a volume in its own colour (or only `channel`), at `timepoint` (the first otherwise; `set_volume` `frame` shows the others), through NiiVue's `loadTiffVolumes`. The page provides `{ loadTiffVolumes }` from `@niivue/niivue` as `host.tiff`; a page without it declines. Reports the name, the volume count and the bounds |
| `add_overlay` | `url`, `name?`, `labels?`, `colormap?`, `opacity?`, `cal_min?`, `cal_max?`, `colormap_negative?`, `cal_min_neg?`, `cal_max_neg?`, `colorbar?`, `legend?` | Draws another volume over whatever the page shows, keeping it, whether the page opened with it or `load_volume` brought it. `labels: freesurfer` draws a segmentation with FreeSurfer's names and colours, and `labels` as the address of a label table JSON (`R`, `G`, `B` and `labels` arrays, as NiiVue reads them) draws any other atlas with its own; otherwise a colormap with a display window (`cal_min`, `cal_max`), a second colormap and window for negative values, and a colorbar. With neither, a label image keeps the table NiiVue picks for it, unless a window or `colormap_negative` is given, and any other draws in `warm`. A label map has no window, so `cal_min`, `cal_max`, `cal_min_neg` and `cal_max_neg` are refused with `labels`. A `null` bound asks for the image's default (`cal_min_neg` or `cal_max_neg` null: mirror the positive window), and a CT colormap fills a bound left out from its own window. A new `load_volume` clears the overlays. Like `load_volume`, it cannot read a file on the person's computer by its path. Reports the overlay as `volume`, with its index |
| `where_am_i` | | The crosshair in millimetres and fractions, the volumes shown and how each is drawn, the plane cut, the camera, the view layout, the instances and global camera when `set_instances` has laid some out, the slide plane's `channels`, `channelBlend` and `colorManagement` when one is set, and its `slide` samples under the crosshair (as `sample_slide` reports them) when the crosshair, projected onto the plane, is on the slide, the page's description of the place, and whatever state the app adds |
| `list_regions` | `query?` | The atlas regions the page can navigate to: label, spoken name, centroid in millimetres, voxel count. `query` filters by label or name |
| `go_to_region` | `region`, `plane?` | Moves the crosshair to a region's centroid, turns the camera to face the cut, cuts a plane through the point, and announces the place. `plane` is a side, a slice name or `current`. An ambiguous name fails and lists the candidates |
| `go_to_point` | `mm?`, `vox?`, `plane?`, `label?` | Moves the crosshair to a point in the volume's world millimetres, or to a voxel of the base volume, cuts a plane through it facing the camera, and announces it, prefixed with `label` when given. The same move as `go_to_region`, for any space |
| `set_clip_plane` | `plane?`, `depth?`, `azimuth?`, `elevation?`, `index?`, `planes?`, `face?` | Cuts the volume with a whole plane named for the side it takes off, or `off`; or at any `azimuth` and `elevation`; or several planes at once with `planes`, each `[depth, azimuth, elevation]`. `depth` is NiiVue's, clamped to plus or minus 1.5; `index` picks one of the six planes; `face` turns the camera to look at the cut, on by default |
| `set_camera` | `azimuth?`, `elevation?`, `pan_2d?`, `render_pan?`, `pivot?`, `center_on?`, `global?` | Points the render camera, pans the slices (`pan_2d`, NiiVue's `[x, y, z, zoom]`) or the render, sets or clears the point the render turns about, centres the render on a point in millimetres, or places the global camera that looks at the global3d instances `set_instances` lays out with `global` (`position` in scene units, `yaw`, `pitch` and `fov` in degrees, `near`, `far`). Only what is given changes |
| `set_instances` | `instances?`, `camera?`, `clear?` | Draws the loaded volumes as up to 100 instances, each with an `id` unique in the list. A `global3d` instance (the default, unless only `bounds` is given) places a volume in one 3D world, seen by the global camera: `position` in scene units, `scale` as the volume's longest side (1 by default; three numbers stretch it), `orientation` as turns about x, y and z in degrees. A `canvas` instance is a tile drawn as the usual render of the base volume (a tile naming another volume is refused, since NiiVue draws the base in every tile): `bounds` `[x1, y1, x2, y2]` as fractions of the canvas from the lower left. Each names its `volume` by index or name (the base volume by default). `camera` places the global camera in the same call; `clear` goes back to the usual layout. Many instances of one volume are fine, and so are two copies of one file loaded with their own names |
| `animate` | `azimuth?`, `elevation?`, `zoom?`, `render_pan?`, `pan_2d?`, `crosshair_mm?`, `clip_planes?`, `volumes?`, `meshes?`, `duration_ms?`, `easing?`, `angles?`, `interrupt_on_input?`, `wait?`, `stop?` | Moves the scene smoothly to a target with NiiVue's `animateTo`: the render camera, its zoom and pan, the 2D pan and zoom, the crosshair, clip planes (`index`, `depth`, `azimuth`, `elevation`), each volume's `cal_min`, `cal_max`, `opacity` and 4D `frame`, and each mesh's `opacity`. Only what is given moves. `duration_ms` is capped at 10000 so the move ends before the call times out; `wait: false` answers as soon as it starts; a new move ends the one under way, and `stop` ends it where it is. A move needs a volume or a mesh loaded, and a volume target a volume; `stop` works whatever is loaded. Reports how the move ended (`finished`, `stalled` when the page drew no frames and jumped to the target, `input` when the person took over, `failed` with the parts NiiVue could not land) with the camera, cut and crosshair afterwards |
| `set_volume` | `volume?`, `colormap?`, `colormap_negative?`, `opacity?`, `visible?`, `cal_min?`, `cal_max?`, `cal_min_neg?`, `cal_max_neg?`, `colormap_type?`, `transparent_below_cal_min?`, `frame?`, `invert?`, `colorbar?`, `legend?`, `nearest?`, `colormap_alpha?`, `atlas_outline?`, `hidden_labels?`, `selected_labels?`, `modulate_alpha?`, `labels?`, `modulate?`, `load_all_frames?`, `auto_window?`, `percentiles?`, `affine?`, `reset_affine?`, `transform?`, `chunk_grid?`, `spread?`, `v1?` | Changes how one loaded volume is drawn, leaving the rest: the colormaps for positive and negative values, the opacity, whether it is shown (`visible`, false hides it and keeps its opacity), the display windows (`cal_min`/`cal_max` null takes the image's default, `cal_min_neg` or `cal_max_neg` null mirrors it; a new CT colormap fills a bound left out from its own window; a window that would be empty is refused before anything changes), how the window is drawn below its minimum, the frame of a 4D volume (one whose frames are fetched on demand, as `lazy_time` loads it, through its frame source), an inverted colormap, its colorbar, nearest-neighbour sampling, an overlay's colormap alpha kept as an opacity ramp (`colormap_alpha`), an atlas outline, hidden label values (`hidden_labels`, replacing the list), highlighted label values (`selected_labels`, the others drawn at a quarter of their opacity), a label table (`labels`, as `add_overlay` takes it), modulation by another volume, loading every frame of a deferred 4D volume, a recomputed window (`percentiles`, [low, high] in percent, otherwise 2 to 98 of the central half of each axis; giving it recomputes the window), its voxel-to-world affine set outright or reset, or a translation, rotation and scale applied to it, or its tiling into bricks and how far they are spread apart in the 3D render (`spread`, an exploded view; a volume not yet chunked is tiled 3 by 3 by 3 first), or a vector field (three float frames, or a tensor file's stored directions) drawn as direction colours (`v1`, with `flip` per axis, in a call of its own; one way, so reload to undo). `volume` is an index as `where_am_i` lists them or a name; the base otherwise. Reports the volume as drawn now, with `chunkGrid` and `spread` when it is tiled, and `superseded` when a control or another call spread it later while the call waited (the later spread wins, and a `chunk_grid` of null in the same call is skipped) |
| `set_labels` | `labels?`, `dim_others?`, `clear?` | Draws text labels tied by a line to a point each: an atlas region (its centroid, its spoken name as the text unless `text` is given) or a point in `mm` with its own `text`. On a volume tiled into bricks each label outlines the brick holding its point (the page gets the corners as `boxMM`), and `dim_others` sets the opacity of the bricks holding no label. Each call replaces the labels before it, and the dimming; `clear` takes them down. Needs the page's `labels` hook; a page without one declines |
| `set_view` | `slice?`, `layout?`, `mosaic?`, `show_render?`, `radiological?`, `sagittal_nose?`, `orientation_text?`, `slice_alignment?`, `rotation?`, `flip_horizontal?`, `flip_vertical?`, `colorbar?` | Sets what the canvas shows: one slice orientation, all three with the render (`multiplanar`), the render alone, or `none`, which draws no slice and gives the whole canvas to the signal graph; how the multiplanar tiles are arranged and whether the render tile joins them; a NiiVue mosaic string; radiological convention; which way the sagittal nose points (`left`, `right`, or `auto` to follow radiological); where the orientation letters go (`edges`, or `corner` for one label such as `RS` at each slice's top-left); what the slices line up with (the `world` axes, or the background `image`'s voxel grid; mosaics and custom layouts always use `world`); a clockwise turn of the 2D slices (0, 90, 180 or 270) and left-right or top-bottom mirrors on screen, after the turn; the colorbar. Only what is given changes. Reports the whole layout |
| `screenshot` | `max_width?` | Draws the scene now and returns the canvas as a PNG, scaled down to fit. Where NiiVue draws into part of its canvas the picture is that part: `region` is its size and `origin` its top-left in canvas pixels, so picture point (x, y) is canvas point `origin + (x, y) × region / (width, height)`, per axis, for `map_point`. On a volume tiled into bricks it waits for the bricks to arrive first, up to 8 seconds, so the picture is never a part of the volume; and it waits, up to 4 seconds, for the render backend to finish an upload such as a 4D frame change, which would otherwise leave the frame blank. Refuses while the tab is in the background, where the browser draws nothing |

Cinematic rendering uses the same `add_overlay` and `set_volume` controls for
statistical maps, including positive/negative colormaps, thresholds and opacity,
and still shows them when the background is hidden. Not drawn: statistics mixed
with a visible label volume (the labels draw), streamed overlays,
channel stacks, or anything over a streamed volume (itself traced only under a
`'slices'` budget plan). The voxel drawing is drawn as labels, unless an overlay or
label volume is visible.

Every tool below `new_tab` also takes `tab?`, the id of the tab to ask. Without it the call goes to the tab chosen with `use_tab`, or to the only one connected; see [Tabs](#tabs).

Every reply is a line of prose for the agent to read, then the JSON the page returned. Failures are tool errors with the page's own message.

### More on volumes

| Tool | Input | What it does |
|---|---|---|
| `nudge_crosshair` | `vox` | Steps the crosshair a whole number of voxels along each of the base volume's axes and reports where it lands |
| `transform_volume` | `name`, `volume?`, `options?`, `replace?` | Runs one of NiiVue's registered volume transforms (`capabilities` lists them with their options) on a loaded volume and adds the result on top of the stack, removing the source when `replace` is set |
| `update_volume_data` | `volume?`, one of `values`, `url` or `from_volume`, `auto_window?`, `percentiles?` | Writes new voxel values into a loaded volume in place, keeping its header, colormap and window (`auto_window` recomputes the window, at `percentiles` when given). Values are raw, in the volume's datatype and voxel order before `scl_slope`/`scl_inter`, a value per channel for RGB or RGBA, for every frame or only the frame shown. `url` fetches them as little-endian bytes, gzipped or not, which suits anything near the 4 MB cap on a call; more decoded bytes than the volume holds are refused. A volume drawn in bricks is refused, as are values its datatype would truncate, wrap or overflow. A volume removed, replaced or tiled into bricks while its values were fetched is left alone, and the call fails. One removed while they were written is reported as `removed` rather than described |
| `remove_volume` | `volume?`, `all?` | Unloads one volume, or every volume with `all`. Reports the volumes that remain |
| `reorder_volume` | `volume`, `move` | Moves a volume `up`, `down`, to the `top` or to the `bottom` of the stack. The bottom volume is the base that sets the space |
| `describe_volume` | `volume?`, `stats?`, `mask?`, `mask_labels?`, `drawing?`, `affine?` | One volume in full: how it is drawn, its dimensions, its label table, its voxel statistics (over the whole volume, within a mask volume's non-zero voxels or some of its labels, or within the drawing or some of its pen values; a mask or the drawing may be on another voxel grid), and its affine when asked; when the statistics cannot be computed (no drawing, a streamed volume), `statsError` says why |
| `volume_histogram` | `volume?`, `bins?`, `frame?` | NiiVue's intensity histogram of one volume through `volumeHistogram`: `counts` per bin over the calibrated `min` to `max`, the finite `voxels` counted, the `frame` counted, and `coverage`: `volume` (the whole frame in memory), `level` (a streamed volume's coarsest pyramid level, `level` says which) or `sample` (a centred crop of it). Cached per `generation`, so asking again is cheap. A volume whose frames are fetched on demand counts only the frame shown; RGB, or a streamed volume with nothing fetched yet, is refused |

### Settings and capabilities

| Tool | Input | What it does |
|---|---|---|
| `get_options` | `names?`, `describe?` | Reads NiiVue's settings by their own names: crosshair, colours, fonts, 3D rendering, drawing pen, drag behaviour and the rest. Without `names` it describes every setting the page has, with its kind, its choices, bounds or fields and what it does |
| `set_options` | `options` | Changes any of those settings, several at once. A choice is given by its word (a drag mode, a pen shape, a render mode such as `cinematic`), a colour as `[r, g, b, a]` 0 to 1, an object setting (`volumeCinematic`: light, shadow, ambient occlusion, exposure, step, frames, `labelMode`, `colormap`, `isStochasticLighting`, `isDeferredLighting`) as any of its fields, merged over the rest. A `null` for `meshThicknessOn2D` means no limit, as `get_options` reports it. Every value is checked before any is set. Answers once the GPU updates running or queued when it was called have finished, not later ones, so a page streaming updates still answers promptly; a failed rebuild is not reported. After 8 seconds it answers anyway, with a `note` that the settings may still be applying |
| `capabilities` | | What this page's NiiVue offers: its version (`niivueVersion`) and backend, which tool features it supports by group, which settings it has, its colormaps, drawing colormaps and mesh shaders, its volume transforms with their options, and the file types it reads and writes. With controls, it also lists the control kinds and what they can bind to, and with a data palette its entries as `data`. A page whose NiiVue lacks a feature refuses that tool in words and answers every other |
| `add_colormap` | `name?`, `R?`, `G?`, `B?`, `A?`, `I?`, `labels?`, `codes?`, `url?` | Adds a colormap from its stops, or fetches one from an address as a NiiVue colormap JSON. `labels` (an empty list is fine) makes it a label table, which `set_volume`'s `colormap` then draws by label id; `codes` gives each entry its coded concept (SNOMED, for example) |
| `set_font` | `atlas`, `metrics` | Loads the font NiiVue draws its text with, from an atlas PNG and a metrics JSON |
| `set_custom_layout` | `tiles?`, `clear?` | Places tiles on the canvas by hand, each a slice orientation or the render at `[left, top, width, height]` as fractions, in place of the ordinary layout; `clear` goes back to it |

### Meshes

For dense CIFTI-2, use `load_mesh` with a matching GIfTI surface for each
hemisphere (`structure`, such as `CortexLeft`, if its file states none) and
`add_mesh_layer` with the CIFTI URL. For mixed files, use
the same URL with `add_overlay` for the voxels. Select the same `frame` in
`set_mesh_layer` and `set_volume`. Multi-map label tables require the JS
`readCifti` API.

| Tool | Input | What it does |
|---|---|---|
| `load_mesh` | `url`, `name?`, `unit?`, `replace?`, `opacity?`, `color?`, `shader?`, `slice_shader?`, `visible?`, `colorbar?`, `legend?`, `structure?`, `layers?` | Loads a surface, tract or connectome over the volumes, with overlay layers when given (a voxel volume is sampled at each vertex; on a tract it becomes a per-vertex scalar named after its file; a layer `url` may be a list of `.label` files, bound as in `add_mesh_layer`); `replace` drops the meshes shown once it has loaded. For extensionless URLs pass a filename in `name`. Like `load_volume`, it cannot read a file on the person's computer by its path |
| `list_meshes` | | The meshes shown, each with how it is drawn and its layers, a tract's `groups` and `scalars` (each as `colorBy` names it, with its range), and the shaders the page knows |
| `set_mesh` | `mesh?`, `name?`, `opacity?`, `color?`, `shader?`, `slice_shader?`, `visible?`, `colorbar?`, `legend?`, `tract?`, `connectome?` | Changes how a mesh is drawn, leaving the rest. `tract` takes NiiVue's tract options (`fiberRadius`, `fiberSides`, `minLength`, `decimation`, `colormap`, `colormapNegative`, `colorBy`, `calMin`, `calMax`, `calMinNeg`, `calMaxNeg`, `fixedColor`, `groupColors`, `visibleGroups`) and reports the tract's groups. `visibleGroups` lists the groups shown and keeps the colouring; `groupColors` draws its groups in flat colours. `colorBy` takes `direction`, `global`, `fixed` or one of the tract's scalars (`dpv:<name>`, `dps:<name>`), and anything else is refused; `connectome` takes the connectome options (`nodeColormap`, `nodeColormapNegative`, `nodeMinColor`, `nodeMaxColor`, `nodeScale`, `edgeColormap`, `edgeColormapNegative`, `edgeMin`, `edgeMax`, `edgeScale`). Any other key, or an empty object, is refused |
| `update_mesh_positions` | `mesh?`, one of `values`, `url` or `from_mesh` | Moves a triangulated mesh's vertices in place, x, y and z in millimetres for each, keeping its triangles and layers. `url` fetches them as little-endian float32 bytes, gzipped or not; more decoded bytes than the mesh's positions are refused. Tracts and connectomes are refused, as are positions float32 cannot hold. A mesh removed or replaced while its values were fetched is left alone, and the call fails |
| `remove_mesh` | `mesh?`, `all?` | Unloads one mesh, or every mesh |
| `add_mesh_layer` | `url`, `mesh?`, `name?`, `colormap?`, `colormap_negative?`, `cal_min?`, `cal_max?`, `cal_min_neg?`, `cal_max_neg?`, `opacity?`, `colorbar?`, `invert?`, `transparent_below_cal_min?`, `zero_transparent?`, `additive?`, `outline_width?` | Draws a per-vertex overlay (a curvature, a thickness, a statistic) on a mesh. A voxel volume in the mesh's space is sampled at each vertex. A single FreeSurfer `.label` with values loads as a statistical map; a `url` list of them binds them into one label layer. A `null` `cal_min_neg` mirrors `cal_min`, and a `null` `cal_max_neg` mirrors `cal_max`. For extensionless URLs pass a filename in `name`. Reports the index of the new layer as `layer` |
| `set_mesh_layer` | `mesh?`, `layer?`, the layer fields above, `hidden_labels?`, `cull_hidden_labels?`, `frame?` | Changes how a layer is drawn (`hidden_labels`, an atlas layer's label values to hide, replaces the list; `cull_hidden_labels` false shows the mesh colour beneath them instead of removing their triangles), or the frame of a 4D layer |
| `remove_mesh_layer` | `mesh?`, `layer?` | Takes a layer off a mesh |

### Signals and the graph

| Tool | Input | What it does |
|---|---|---|
| `load_signal` | `url`, `name?`, `replace?`, `as_signal?`, `display?`, `attach_to?`, `annotations?` | Loads a physiological trace or a spectroscopy voxel for the graph, drawn as `display` says (`mode`, `ppm_range`, `ppm_ref`, `use_hz`, `apodize_hz`, `phase0`, `phase1_ms`, `columns`, `average`, `legend`), attached to a volume, with notes on the graph (a note's `y` is a value, or `top` / `bottom` to pin it to that edge). A page that starts with the graph hidden has it shown, so the signal is seen. For extensionless URLs pass a filename in `name` |
| `list_signals` | | The signals shown and the graph's range |
| `set_signal` | `signal?`, `display?`, `attach_to?`, `annotations?` | Changes how a signal is drawn, what it is attached to, or its notes. A note's `y` is a value, or `top` / `bottom` to pin it to that edge of the graph, and is reported the same way |
| `remove_signal` | `signal?`, `all?` | Unloads one signal, or every signal |
| `set_graph` | `cursor?`, `step?`, `zoom?`, `pan?`, `range?`, `reset?` | Moves the graph cursor to a fraction or steps it, zooms and pans the graph, windows its range or clears the window, or resets the view. When the graph is hidden, the report says so (`graphHidden`) and names the option that shows it, as `list_signals` does too |

### The drawing, annotations and measurements

| Tool | Input | What it does |
|---|---|---|
| `edit_drawing` | `action`, `url?`, `slice?`, `slice_index?`, `shape?`, `start_mm?`, `end_mm?` | Works on the voxel drawing over the base volume: `create` an empty one, `load` one from an address, `undo` the last stroke or `redo` it, `close` it, trace a slice of it as `svg`, or `fill` a `shape` (`rectangle` from corner `start_mm` to corner `end_mm`; `circle` or `sphere` centred on `start_mm` through `end_mm`; a rectangle or circle in the `slice` plane, axial otherwise) with the pen value as one undo step (NiiVue's `drawShapeFill`), or `bucket`-fill the connected region sharing the label of the voxel at `start_mm` (empty voxels up to any label) with the pen value, in the `slice` plane or 3D otherwise (NiiVue's `drawBucketFill`). Freehand strokes are made by hand on the page; the pen settings are in `set_options` |
| `list_annotations` | `polygons?`, `json?`, `svg?`, `slice?`, `slice_position?` | The vector annotations drawn on the slices, with their polygons, as JSON, or traced as SVG when asked, and the `style` an annotation drawn by hand takes |
| `edit_annotations` | `action`, `id?`, `ids?`, `is_undoable?`, `text?`, `annotation?`, `annotations?`, `json?`, `style?` | `add` a NiiVue VectorAnnotation (`id`; `sliceType` 0 axial, 1 coronal or 2 sagittal; `slicePosition`, where the slice is in mm along its own axis; `polygons`, each at least three `[x, y]` points in mm on the slice plane or `{outer, holes}`, none for a text note given `shape` `{type: 'text', start, end}` with `end` its left middle `{x, y}` in mm; none either for a shape NiiVue outlines itself, `shape` `{type, start, end}` with type `rectangle`, `ellipse` or `circle` (opposite corners of its bounding box) or `line` or `arrow` (tail, tip) and optional `width`, a line's width in mm (`strokeWidth` otherwise). `add` keeps the polygons given for such a shape, holes included, and outlines it when none are; a `replace` given new polygons keeps them, and given the stored ones or none keeps the stored polygons if the shape is unchanged or outlines it afresh if it changed; a bezier (`shape.nodes`: anchors with `in` and `out` handles, as `list_annotations` gives them) is not outlined: give its polygons, start and end (its bounding box) with the nodes to keep its handles editable; and, if wanted, `label`, `group`, `text` and `style` with `fillColor`, `strokeColor` and `strokeWidth`, red otherwise), `remove` one by id or several by `ids` (`is_undoable` records an undo step first), `select` one by id, `set_text` on one, `clear` them, `undo`, `redo`, `load` a set from JSON, `set_style` the style an annotation drawn by hand takes (`fillColor`, `strokeColor`, `strokeWidth`; a field left out keeps its value), or `replace` the annotations named by `ids` with `annotations` as one step (`is_undoable` records it as one undo step; a shape moved to another slice of the same orientation keeps its anchor, moved along the axis by the depth change or onto the crosshair's slice when given where_am_i's depth; a measurement whose geometry changes is remeasured; with no volume loaded, one appended (no `ids`) keeps the stats it is given and a line, angle or bidirectional keeps its own only when moved rigidly) |
| `list_slide_annotations` | `points?` | The annotations on the page's whole-slide viewer (NiiVue's `NVSlideController.annotations`, which the page hands over as `slideAnnotations`), each with its `id`, `tool`, `label` and `stats`, and its `points` when asked |
| `edit_slide_annotations` | `action`, `tool?`, `points?`, `id?`, `label?` | `add` one (`tool`: point, line, arrow, bidirectional, rectangle, ellipse, circle, polygon, freehand or freehandLine; `points` as `[x, y]` in slide base pixels; `label`), `remove` one by `id`, `set_label` on one, or `clear` them |
| `list_measurements` | | The measurements and angles on the slices (`measureLine` / `measureAngle` annotations), each with its id, slice, and length or angle |
| `edit_measurements` | `action`, `start_mm?`, `end_mm?`, `slice?`, `ids?` | `add` a distance between two points as a `measureLine` annotation, `remove` some by id, or `clear` them all, the angles (`clear_angles`) or the distances (`clear_distances`); each is one undo step |
| `set_boxes` | `focus?`, `boxes?` | Outlines boxes on the 3D render (not the slices), each `{min, max, color?, thickness?}` with its corners in millimetres, a colour `[r, g, b]` or `[r, g, b, a]` 0 to 1 (a yellow otherwise) and its edges in pixels (2 otherwise): one `focus` box, a set of up to 1000 `boxes`, or both; `null` takes either down. NiiVue's `focusBox` and `lodBoxes`; not saved with the document |
| `set_plane_outlines` | `outlines` | Outlines up to 100 flat convex polygons (often rectangles), each `{corners, color?, width?, is_slice_visible?}` with three or more corners in millimetres, on a 2D slice the polygon lies in (whole), on one that cuts it (the crossing segment; none on a slice it misses) and on the 3D render (a thin frame); `is_slice_visible: false` keeps it to the 3D render; the crosshair colour and 2 pixels (on the slices) otherwise. Replaces the set; `null` takes it down. NiiVue's `planeOutlines`; not saved with the document |

### Controls

| Tool | Input | What it does |
|---|---|---|
| `add_control` | `id`, `kind`, `row?`, `col?`, `x?`, `y?`, `label?`, `width?`, `value?`, `min?`, `max?`, `step?`, `options?`, `placeholder?`, `max_length?`, `rows?`, `accept?`, `multiple?`, `alpha?`, `palette?`, `message?`, `open?`, `enabled?`, `bind?` | Puts a control on the canvas: a `button`, `toggle`, `slider`, `menu`, `select`, `segmented` row, `number` or `text` field, `textarea`, `dialog`, `color` control or `file` picker, with the fields its kind takes. It goes in the grid, at `row` and `col` from 0 at the top left (`col` left out is 0, `row` left out is the one under the rest of that column); each column is as wide as its widest widget and each row as tall as its tallest, so controls in the grid never overlap; a cell holds one control, and a control asked into a taken cell is refused before it writes anything. `x` and `y` together (canvas pixels) place it at an exact spot instead, never with a `row` or `col`; a dialog takes no cell and is centred unless given `x` and `y`. The reply carries the `box` it was drawn in, in canvas pixels, when the surface draws; `bind` names what it drives, and an empty `bind` unbinds; a `value` given with it is written to the target first and waited for: a write NiiVue fails, at once or later, is the reply's error, and no control is added, though the target may keep what NiiVue set before it failed. A dialog opens when added unless `open` is false, and closes when the person picks one of its buttons; `set_control` with `open: true` shows it again. A value left out takes the kind's start: off, the low end of the range, empty, the first option, white. An option of a select or segmented row may carry a `value`, which is what choosing it writes to the bind, so a select can drive a number |
| `list_controls` | | The controls there, each with its kind, grid cell or position, drawn `box`, value, options and binding; their ids also ride in every reply's state |
| `set_control` | `id`, and any of the fields above | Changes what is given on a control: a `row` or `col` moves it into the grid and `x` and `y` out of it; its value is checked and clamped as it was when added, and a range that moves takes the value with it. A value set on a bound control is written to its target and waited for: a write NiiVue fails is the reply's error, none of the change is made, and the control shows what the target holds |
| `remove_control` | `id?`, `all?` | Takes one control away, or all of them |

### The data palette

A page that sets `host.data = dataPalette(catalog)` offers data by id. An entry is a load held for later: one of the loading tools (`load_volume`, `add_overlay`, `load_mesh`, `add_mesh_layer`, `load_signal`, `load_document`, `load_ome_zarr`, `load_tiff`) with the arguments it takes, so loading an entry does exactly what that call would. The page seeds the palette with its own sample data (`source: 'page'`), which stays; an agent adds more (`source: 'agent'`). A button or menu item bound to `data.<id>` loads the entry when pressed. The ids ride in every reply's state, and `capabilities` lists the entries as `data`.

```ts
host.data = dataPalette([
  { id: 'mni152', label: 'MNI152', tool: 'load_volume', args: { url: '/volumes/mni152.nii.gz', mni: true } },
  { id: 'aal', label: 'AAL atlas', tool: 'add_overlay', args: { url: '/volumes/aal.nii.gz', labels: '/volumes/aal.json' } },
])
host.controls = bindControls(surface, { view: nv, actions, data: host.data })
```

| Tool | Input | What it does |
|---|---|---|
| `list_data` | | The entries, each with its `id`, `label`, `description`, `tool`, `args` and `source` |
| `add_data` | `id`, `tool?`, `args?`, `label?`, `description?`, `from?` | Adds an entry: a call to one of the loading tools with its arguments (`url` at least), held for later; nothing loads now. `url` may be a list only for `add_mesh_layer`. `from` starts from an entry already there, such as a sample with another colormap: `args` are laid over its own while `tool` stays the same; a `tool` naming another loader starts its arguments and description afresh. A `tab` among the arguments is dropped: an entry loads where it is pressed |
| `remove_data` | `id` | Takes an agent's entry away; the page's own stay |
| `load_data` | `id` | Loads the entry and reports what its loading tool reports |

### The canvas, the slide plane, chunks and files

| Tool | Input | What it does |
|---|---|---|
| `set_viewport` | `pan?`, `zoom?`, `bounds?`, `reset?` | Pans and zooms the canvas in 2D, bounds where NiiVue draws to a box of fractions (or `null` to clear it), or resets |
| `map_point` | `canvas?`, `mm?`, `vox?` | What is under a canvas pixel (the tile, the slice, the point in millimetres), or where a point in millimetres or a voxel lands on the canvas |
| `sample_point` | `mm?`, `vox?` | Reads what is at a point without moving the crosshair, through NiiVue's `sampleVolumes` and `sampleMeshes`: a point in millimetres or a voxel of the base volume (not both), or else the crosshair. `volumes`, base first: `index`, `id`, `name`, `frame`, nearest `vox`, `value` (null when there is none to read; `outside` when off the grid), `label` for an atlas, and `approximate` when read from a coarser level. `meshes`, triangulated only: `index`, `name`, nearest `vertex`, its `position` and `distanceMM`, and each layer's `value` and `label`. Check `distanceMM`: a far surface answers too, and on a folded cortex the nearest vertex can lie across a sulcus |
| `pick_point` | `canvas`, `move_crosshair?` | Depth-picks a canvas pixel (device pixels, as `map_point` and `screenshot` count them) through NiiVue's `pickAt`, as a double-click does: the world point of the first drawn volume voxel or mesh under it, on a slice or the render (on a channel stack any drawn channel answers), or `mm: null` on a miss. With `move_crosshair` the crosshair goes there and `where` is the `where_am_i` reply |
| `set_slide` | `level?`, `plane?` (`{z, t}`), `nearest?`, `clear_plane?`, `drawing?`, `max_raster?`, `channel?`, `visible?`, `colormap?`, `color?`, `cal_min?`, `cal_max?`, `channel_blend?`, `color_management?` | For a whole-slide image: the level the slide plane shows (or `null` for automatic), its focal plane and time point (`plane`, through `setSlidePlaneIndex`: the old plane stays until the new one is ready; `planeCommitted` is false when a newer switch superseded it; a plane outside the reported `planes` is refused before anything changes) and nearest or linear sampling (`nearest`, `setSlidePlaneInterpolation`), clearing the plane, the slide drawing (`create`, `clear`, `undo`, `end`), and the visibility, colormap (or an exact `color`, `#rrggbb`, registered as a black-to-colour ramp through `addColormap`) and window (`cal_min`/`cal_max` null takes the stored range's end) of one `channel`, by index or by exact name, case ignored (a name two channels share is refused), with how the channels blend (`max` or `additive`; an RGB slide stays additive), and whether the slide's ICC colour profile applies (`color_management`), through NiiVue's `setSlideChannel`, `setSlideChannelBlend` and `setSlideColorManagement`; without a slide plane the channel arguments, `plane` and `nearest` are declined, and `clear_plane` does not combine with them. Channel changes apply first, so a rejected one (unknown colormap, crossed bounds) changes nothing. Reports `channels`, `channelBlend`, `colorManagement` and `planeIndex` when a slide plane is set, a default bound as null; `where_am_i` reports them too |
| `sample_slide` | `x`, `y`, `fetch?` | For a whole-slide image: each channel's value at slide base-level pixel (`x`, `y`) through NiiVue's `slideSampleAt`, from the finest cached tile, or with `fetch` through `loadSlideSampleAt`, which fetches the full-resolution tile first (hidden channels are never fetched). Reports `slide: {id, name, x, y, samples}`, one sample per channel: `value` (data units; null = unavailable, and `missing` says why: `outside`, `hole`, `uncached` or `hidden`), `stored`, `level` and `exact` (false at a coarser level or on quantized data). Declined, before anything is read, without a slide plane, or with `fetch` on a page that cannot fetch |
| `chunk_stats` | `rebake?`, `reset_timing?` | For a chunked (OME-Zarr, IIIF) volume: the streaming, timing and level-of-detail statistics; rebakes the chunked overlays or resets the timing when asked |
| `save` | `what`, `filename?`, `volume?`, `drawing?`, `mesh?`, `quality?`, `format?`, `settings_never_saved?`, `settings_always_saved?` | Has the browser download the scene as a NiiVue document, a volume (with the drawing when asked), a mesh, the canvas as a picture, or the drawing |
| `load_document` | `url`, `fill?`, `unit?` | Loads a NiiVue document from an address, replacing the scene; `fill` says whether settings the document leaves out take their defaults or stay as they are; `unit` is the unit of positions in a document from before version 12, overriding what its volumes state |
| `get_custom_data` | | The app's own data that documents carry (`nv.customData`), or null |
| `set_custom_data` | `value?`, `clear?` | Sets (any JSON value) or clears `nv.customData`, saved with the next document |

What is left out is what an MCP tool cannot carry: the members of NiiVue that take a DOM node, a canvas, a `File`, a callback or another object rather than a value. Attaching to a canvas, resizing, the draw and refresh methods, the event listeners, loaders and custom overlay renderers are registered by the page (so are volume transforms, but once registered they take a name and options, so `transform_volume` runs them and `capabilities` lists them); pointer-driven picking (`slideDrawAt`, `slidePlanePick`, `pickAnnotation`, `pickExplodedBlock`) belongs to the pointer; `loadChunkedVolume`, `setSlidePlane`, `swapVolumeChunkPlan` and `addMrsiSignal` take live source objects a page builds; `setFont` takes decoded font data, so `set_font` takes the addresses instead; `broadcastTo` links one NiiVue to another on the page, which the page does; `clientToCanvas`, `getScreenTiles` and `mmToRenderCanvas` read the browser window's pixel layout, which an agent sees through `map_point` and `screenshot` instead; members marked `@internal` (such as `updateTilesFromInstances`) are NiiVue's own plumbing behind a public call the tools already make. Every one of those is a page concern, not a scene state, and the page an agent drives is free to expose any of them through its own extension tools.

### Planes and cameras

A plane is named for the side it takes off: `left`, `right`, `posterior`, `anterior`, `inferior`, `superior`, with `sagittal`, `coronal` and `axial` as aliases for the first of each pair. NiiVue keeps a clip plane as `[depth, azimuth, elevation]`, with the shader keeping the side the plane's normal points to; the camera that sees the exposed face square on looks along the normal, which works out to the plane's own elevation and its azimuth turned half a turn. `cameraForPlane` does that sum and `depthThrough` finds the depth that puts the plane through a point, both checked for all six sides in `planes.test.ts`.

### Regions

`findRegion` matches a query against each region's label and spoken name: exactly first, then by containment with case and underscores ignored. One hit is a match; several hits are an ambiguity, reported with the candidate names, unless one of them is exact. `SPOKEN_NAMES` is the AAL table in anatomical English (`Frontal_Inf_Tri_L` is `left inferior frontal gyrus, triangular part`), with a name generated from the label's parts for any label not in it.

## Tabs

Every page that connects says hello with an id, a title, its address and its state, and the server welcomes it with the id it will list the tab under. The id is kept in the tab's `sessionStorage`, which a browser scopes to one tab and keeps across reloads, so a reload arrives as the same id on a new socket and a second tab arrives as a new id. A duplicated tab is the exception: the browser copies its `sessionStorage`, so the copy arrives with the original's id while the original is still connected. The bridge keeps the original as it is and welcomes the copy with a spare id, the original's with `-2` on the end, which the copy keeps for its own reloads; both are then listed, and a call with neither chosen asks, as with any two tabs.

A page opened with `?tab=<id>` in its address takes that id instead, and keeps it in `sessionStorage` too, so its reloads and a later address without the parameter still arrive as it. A duplicate of such a tab is renamed by the server as any duplicate is, and keeps the spare id across its own reloads although its address still names the original. That is how an agent names a tab before it exists: `new_tab` makes up a UUID and returns it with the address to open, the person opens it, and every later call in the conversation passes the id as `tab` and reaches that tab whatever else is connected or chosen. An agent may make up any id itself and put it in the address the same way; `new_tab` only spares it the guessing and knows where the page is.

Which tab answers a call:

- **The call names a `tab`**: that one, if it is connected, else the call fails and lists the tabs. The choice made with `use_tab` is left as it was.
- **A tab chosen with `use_tab`**: that one, across its reloads. Once it is gone the next call fails and says so, and the choice ends.
- **One tab connected**: that one. If another went away in the last few seconds, it may be reloading, so the call fails and asks for a tab. If the only tab is itself reloading, the call waits for it; a tab chosen or opened meanwhile is for later calls only.
- **Several connected and none chosen**: the call fails and lists the tabs. Nothing is sent.
- **The tab reloads mid-call**: the call fails saying so. On the next call the bridge waits a few seconds for the same id to come back, then answers from it and puts a note at the top of the reply saying the tab reloaded and what its state was before and is now, so the agent knows the crosshair, plane and anything the app adds started over. The note is said once. A page that comes back on a new socket without reloading, after the server restarted or the socket dropped, says so in its hello and gets no note, since its scene is as it was.
- **No tab connected**: the call fails with `NO_APP` plus the server's `noTabHint`, so the agent can tell the person what to open.

Every answer says which tab gave it: `tab: {id, title}` in the JSON, or a line above it when the answer is a list. `list_tabs` marks as `bound` the tab a call without `tab` goes to, if there is one.

## Adding tools

Extra handlers on the page are more entries in the object passed to `AgentClient`; they receive the tool's arguments and return the JSON the agent sees, or throw to fail the call. Add their state to what the `state` callback returns and the reload note will cover it.

On the server, an `Extension` is a name and a `register(server, context)` that calls `server.registerTool` for each tool, answering through `context.answer(method, params, options)`, which forwards to the bound tab, or to the one `options.tab` names, and wraps the reply. Spread `TAB_ARG` into the tool's schema so an agent can name the tab for it as it does for the core tools:

```ts
import { z } from 'zod'
import { type Extension, TAB_ARG } from '@niivue/nv-mcp/server'

const light: Extension = {
  name: 'light',
  register(server, context) {
    server.registerTool(
      'set_light',
      { description: 'Turns the room light on or off.', inputSchema: { ...TAB_ARG, on: z.boolean() } },
      ({ tab, ...params }) => context.answer('set_light', params, { tab, lead: () => 'Done.' }),
    )
  },
}

startServer({ name: 'my-niivue-app', extensions: [light] })
```

`src/server/http.test.ts` drives a server with exactly that extension against `src/testing/fake-page.ts`, a page with no browser at all.

## Development

```bash
bunx nx build nv-mcp       # Build
bunx nx test nv-mcp        # Run the tests (bun test)
bunx nx typecheck nv-mcp   # Type-check
bunx nx lint nv-mcp        # Biome
bunx nx dev demo-mcp       # The demo page and its server together
```

## Part of the [NiiVue](https://github.com/niivue) ecosystem
