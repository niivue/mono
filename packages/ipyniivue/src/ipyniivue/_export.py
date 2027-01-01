"""A viewer as one HTML page, which needs neither a kernel nor a server."""

from __future__ import annotations

import base64
import gzip
import json
import pathlib
from typing import Any

# The data is base64, so no template engine or HTML parser finds a tag in it.
# The model answers the widget as the kernel would: see `initialize` in the JS.
_PAGE = """<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>NiiVue</title><style>body { margin: 0 }</style></head>
<body>
<div id="viewer"></div>
<script type="module">
const decode = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const gunzip = (text) =>
  new Response(new Blob([decode(text)]).stream().pipeThrough(new DecompressionStream("gzip")))
const load = async (text) => {
  const code = new Blob([await gunzip(text).blob()], { type: "text/javascript" })
  return (await import(URL.createObjectURL(code))).default
}
const values = await load("@STATE@")
const files = @FILES@
for (const name in files) values[name] = decode(files[name])
const model = {
  get: (name) => values[name],
  set(name, value) {
    values[name] = value
    if (name === "_msg_outbox") values._msg_outbox_ack = value.at(-1)?.seq ?? 0
  },
  save_changes() {},
  send() {},
  on() {},
  off() {},
}
const widget = await load("@SCRIPT@")
await widget.initialize({ model })
await widget.render({ model, el: document.getElementById("viewer") })
</script>
</body>
</html>
"""


def page(script: pathlib.Path, state: dict[str, Any], files: dict[str, bytes]) -> str:
    """Build the page from the widget's script, its trait values and its files."""

    def pack(data: bytes) -> str:
        return base64.b64encode(gzip.compress(data, mtime=0)).decode("ascii")

    encoded = {name: base64.b64encode(data).decode("ascii") for name, data in files.items()}
    # A script, as Python writes NaN and Infinity, which are not JSON.
    values = f"export default {json.dumps(state)}"
    return (
        _PAGE.replace("@STATE@", pack(values.encode()))
        .replace("@SCRIPT@", pack(script.read_bytes()))
        .replace("@FILES@", json.dumps(encoded))
    )
