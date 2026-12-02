# Fonts

NiiVue renders text with MSDF (multi-channel signed distance field) atlases: a
`.json` metrics file + `.png` atlas pair.

Only `ubuntu` (ASCII plus µ μ ° ± ² ³) is bundled. Its files live once, in
`packages/uikit/src/fonts/`; uikit inlines them (`UBUNTU_FONT_METRICS`,
`UBUNTU_FONT_ATLAS`) and core's `src/assets/fonts/ubuntu.ts` builds the default
font from them, so a rebuilt atlas reaches both packages. Community atlases — including CJK-capable fonts like Poem —
live at [niivue/fonts](https://github.com/niivue/fonts) and are fetched on
demand via `setFontFromUrl` (see `examples/font.html`). Use its `fonts/v2/`
atlases (distance range 16 at size 40, as the bundled one); `fonts/` keeps the
original range-2 atlases for older NiiVue releases.

## Swapping fonts at runtime

Use `nv1.setFont(font)` for a bundled, in-memory atlas. Use
`nv1.setFontFromUrl({ atlas, metrics })` to fetch a PNG+JSON pair from URLs —
the options-object signature prevents silently transposing the two URLs. Both
rebuild the view because the atlas texture is GPU-owned. Remote atlases go
through `applyCORS()` in `src/NVLoader.ts`, so the host must send
`Access-Control-Allow-Origin`.

## Regenerating an atlas

New atlases can be built with [msdfgen](https://github.com/chlumsky/msdfgen).
For example, a minimal CJK showcase using the open-source
[Noto Sans Simplified Chinese](https://fonts.google.com/noto/specimen/Noto+Sans+SC?preview.script=Hans):

```
msdf-atlas-gen -font NotoSansSC-Regular.ttf -charset charset.txt -type msdf \
  -size 40 -emrange 0.4 -errorcorrection distance-fast -square4 -yorigin bottom \
  -nokerning -format png -json Poem.json -imageout raw.png
zopflipng --iterations=15 --filters=01234mepb raw.png Poem.png
```

`charset.txt` should contain the glyphs to include, e.g.:

```
"\"\\ ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz1234567890!`?'.,;:()[]{}<>|/@^$-%+=#_&~*°±²³µμ天地玄黄麻雀虽小"
```

Include the unit symbols `°±²³µμ` if the font has them. These settings were
tuned on Ubuntu Medium, so check each new font at the sizes you use. A large
charset (CJK) needs a larger atlas, so check its size and GPU memory too.

**Preferred: host on a CDN and fetch on demand.** Upload the resulting
`.json` + `.png` to a CORS-enabled host and load them via
`nv1.setFontFromUrl({ atlas, metrics })` — the way `examples/font.html`
pulls fonts from the [niivue/fonts](https://github.com/niivue/fonts)
community repository. This keeps your library tarball lean and lets you
update atlases without re-publishing.

**Bundling alternative (an app's own font):** import the pair with your
bundler and pass it to `setFont`; `parseFont` (from `@niivue/uikit`) reads
the JSON:

```js
import { parseFont } from '@niivue/uikit'
import json from './MyFont.json'
import atlasUrl from './MyFont.png' // a URL or data: URL from your bundler

await nv1.setFont({ metrics: parseFont(json), atlasUrl })
```

The library bundles only `ubuntu`, kept in `packages/uikit/src/fonts/` (see
below).

## Rebuilding the bundled atlas

The bundled atlas is [Ubuntu Medium](https://github.com/google/fonts/tree/main/ufl/ubuntu).
Its range reaches 0.2 em either side of the edge, so small text is antialiased
and an outline within it is one grown copy, otherwise eight offset copies. A
wider range makes large text less accurate. 40 px keeps plain text closer to
the font's shapes than the old 57 px atlas up to 47 device px, for similar GPU
memory. `distance-fast` removes a dark dot seen inside the 4 of a 28 px atlas;
`distance-full` falls back to it unless you add `-noscanline`.
`charset.txt` is ASCII plus `°±²³µμ` (both U+00B5 and U+03BC). Write the result
to `packages/uikit/src/fonts/ubuntu.{png,json}`, then review the render references.

```
msdf-atlas-gen -font Ubuntu-Medium.ttf -charset charset.txt -type msdf -emrange 0.4 \
  -size 40 -errorcorrection distance-fast -square4 -yorigin bottom -format png -json raw.json -imageout raw.png
jq 'del(.kerning, .atlas.distanceRangeMiddle) | walk(if type == "number" then (. * 1e5 | round) / 1e5 else . end)' \
  raw.json > ubuntu.json
zopflipng --iterations=15 --filters=01234mepb raw.png ubuntu.png
```

Compress the PNG losslessly. Use `msdf`, not `mtsdf`: some browser image loads
premultiply by alpha, which holds distance in an `mtsdf` atlas.
