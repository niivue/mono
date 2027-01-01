# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## ipyniivue (state of play)

Jupyter widget for the local `@niivue/niivue` package. Built on
[anywidget](https://anywidget.dev). Most of the API surface is
auto-generated from TypeScript; only a thin hand-written wrapper lives
in [src/ipyniivue/widget.py](src/ipyniivue/widget.py).

Read this before editing — the lifecycle and message-routing details
below were learned from concrete, hard-to-debug failures.

## Current status

Working:

- Widget mounts in JupyterLab.
- Constructor options reach NiiVue, including `backend="webgpu"|"webgl2"`.
- Python-to-JavaScript fire-and-forget commands queue in the browser
  and run in order after the canvas attaches.
- Web assets load with `nv.add_volume_from_url(...)` /
  `nv.add_mesh_from_url(...)`.
- `nv.download_bitmap(...)` queues NiiVue's `saveBitmap` and is the
  smoke-test signal used by automation.
- `await nv.wait_ready()` succeeds (browser-smoke-tested).
- Generated value-returning async methods (e.g. `get_crosshair_pos`)
  and `nv.on(event, ...)` callbacks work via the `_msg_outbox`
  workaround — keep payloads small and event volume low.

Recommended demo path: display, queue loads, queue bitmap. See
[examples/01_hello_volume.ipynb](examples/01_hello_volume.ipynb).

## Layout

```
scripts/codegen.ts           # AST walker + bundler. Produces all generated files.
api.generated.json           # Structured descriptor of the niivue API surface (committed)
src/ipyniivue/__init__.py    # Re-exports NiiVue, NIIVUE_EVENT_NAMES and the enums; `__version__`
src/ipyniivue/widget.py      # Hand-written subclass with on/off, helpers, dispatch
src/ipyniivue/_scene.py      # Which commands a new page needs (see "Scene replay")
src/ipyniivue/_export.py     # `to_html()` page
src/ipyniivue/_generated.py  # Auto-generated traitlets + command methods + event names + enums
src/ipyniivue/static/
  _widget.template.js        # Auto-generated reviewable JS (PROPS_*, EVENTS, lifecycle)
  widget.js                  # Auto-generated bundled JS (~3 MB; includes niivue) (gitignored — `bunx nx codegen ipyniivue` builds it)
examples/                    # 01_hello_volume.ipynb + ports of niivue demo HTMLs
tests/                       # Python and Bun unit tests (`nx test`); widget.e2e.ts renders in Chromium (`nx e2e`)
pyproject.toml               # Unified manifest: PEP 621 metadata, hatchling build, pixi env, ruff, mypy, pytest
```

## Codegen workflow

```bash
bunx nx codegen ipyniivue
```

Reads `packages/niivue/src/NV*.ts` and the niivue `dist/` build,
classifies every public member of `NVControlBase`, and emits:

- [api.generated.json](api.generated.json) — descriptor (review API
  changes here)
- [src/ipyniivue/_generated.py](src/ipyniivue/_generated.py) —
  traitlets + command methods + `NIIVUE_EVENT_NAMES`
- [src/ipyniivue/static/_widget.template.js](src/ipyniivue/static/_widget.template.js) —
  small reviewable JS template (PROPS_RW / PROPS_RO / EVENTS / lifecycle)
- [src/ipyniivue/static/widget.js](src/ipyniivue/static/widget.js) —
  Bun-bundled output that anywidget loads in the browser

Codegen depends on the niivue package being built first (declared in
[project.json](project.json) `dependsOn`).

Codegen extracts JSDoc `@param` and `@returns` tags from
`NVControlBase.ts` and emits NumPy-style docstrings (Parameters /
Returns sections) on the generated Python methods. Hand-written
wrappers in [widget.py](src/ipyniivue/widget.py) follow the same
format, including doctest-style `>>>` examples. Codegen-emitted
methods keep TS type strings as-is in the docstring (`string`,
`number`, `ColorMap | null`); hand-written wrappers use Pythonic
types (`str`, `bytes`, `pathlib.Path`). This split is intentional.

After Bun.build produces the bundle, codegen rewrites every
`new URL("assets/X", import.meta.url)` reference into a base64 `data:`
URL inlined into `widget.js`. anywidget serves the ESM via a `blob:`
URL that has no hierarchical base, so `new URL(..., import.meta.url)`
would throw at module init. This inlining is what pushes `widget.js`
to ~3 MB — fonts, matcaps, and other niivue `dist/assets/*` are
embedded in the bundle.

## Module-boundary exception

The workspace boundary checker ([nx-tools/check-boundaries.js](../../nx-tools/check-boundaries.js))
forbids Python projects from depending on TypeScript projects in
general — but **`ipyniivue` is explicitly allowed** via `PY_TO_TS_ALLOWED`.
Reason: the codegen pipeline bundles `@niivue/niivue` and
`@niivue/nv-ext-*` TypeScript outputs into the generated browser bundle
[src/ipyniivue/static/widget.js](src/ipyniivue/static/widget.js) that
ships inside the Python wheel. The TS dependency is a codegen-time
artifact, not a runtime call.

How the dependency surfaces in Nx's graph:

- The generated [_widget.template.js](src/ipyniivue/static/_widget.template.js)
  contains real `import { ... } from '@niivue/nv-ext-image-processing'`
  statements that Nx's `@nx/js` plugin picks up as a static project edge.
- `bunx nx graph` will show `ipyniivue -> nv-ext-image-processing` and
  `ipyniivue -> nv-ext-drawing`.
- The boundary checker accepts this edge because `ipyniivue` is in
  `PY_TO_TS_ALLOWED`.

**Unintended consequences to watch for:**

- `bunx nx affected` will run TypeScript-side checks when ipyniivue
  changes, because Nx now sees the cross-language edge. This is
  technically correct (a niivue API change can break the bundled JS)
  but means CI for ipyniivue-only changes runs more than the literal
  Python diff suggests.
- Adding more `@niivue/nv-ext-*` packages to the codegen bundle adds
  more graph edges automatically — no extra config needed beyond a
  `dependsOn` entry in [project.json](project.json) and a workspace
  symlink via this package's `package.json` devDependencies.
- If a future Python project (not ipyniivue) needs the same exception,
  add it explicitly to `PY_TO_TS_ALLOWED` — don't broaden the rule.
  The narrow allow-list is the design.

## Architecture: how messages move

### Python → JS commands

Every Python-to-JS command rides the synced `_msg_inbox` traitlet (a
list of `{seq, body}`), not raw `model.send`. Reason: ipywidgets
custom messages are dropped if Python sends them before the browser
view registers its handler. Demos call methods immediately after
`display(nv)`, so this race is the default. JS drains unseen
sequence numbers after `initialize`.

Commands ship as plain JSON bodies. `bytes` in the arguments (a `url` with
a `name`, or a layer's `values`) move to synced `Bytes` traits of their own
(`_slot_1`, ...), listed in the body's `_slots`; a `__ipyniivue_slot__` marker
takes their place. ipywidgets sends a slot as a binary
buffer, which JS turns into a `File` or `Float32Array`: cold-start safe, with no base64 and no
`wait_ready` ping-pong. Keep payloads out of `_msg_inbox`: every command
resends the whole unacknowledged inbox, and no ack arrives while a cell
runs.

The browser keeps a per-widget command queue. Each command awaits
the canvas mount promise before touching NiiVue, and async NiiVue
methods (e.g. `loadVolumes`) are awaited inside the queue so a
later `saveBitmap` runs only after the load completes. `_scene.py` tags
display commands and replacing loads with a `_role` and `_part`, so that a
newer `loadVolumes` or `loadMeshes` drops one still waiting. An untagged or
awaited command in between keeps both.

A synced `_msg_inbox_ack` Int trait pairs with `_msg_inbox`: JS
bumps it to the highest seq it has drained, and Python observes it
to prune `_msg_inbox` items with `seq <= ack` and to empty their slots
for reuse. Without this trim, payloads would stay in trait state until
the kernel restarts.

#### Scene replay

A reloaded page or second tab starts with a raised `_msg_inbox_ack` and
without the commands behind it. It sends `kind: "replay"` with a page id, and
Python answers with one `__replay__` command holding `_scene.py`'s log, which
other pages ignore (`_page`). Until then the page holds back what it finds in
the inbox; commands marked `_kept` (their seq) are in the log and run only from there,
which also answers a caller awaiting one.
`to_html()` puts the same command in the inbox of a stand-in model.

The log drops what later commands undo. It must replay to the same scene, so
commands that depend on earlier ones (`_STEPS`, `_FRAME`, `_SIDE_EFFECTS`) are
not merged, and a removed item is deleted as if never loaded. Nothing is
dropped for a load until the browser reports that it worked (`kind: "sync"`
with the command's `_id`), as NiiVue keeps the old volumes when a load
fails; a failed mesh load reports the new meshes it `kept`.
The crosshair is replayed as the `crosshair_pos` fraction, which the shim
updates after each command; a command in mm stays only until then.

Known limit: after `load_image`, `load_document` or a reorder, Python cannot
tell which part a command changed, so it keeps more than the scene needs:
stepping with `load_image` keeps every image, and `load_volumes` does not.
To fix it, let the `sync` report name the part that `loadImage` replaced.

When NiiVue gains a command that changes the scene, add it to `_scene.py`, or
it is lost on reload.

#### Optional arguments: omitted vs explicit `None`

Codegen-emitted methods default optional parameters to an internal
`_UNSET` sentinel (not `None`). `_make_args(...)` trims trailing
`_UNSET` values and converts interior ones to a JSON-safe marker
(`{"__ipyniivue_undefined__": true}`); the JS shim's
`coerceCommandArgs` maps that marker back to JavaScript `undefined`
so NiiVue's TypeScript default-parameter values apply. Explicit
`None` still serializes as JSON `null` and reaches NiiVue verbatim,
which is the right behavior when a caller deliberately wants the
"clear this value" semantic. So `nv.save_document()` calls with no
args (NiiVue picks the default filename); `nv.save_document(None)`
explicitly passes `null`.

### JS → Python responses and events

Use the synced `_msg_outbox` List traitlet, **not** `model.send`. Items stay
in it until Python raises `_msg_outbox_ack`, because a frontend (Colab with a
busy kernel, for one) can merge several state updates into the last. Colab
also drops whatever a background task sends after its cell ends, so there the
browser polls each second and Python resends `_msg_inbox` and its slots from
the handler.
When this was found (Python 3.13, JupyterLab 4.4.x, ipywidgets 8.1.x,
anywidget 0.9.x) raw `model.send` from JS succeeded JS-side but
vanished before reaching Python's `on_msg`. State-update sync via
the trait channel is reliably delivered.

Python's [widget.py](src/ipyniivue/widget.py) observes
`_msg_outbox` and routes the body into `_dispatch_message`, which
handles five kinds:

- `kind: "response"` — resolves a `Future` parked in `_pending` by
  `_request(...)`. Used by codegen-emitted async methods and
  `wait_ready`.
- `kind: "event"` — fans out to callbacks registered via `nv.on(...)`.
  Validated against `NIIVUE_EVENT_NAMES`, which lists the widget's own
  events (`WIDGET_EVENTS`) and the forwarded NiiVue events — codegen excludes the names in
  `SKIP_EVENT_FORWARDING` so subscribing to a silenced event raises
  `ValueError` rather than silently never firing.
- `kind: "error"` — a failed load command (`LOAD_COMMANDS` in codegen).
  Python raises the `loadError` event, or without a callback prints
  `[ipyniivue] <source>: <name>: <message>` to stderr.
- `kind: "replay"` — see "Scene replay".
- `kind: "sync"` — ignored; its `seq` lets Python acknowledge a mirrored
  property sent without an event, and an `id` says how a command went.

`SKIP_EVENT_FORWARDING` in the JS template silences high-frequency
internal events (`canvasResize`, `slicePointerMove`, `viewAttached`,
`viewDestroyed`)
that fire tens to hundreds of times per second during mount and
flood the WebSocket. Other events reach Python only while `nv.on` holds
a callback for them (`_subscribed_events` trait); `locationChange`,
`azimuthElevationChange` and `clipPlaneChange` also skip the read-only
sync. Event payloads are also passed through
`toJsonSafe` with size caps (`TJS_TYPED_MAX = 1024`,
`TJS_ARRAY_MAX = 4096`) — events like `volumeLoaded` carry the full
voxel buffer in their detail, and serializing 50 MB across the comm
disconnects the kernel.

Command responses run `toJsonSafe` in `response` mode, with a
binary fallback: `Uint8Array`, other large typed arrays and `ArrayBuffer` results are
encoded as `{"__ipyniivue_binary__": true, data: <base64>, byteLength,
dtype}` instead of being truncated. Python's `_decode_js_value` in
[widget.py](src/ipyniivue/widget.py) walks the response and turns
those wrappers back into `bytes`, so paths like
`await nv.serialize_document()` return real bytes rather than a
truncated `null`. The outbox and pending mirrored traits share a 10 MB budget until
acknowledged: a reply that would exceed it is sent as an error instead,
and an event or mirrored property that would exceed it is dropped with a
console warning (Jupyter's server closes the kernel connection on a
WebSocket message over 10 MiB). A WebGL2 viewer closed for over a second
frees its GPU context; an awaited command then gets an error after 5
seconds and drops its payload, as it does when the viewer could not
start, and the others wait for the next view. The event sanitizer keeps
the conservative caps because event traffic is much higher-volume than
command responses.

After every successful command, the JS shim runs
`syncReadOnlyProperties()`: it walks `PROPS_RO`, compares the live
NiiVue values against the model state via `JSON.stringify`, and
pushes any diffs back through `model.set` / `save_changes`. This
keeps read-only traitlets such as `colormaps`, `volume_transforms`,
and `selected_annotation` aligned with the live scene instead of
only reflecting the initial render seed.

### Read-write properties

`PROPS_RW` traits sync both ways:

- Python to JS: a `change:<trait>` observer sets the NiiVue property
  once mounted.
- First attach: every non-null RW trait is set on NiiVue unless it
  already matches (JSON), because the constructor ignores options it
  does not know (`customData`, `slideTool`, ...). Then RW and RO values
  are seeded back into Python.
- JS to Python: a NiiVue `change` event for an RW property (a document
  load, say) writes the getter's value into its trait, flushed by that
  event's `sendToPython`, or by a `sync` message if the event is not
  sent. `state.fromViewer` stops the observer writing
  that copy back. A property NiiVue changes without a `change` event
  stays stale in Python.
- RW trait sync calls `toJsonSafe(v, undefined, true)`: no array caps,
  since `customData` is the user's own value. Events and RO sync keep
  the caps.

### anywidget lifecycle gotchas

- `initialize(model)` runs once per Python instance. Do model-level
  wiring there (msg handlers, change observers, NiiVue event
  listeners). Doing this in `render` causes per-view re-registration
  and breaks message routing — this is the bug that ate hours.
- `render(model, el)` may run multiple times per model. Keep it to
  DOM work (canvas, `nv.attachToCanvas`). When the last view closes, its
  cleanup gives up the WebGL context after 1 s; showing the widget again
  rebuilds the view.
- `key_events` makes the viewer's box focusable and sets
  `data-lm-suppress-shortcuts` on it: JupyterLab handles keys in the capture
  phase, before the box's own listener can stop them.
- The `model` proxy passed to `initialize` and `render` is **not**
  guaranteed to be object-identity equal. Per-widget runtime state
  is keyed by `_viewer_id` in a page-wide `Map`
  (`globalThis.__ipyniivue_viewers`). `_anywidget_id` names the class,
  so viewers sharing one module (marimo) would collide. Keying by the
  proxy itself can leave `render` waiting on a never-initialized
  state object — a blank container with no canvas and no console
  error.
- The Python `__init__` stashes `_outbox_handler` as a strong
  reference on the instance because some traitlets setups have
  flaky observer registration with bound methods.

## Backend selection

```python
NiiVue()                  # NiiVue default: WebGPU with WebGL2 fallback
NiiVue(backend="webgpu")  # request WebGPU
NiiVue(backend="webgl2")  # request WebGL2 (use for headless smoke tests)
```

`backend` is getter-only in NiiVue, so codegen treats it as a
constructor-only option (`CONSTRUCTOR_PROPS` in the JS template)
that is forwarded into `new NiiVue(opts)` rather than synced.

Pin `backend="webgl2"` for browser automation. Headless Chromium
runs WebGL2 through SwiftShader without flags; WebGPU usually needs
flags, a hardware adapter, or platform-specific configuration.

## What does *not* work / things to avoid

- Don't gate volume or mesh loading on `await nv.wait_ready()`. The
  browser command queue already serializes commands behind the
  canvas mount promise. This applies to buffer-carrying loads too
  (`add_volume_from_path`, `add_volume_from_bytes`,
  `add_volume_from_array`, and the mesh equivalents) — they ride the
  same synced `_msg_inbox` queue as URL loads and do not need a
  `wait_ready` round-trip. `wait_ready` is fine as a mount
  confirmation for code that genuinely needs it. When a
  load fails, the canvas stays blank but Python prints the reason to
  stderr — check the kernel log when a load looks silently dropped.
- Don't lean on `nv.on(...)` as a control path. Event delivery works
  but is bandwidth-limited; high-frequency events or large payloads
  will make the comm unreliable. Use Python `ipywidgets` controls
  (sliders, dropdowns) that drive Python→JS updates instead — most
  of the example notebooks follow this pattern.
- Generated value-returning methods decode binary command responses
  (typed arrays / `ArrayBuffer`) into Python `bytes`, so programmatic
  export paths like `await nv.serialize_document()` are fine up to about
  7 MB; larger ones raise (`nv.save_document` downloads any size). Plain
  JSON-shaped responses still need to be reasonably small — the trait
  channel will move them but it is not a bulk-data pipe.
- Don't expect `jupyter execute` (or the `smoke` Nx target via
  `nbconvert --execute`) to validate browser rendering. It runs the
  Python cells but never starts a browser, so `download_bitmap`
  produces no file. `bunx nx e2e ipyniivue` checks rendering; use a
  Playwright-driven JupyterLab session for the bitmap download (see
  "Headless bitmap smoke test" below).

## Skipped properties (no Python traitlet)

The codegen walker skips `NVControlBase` properties whose TS types are
non-serializable JS handles. Reach the main ones through
auto-generated command methods or hand-written helpers in
[widget.py](src/ipyniivue/widget.py):

| Property | Use these methods |
| --- | --- |
| `volumes` | `add_volume_from_url`, `add_volume_from_path`, `add_volume_from_bytes`, `add_volume_from_array`, `load_volumes`, `add_volume`, `remove_volume`, `remove_all_volumes`, `set_volume` |
| `meshes` | `add_mesh_from_url`, `add_mesh_from_path`, `add_mesh_from_bytes`, `add_mesh_from_arrays`, `set_mesh_layer_values`, `load_meshes`, `add_mesh`, `remove_mesh`, `remove_all_meshes`, `set_mesh` |
| `drawingVolume` | `load_drawing`, `create_empty_drawing`, `close_drawing`, `draw_undo`, `draw_redo` |
| `annotations` | `add_annotation`, `remove_annotation`, `clear_annotations`, `get_annotations_json` |
| `annotationStyle` | individual `annotation_*` reactive props |
| `customLayout` | `clear_custom_layout` |
| `volumeTransform` | `apply_image_transform`, `get_volume_transform_info` |

The walker also skips methods that require browser-only handles or
function-bearing JS objects: `attachToCanvas`, `createExtensionContext`,
`loadFiles`, `registerVolumeTransform`, and `useLoader`. The JS template's
`render(model, el)` calls `nv.attachToCanvas(...)` directly on the
canvas it creates, so no Python entry point is needed. Extension
features are exposed through hand-written wrappers in
[widget.py](src/ipyniivue/widget.py) — `apply_image_transform`,
`interpolate_drawing_slices`, `find_drawing_boundary_slices`, and friends — that
construct the extension context inside the JS bundle and call into it.
External loader and transform registration still need explicit
browser-side plugin support before they can be exposed safely to
Python.

### Two paths to `saveBitmap`

Both exist intentionally:

- `nv.download_bitmap(filename, quality)` — hand-written in
  [widget.py](src/ipyniivue/widget.py). Fire-and-forget; queues a
  `saveBitmap` command and returns immediately. This is the demo /
  smoke-test path.
- `await nv.save_bitmap(filename, quality)` — codegen-emitted async.
  Goes through `_request` / `_msg_outbox` and resolves with whatever
  NiiVue's `saveBitmap` returns. Use only when you need the return
  value; the response path adds the `_msg_outbox` round-trip.

## Notebook hygiene (read before committing)

### Strip executed outputs from `.ipynb` files

Always remove cell outputs before committing example notebooks.
JupyterLab stores widget views as cell outputs containing
`application/vnd.jupyter.widget-view+json` and a transient
`model_id`. On a later open, JupyterLab tries to restore that
output before the kernel has a matching live model and shows:

```text
Error: widget model not found
```

Setting `saveState` to `false` suppresses `metadata.widgets` but
not normal cell outputs. Strip outputs explicitly:

```bash
jupyter nbconvert --clear-output --inplace examples/*.ipynb
```

Smoke runs that need to keep their executed copy must write to
`/tmp` or another scratch directory (the `smoke` Nx target already
does this with `--output-dir /tmp`).

Stray scratch notebooks (e.g. `Untitled.ipynb`) and
`.ipynb_checkpoints/` should not be committed. JupyterLab's
auto-checkpoint directory is already in the workspace `.gitignore`;
`Untitled.ipynb` and macOS `.DS_Store` files appear regularly in this
working tree and should be deleted, not committed.

### Headless bitmap smoke test

[examples/01_hello_volume.ipynb](examples/01_hello_volume.ipynb)
is the canonical end-to-end check. Drive it with
`backend="webgl2"` from a headless browser to verify a real PNG is
produced:

1. Start JupyterLab with `ipyniivue` installed (`pip install -e .`)
   or on `PYTHONPATH`.
2. Open `examples/01_hello_volume.ipynb` with Playwright Chromium.
3. Run all cells.
4. Accept the `ipyniivue-smoke.png` download and validate it is a
   non-empty PNG.

The browser must actually render — `saveBitmap` reads pixels from
the live canvas. Plain `jupyter execute` / the `smoke` Nx target
runs Python only and cannot validate this path.

### Generated files in version control

Three of the four codegen outputs are committed; the bundled
`widget.js` is gitignored.

| File | Committed? | Why |
| --- | --- | --- |
| `api.generated.json` | yes | API diffs surface here per niivue release |
| `src/ipyniivue/_generated.py` | yes | reviewable Python API surface |
| `src/ipyniivue/static/_widget.template.js` | yes | reviewable JS template (lifecycle, command routing) |
| `src/ipyniivue/static/widget.js` | **no** | bundled, niivue inlined; not reviewable |

**`widget.js` is required at runtime** — anywidget's `_esm` field
points to it. After cloning, run `bunx nx codegen ipyniivue` once
before `pip install -e .` (or before opening any example notebook).
The codegen target is fast (~3s) and cached by Nx. CI pipelines
that exercise the widget should include the codegen step before any
notebook execution.

This split keeps the repo lean (a single niivue refresh used to
churn ~3 MB of binary diff) while preserving the reviewable
artifacts as a record of API change. The Publish ipyniivue workflow runs
codegen, then builds the wheel and sdist with `widget.js` inside. The
notebooks' Colab cells pin the version: update them with it.

## Commands

```bash
bunx nx codegen ipyniivue          # Regenerate api.generated.json + Python + JS
bunx nx lint ipyniivue             # Biome (scripts/, tests/) + ruff (src, scripts, examples)
bunx nx run ipyniivue:format       # Auto-fix Biome + ruff formatting
bunx nx typecheck ipyniivue        # tsc --noEmit on scripts/, mypy on src/
bunx nx test ipyniivue             # bun test + pytest against tests/
bunx nx build ipyniivue            # hatchling wheel + sdist into dist/
bunx nx e2e ipyniivue              # Renders widget.js in Chromium
bunx nx smoke ipyniivue            # Python-only nbconvert; verifies imports
                                   # and Python construction don't raise.
                                   # Does NOT validate browser rendering or
                                   # produce a bitmap — see the headless
                                   # smoke section above for the real check.
pip install -e .                   # Local dev install (from this directory)
pixi install -e dev                # Provision the Nx-invoked tool env
                                   # (ruff/mypy/pytest/hatchling)
pixi install -e notebook           # dev + Jupyter stack (smoke, lab)
jupyter lab --no-browser           # Manual inspection
```

The `lint`, `format`, `typecheck`, `test`, `build`, and `smoke` Nx
targets wrap their Python tools (ruff/mypy/pytest/hatchling) via
[scripts/pixi-or-skip.ts](scripts/pixi-or-skip.ts) (a cross-platform Bun
wrapper, so it works on Windows too): when `pixi` is on
`PATH` they run under `pixi run -e dev` (`smoke`: `-e notebook`, the
dev tools plus the Jupyter stack) and enforce normally (CI
installs pixi via setup-pixi); when `pixi` is absent the Python step is
**skipped with a notice and the target still succeeds**, so a
TypeScript-only contributor's `nx run-many` does not hard-fail on this
Python project. Biome and `tsc` are invoked via `bunx` and always run
(no Python requirement). To actually exercise the Python checks
locally, provision the env first with `pixi install -e dev`.

If JupyterLab restores stale widget state during dev:

```bash
rm -rf ~/.cache/jupyter ~/.local/share/jupyter/runtime
```

## Related

- [packages/niivue](../niivue) — the underlying TypeScript library
  that codegen reads and bundles.
- [README.md](README.md) — user-facing install and usage docs.
- [examples/README.md](examples/README.md) — table of notebook ports.
