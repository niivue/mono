# ipyniivue

View medical images, meshes and tractography in Python notebooks with
[NiiVue](https://niivue.com). Works in JupyterLab, VS Code, Google Colab and
marimo.

[![Slices and a tract in a notebook](https://niivue.com/docs/img/gallery/python-layout.webp)](https://niivue.com/docs/notebooks/)

**[Python examples](https://niivue.com/docs/notebooks/)** |
**[Documentation](https://niivue.com/docs/packages/ipyniivue/)**

## Install

Version 3 is a release candidate, so ask for it by name:

```bash
pip install --upgrade --pre ipyniivue
```

Add `[arrays]` to load NumPy arrays: `pip install --upgrade --pre "ipyniivue[arrays]"`.

## Use

```python
from IPython.display import display
from ipyniivue import NiiVue

nv = NiiVue(is_colorbar_visible=True)
display(nv)

nv.add_volume_from_url(
    "https://data.niivue.com/mni152.nii.gz",
    cal_min=30,
    cal_max=80,
)
```

## Coming from version 2

Version 3 has a new API. See
[Moving from version 2](https://niivue.com/docs/packages/ipyniivue/#moving-from-version-2),
or keep the old one with `pip install "ipyniivue<3"`.

## Develop

The widget's JavaScript is generated from the NiiVue sources in the
[niivue/mono](https://github.com/niivue/mono) repository. With
[Bun](https://bun.sh) and [Pixi](https://pixi.sh):

```bash
bun install
bunx nx codegen ipyniivue              # after any change to NiiVue
bunx nx e2e ipyniivue                  # renders the widget in Chromium
cd packages/ipyniivue
pixi run -e notebook lab               # JupyterLab with this package
```

[CLAUDE.md](https://github.com/niivue/mono/blob/main/packages/ipyniivue/CLAUDE.md)
explains the design. To release, set the version in `pyproject.toml` and
the notebooks' Colab cells, update the install steps in `docs/index.mdx`,
merge, and run the **Publish ipyniivue** workflow
with **publish** ticked (without it, the workflow only builds and checks).
