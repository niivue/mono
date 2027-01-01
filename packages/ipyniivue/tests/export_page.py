"""Writes the pages that widget.e2e.ts opens, from arrays, without a browser."""

import html
import pathlib
import sys

import numpy as np

from ipyniivue import NiiVue, SliceType, _export

out = pathlib.Path(sys.argv[1])
nv = NiiVue(height=300, backend="webgl2", slice_type=SliceType.RENDER)
vertices = np.array([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]) * 40
faces = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]


def red_to_blue(x: float) -> tuple[float, float, float, float]:
    return (1 - x, 0.0, x, 1.0)


nv.add_mesh_from_arrays(
    vertices,
    faces,
    layers=[{"values": np.zeros(len(vertices)), "colormap": red_to_blue, "cal_min": 0, "cal_max": 1}],
)
nv.set_mesh_layer_values(0, 0, (vertices[:, 2] > 0).astype(float))
page = nv.to_html(out / "page.html")
framed = f'<iframe width="700" height="320" srcdoc="{html.escape(page)}"></iframe>'
(out / "framed.html").write_text(framed)

# A signal annotation at y = -inf sits at the bottom of the graph, a string nowhere.
script = out / "probe.js"
script.write_text("export default { initialize({ model }) { window.y = model.get('y') }, render() {} }")
state = {"y": [float("-inf"), float("inf"), float("nan"), "-Infinity"]}
(out / "probe.html").write_text(_export.page(script, state, {}))
