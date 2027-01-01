"""Hand-written wrapper class for the NiiVue widget.

Inherits the auto-generated reactive properties and command methods from
`_generated.py`. Adds:

  * a stable public class name (`NiiVue`)
  * the `_esm` / `_css` paths anywidget needs to load the JS bundle
  * `on()` / `off()` for subscribing to NiiVue events from Python (the JS
    side writes event bodies to the synced `_msg_outbox` trait as
    `{kind: "event", name, detail}`; this class observes the trait and
    routes the body to user callbacks, validating event names against
    the auto-generated `NIIVUE_EVENT_NAMES` set)
  * Pythonic load helpers (``add_volume_from_url``, ``add_mesh_from_url``)
    that translate snake_case kwargs to NiiVue's camelCase option names
  * the scene so far, replayed to a page that starts without it and written
    out by ``to_html()``
  * notes on skipped JS object handles (volumes, meshes, drawingVolume,
    annotations, etc.) and the method-based API to reach them
"""

from __future__ import annotations

import asyncio
import base64
import itertools
import pathlib
import struct
import sys
import traceback
import uuid
import zlib
from collections.abc import Callable, Iterable
from typing import Any

import anywidget
import traitlets

from ipyniivue import _export
from ipyniivue._generated import NIIVUE_EVENT_NAMES, _GeneratedNiiVue
from ipyniivue._scene import Scene, is_reported, queue_role

_HERE = pathlib.Path(__file__).parent
_STATIC = _HERE / "static"


class NiiVue(_GeneratedNiiVue):
    """A NiiVue widget for Jupyter.

    Reactive properties (e.g. ``is_colorbar_visible``, ``slice_type``,
    ``crosshair_pos``) are kept in sync with the JS view automatically;
    set them like any traitlet.

    Methods send command messages to the JS view. Use them for actions
    that don't have an obvious "set this value" form, e.g. loading
    volumes, undoing a drawing stroke, saving a screenshot.

    Subscribe to NiiVue events with :meth:`on`. Available event names are
    in :data:`NIIVUE_EVENT_NAMES`.
    """

    _esm = _STATIC / "widget.js"
    # No CSS yet; anywidget treats _css as optional.
    _subscribed_events = traitlets.List(traitlets.Unicode(), default_value=[]).tag(sync=True)

    # Tells viewers apart in the browser; see STATE in the JS template.
    _viewer_id = traitlets.Unicode().tag(sync=True)
    height = traitlets.Int(600, min=1).tag(sync=True)
    """Height of the viewer in pixels. The width follows the notebook."""

    key_events = traitlets.List(traitlets.Unicode()).tag(sync=True)
    """Keys sent to Python as ``keyDown`` events while the viewer has focus,
    named as in JavaScript: ``["s", "ArrowLeft"]``. The notebook does not see
    them."""

    keep_scene = traitlets.Bool(True)
    """Keep what was loaded, files included, so that a reloaded page and
    :meth:`to_html` can show it. Set to False to save memory."""

    @traitlets.default("_viewer_id")
    def _default_viewer_id(self) -> str:
        return uuid.uuid4().hex

    def __init__(self, **kwargs: Any) -> None:
        unknown = [name for name in kwargs if not self.has_trait(name)]
        if unknown:
            raise TypeError(f"NiiVue() got unexpected arguments: {', '.join(unknown)}")
        super().__init__(**kwargs)
        self._event_callbacks: dict[str, list[Callable[[Any], None]]] = {}
        # Request/response infrastructure for value-returning methods.
        # Each outbound `_request()` allocates a monotonic id and parks a
        # Future in `_pending`; `_dispatch_message` routes the response.
        self._pending: dict[int, asyncio.Future[Any]] = {}
        self._req_counter = itertools.count(1)
        self._inbox_counter = itertools.count(1)
        self._scene = Scene()
        self._colormaps: set[str] = set()
        # Byte slots (see _pack) free for reuse, and how many exist.
        self._free_slots: list[str] = []
        self._slot_count = 0
        # JS-to-Python: state-update channel via `_msg_outbox`. See the trait's
        # docstring in _generated.py. We use a closure (not a bound method)
        # because some traitlets setups have flaky observer-registration
        # behavior with bound methods, and stash an explicit strong
        # reference on the instance to be safe.

        def _outbox_handler(change: Any) -> None:
            for item in change["new"]:
                if item["seq"] > self._msg_outbox_ack:
                    # Before the callback, which may send and so re-enter.
                    self._msg_outbox_ack = item["seq"]
                    self._dispatch_message(item["body"])

        self._outbox_handler = _outbox_handler  # strong ref
        self.observe(_outbox_handler, names=["_msg_outbox"])

        # Colab polls for commands it dropped. Once each: they can be large.
        resent = 0

        def _poll_handler(_widget: Any, content: Any, _buffers: Any) -> None:
            nonlocal resent
            last = self._msg_inbox[-1]["seq"] if self._msg_inbox else 0
            if isinstance(content, dict) and last > max(content.get("inbox_seen", last), resent):
                resent = last
                slots = [s for i in self._msg_inbox for s in i["body"].get("_slots", [])]
                self.send_state(["_msg_inbox", *slots])

        self.on_msg(_poll_handler)

        # Inbox pruning: JS bumps `_msg_inbox_ack` after each drain pass;
        # we trim acknowledged items so a session's worth of
        # payloads from add_volume_from_bytes etc. doesn't pin memory in
        # trait state. The JS side dedupes by `state.lastInboxSeq` so the
        # trim-induced trait change is a no-op there.
        def _ack_handler(change: Any) -> None:
            ack = change.get("new") if isinstance(change, dict) else None
            if not isinstance(ack, int) or ack <= 0:
                return
            current = self._msg_inbox
            if not isinstance(current, list) or not current:
                return
            pruned = [
                item
                for item in current
                if not (isinstance(item, dict) and item.get("seq", 0) <= ack)
            ]
            if len(pruned) != len(current):
                self._msg_inbox = pruned
                for item in current:
                    if item["seq"] > ack:
                        continue
                    for slot in item["body"].get("_slots", []):
                        setattr(self, slot, b"")
                        self._free_slots.append(slot)

        self._ack_handler = _ack_handler  # strong ref
        self.observe(_ack_handler, names=["_msg_inbox_ack"])

    def send(self, content: Any, buffers: list[bytes] | None = None) -> None:
        """Send a widget command through the synced inbox.

        Every Python-to-JS command rides ``_msg_inbox`` as JSON, with file
        bytes in traits of their own (see :meth:`_pack`).
        ipywidgets custom messages are dropped if Python sends them before
        the browser view has registered its handler — and demos call
        methods immediately after ``display(nv)`` — so the synced trait is
        what makes that race survivable. The JS side drains any unseen
        sequence numbers once it initializes.
        """
        if not (isinstance(content, dict) and isinstance(content.get("cmd"), str)):
            super().send(content, buffers=buffers)
            return
        cmd = content["cmd"]
        args = self._resolve(content.get("args", []))
        slots: dict[str, bytes] = {}
        body = {**content, **queue_role(cmd), "args": _pack(args, slots, self._take_slot)}
        seq = next(self._inbox_counter)
        if self.keep_scene and self._scene.add(cmd, args, seq):
            body["_kept"] = seq
            if is_reported(cmd):
                body["_id"] = seq
        self._post(seq, body, slots)

    @traitlets.observe("keep_scene")
    def _forget_scene(self, _change: Any) -> None:
        self._scene = Scene()
        self._colormaps = set()  # so that the new scene gets them

    def _post(self, seq: int, body: dict[str, Any], slots: dict[str, bytes]) -> None:
        if slots:
            body["_slots"] = list(slots)
        for slot, data in slots.items():
            setattr(self, slot, data)
        self._msg_inbox = [*self._msg_inbox, {"seq": seq, "body": body}]

    def _take_slot(self) -> str:
        """Name a free trait for file bytes.

        ipywidgets sends a ``bytes`` trait as a binary buffer, which JS
        receives as a ``DataView``: no base64, and safe to send before the
        view exists. Raw ``model.send(buffers=[...])`` is not: it is dropped
        until the view has registered its handler. The bytes stay out of the
        inbox because each command sends the whole inbox again until JS
        acknowledges it, which it cannot do while a cell runs.
        """
        if self._free_slots:
            return self._free_slots.pop()
        self._slot_count += 1
        slot = f"_slot_{self._slot_count}"
        # Created empty: a trait keeps its default for good.
        self.add_traits(**{slot: traitlets.Bytes().tag(sync=True)})
        return slot

    def _resolve(self, value: Any) -> Any:
        """Copy arguments, with colormap objects registered and named."""
        if isinstance(value, (bytearray, memoryview)):
            return bytes(value)
        if isinstance(value, (list, tuple)):
            return [self._resolve(v) for v in value]
        if hasattr(value, "tolist"):  # NumPy arrays and numbers
            return value.tolist()
        if not isinstance(value, dict):
            return value
        out = dict(value)
        diverging = out.pop("diverging", False)
        cmap = out.get("colormap")
        if diverging:
            if not callable(cmap):
                raise TypeError("diverging=True needs a matplotlib Colormap as colormap")
            out["colormap"] = self._register_colormap(cmap, "_pos", 0.5, 1.0)
            out["colormapNegative"] = self._register_colormap(cmap, "_neg", 0.5, 0.0)
        for key in ("colormap", "colormapNegative"):
            if callable(out.get(key)):
                out[key] = self._register_colormap(out[key])
        return {k: self._resolve(v) for k, v in out.items()}

    def _register_colormap(
        self,
        cmap: Callable[[float], Any],
        suffix: str = "",
        start: float = 0.0,
        stop: float = 1.0,
    ) -> str:
        """Send a matplotlib colormap, or half of one, and return its name."""
        colors = [cmap(start + (stop - start) * i / 255) for i in range(256)]
        lut = {
            channel: [round(float(color[i]) * 255) for color in colors]
            for i, channel in enumerate("RGBA")
        }
        # By content: the page's viewers share colormaps, which NiiVue knows by
        # name alone.
        name = f"mpl_{getattr(cmap, 'name', 'colormap')}_{zlib.crc32(repr(lut).encode()):08x}"
        if name not in self._colormaps:
            self._colormaps.add(name)
            self.send({"cmd": "addColormap", "args": [name, lut]})
        return name

    # Request/response (used by codegen-emitted async methods)

    async def _request(self, cmd: str, args: list[Any]) -> Any:
        """Send a command to JS and await its response.

        Used internally by codegen-emitted async methods (e.g.
        ``get_crosshair_pos``). Returns the JSON-roundtripped result, or
        raises :class:`RuntimeError` if the JS side reports an error.
        """
        req_id = next(self._req_counter)
        loop = asyncio.get_running_loop()
        future: asyncio.Future[Any] = loop.create_future()
        self._pending[req_id] = future
        self.send({"cmd": cmd, "args": args, "req_id": req_id})
        try:
            return await future
        finally:
            self._pending.pop(req_id, None)

    async def wait_ready(self, timeout: float | None = 30.0) -> None:
        """Wait until the JS side has mounted in the browser.

        Most fire-and-forget commands, including
        :meth:`add_volume_from_url`, do not need this method. The JS side
        queues those commands until the canvas is attached, so async web
        asset loading can happen entirely in the browser without a
        Python-visible ready round trip.

        Implementation note: ``wait_ready`` piggybacks on the
        request/response correlation. Python sends ``{cmd:"__ready__"}``;
        the JS shim replies after :func:`render` runs and the widget is
        mounted. Because this method intentionally waits for a JS-to-Python
        response, it is best reserved for code that truly needs that
        confirmation.

        Parameters
        ----------
        timeout : float or None, optional
            Seconds to wait before giving up. ``None`` waits forever.
            Defaults to 30 seconds.

        Examples
        --------
        >>> from IPython.display import display
        >>> nv = NiiVue()
        >>> display(nv)
        >>> await nv.wait_ready()
        """
        coro = self._request("__ready__", [])
        if timeout is None:
            await coro
        else:
            await asyncio.wait_for(coro, timeout=timeout)

    # Pythonic helpers. CLAUDE.md lists the methods that stand in for
    # properties holding JS objects (volumes, meshes, annotations, ...).

    def broadcast_to(
        self,
        targets: NiiVue | Iterable[NiiVue] = (),
        opts: dict[str, bool] | None = None,
    ) -> None:
        """Make other viewers follow this one.

        Linking works between viewers displayed in the same page. To link
        both ways, call it on each viewer.

        Parameters
        ----------
        targets : NiiVue or iterable of NiiVue, optional
            Viewers to drive. Omit to stop driving any.
        opts : dict, optional
            What to share, such as ``{"2d": True, "3d": True}``. NiiVue's
            default shares the 2D position, the 3D view and clip planes.

        Examples
        --------
        >>> left.broadcast_to(right)
        >>> left.broadcast_to()  # unlink
        """
        if isinstance(targets, NiiVue):
            targets = [targets]
        ids = [target._viewer_id for target in targets]
        self.send({"cmd": "broadcastTo", "args": [ids] if opts is None else [ids, opts]})

    def add_volume_from_url(self, url: str, **opts: Any) -> None:
        """Load one volume from a URL.

        Convenience wrapper for ``self.load_volumes([{"url": url, ...}])``.
        Keyword arguments are translated from snake_case to camelCase for
        the underlying NiiVue option names.

        Parameters
        ----------
        url : str
            Source URL for the volume (NIfTI, MGZ, NRRD, etc.).
        **opts
            NiiVue ``ImageFromUrlOptions`` overrides in snake_case. Common
            options: ``cal_min`` / ``cal_max`` (window range), ``colormap``
            (e.g. ``"gray"``, ``"hot"``, ``"viridis"``), ``opacity`` (0-1),
            ``visible`` (bool), ``frame_4d`` (int frame index for 4D
            volumes).

        Examples
        --------
        >>> nv.add_volume_from_url(
        ...     "https://data.niivue.com/mni152.nii.gz",
        ...     cal_min=30, cal_max=80, colormap="gray",
        ... )
        """
        self.load_volumes([{**_camel_opts(opts), "url": url}])

    def add_mesh_from_url(self, url: str, **opts: Any) -> None:
        """Load one mesh from a URL.

        Convenience wrapper for ``self.load_meshes([{"url": url, ...}])``.
        See :meth:`add_volume_from_url` for the snake_case to camelCase
        translation rule.

        Parameters
        ----------
        url : str
            Source URL for the mesh (MZ3, GIfTI, OBJ, STL, etc.).
        **opts
            NiiVue ``LoadFromUrlParams`` overrides in snake_case (e.g.
            ``rgba255``, ``opacity``, ``visible``).
        """
        self.load_meshes([{**_camel_opts(opts), "url": url}])

    # Local file / in-memory ingress
    #
    # These helpers ship raw file bytes (NIfTI, MGZ, mesh formats, etc.)
    # to the browser. NiiVue's loader dispatches by filename extension —
    # pass a filename whose suffix matches the format (e.g. ``.nii.gz``
    # for gzipped NIfTI, ``.mz3`` for niivue's mesh format). Wrapping
    # into a JS ``File`` happens on the JS side.
    #
    # The bytes ride a synced trait of their own, named by the command (see
    # :meth:`_take_slot`). That is as cold-start safe as the inbox
    # that carries ordinary commands, so callers do not need to
    # ``await wait_ready()``. For very large volumes, prefer URL
    # ingress so the browser fetches directly.

    def add_volume_from_path(
        self,
        path: str | pathlib.Path,
        name: str | None = None,
        **opts: Any,
    ) -> None:
        """Load a volume from a local file path.

        Reads the file from disk in Python and ships the raw bytes to
        the browser. The browser does not need access to the local
        filesystem. NiiVue dispatches by filename extension, so the
        extension of ``path`` (or ``name`` if provided) must match the
        format.

        Parameters
        ----------
        path : str or pathlib.Path
            Local filesystem path to the volume file.
        name : str, optional
            Override the filename used for extension-based dispatch on
            the JS side. Defaults to ``path.name``.
        **opts
            NiiVue ``ImageFromUrlOptions`` overrides in snake_case
            (e.g. ``cal_min``, ``cal_max``, ``colormap``).

        Examples
        --------
        >>> nv.add_volume_from_path(
        ...     "examples/fslmean8.nii.gz", cal_min=10, cal_max=80,
        ... )
        """
        p = pathlib.Path(path)
        self.add_volume_from_bytes(name or p.name, p.read_bytes(), **opts)

    def add_volume_from_bytes(
        self,
        name: str,
        data: bytes,
        **opts: Any,
    ) -> None:
        """Load a volume from raw file bytes already in Python memory.

        See :meth:`add_volume_from_array` for a numpy-aware convenience
        wrapper that calls nibabel for you.

        Parameters
        ----------
        name : str
            Filename used by NiiVue's loader to pick the right reader
            (``.nii.gz``, ``.mgz``, ``.nrrd``, ``.mih``, etc.).
        data : bytes
            Raw file contents.
        **opts
            NiiVue ``ImageFromUrlOptions`` overrides in snake_case.

        Examples
        --------
        >>> import numpy as np, nibabel as nib
        >>> arr = np.zeros((64, 64, 64), dtype=np.float32)
        >>> arr[28:36, 28:36, 28:36] = 1.0
        >>> nifti_bytes = nib.Nifti1Image(arr, np.eye(4)).to_bytes()
        >>> nv.add_volume_from_bytes("cube.nii", nifti_bytes, colormap="hot")
        """
        self.load_volumes([{**_bytes_opts(opts), "url": data, "name": name}])

    def add_volume_from_array(
        self,
        arr: Any,
        affine: Any = None,
        name: str = "volume.nii",
        **opts: Any,
    ) -> None:
        """Load a numpy array as a volume. Requires :mod:`nibabel`.

        Builds a NIfTI-1 image from the array (using ``affine`` if
        given, else identity), serializes to bytes, and ships through
        :meth:`add_volume_from_bytes`. ``arr.dtype`` is preserved
        verbatim — if NiiVue rejects it, cast first (e.g.
        ``arr.astype(np.float32)``).

        Parameters
        ----------
        arr : numpy.ndarray
            3D or 4D array of voxel data.
        affine : numpy.ndarray of shape (4, 4), optional
            Voxel-to-world affine. Defaults to the identity.
        name : str, optional
            Filename used for extension-based dispatch. Defaults to
            ``"volume.nii"``.
        **opts
            NiiVue ``ImageFromUrlOptions`` overrides in snake_case.

        Raises
        ------
        ImportError
            If nibabel is not installed. Install with
            ``pip install ipyniivue[arrays]``.
        """
        try:
            import nibabel as nib
        except ImportError as exc:  # pragma: no cover
            msg = (
                "add_volume_from_array requires nibabel. "
                "Install with: pip install ipyniivue[arrays]"
            )
            raise ImportError(msg) from exc

        if affine is None:
            try:
                import numpy as np

                affine = np.eye(4)
            except ImportError:  # pragma: no cover
                affine = [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]

        nifti = nib.Nifti1Image(arr, affine)
        self.add_volume_from_bytes(name, nifti.to_bytes(), **opts)

    def add_mesh_from_path(
        self,
        path: str | pathlib.Path,
        name: str | None = None,
        **opts: Any,
    ) -> None:
        """Load a mesh from a local file path.

        See :meth:`add_volume_from_path` for the design notes.

        Parameters
        ----------
        path : str or pathlib.Path
            Local filesystem path to the mesh file.
        name : str, optional
            Override the filename used for extension-based dispatch.
            Defaults to ``path.name``.
        **opts
            NiiVue ``LoadFromUrlParams`` overrides in snake_case.
        """
        p = pathlib.Path(path)
        self.add_mesh_from_bytes(name or p.name, p.read_bytes(), **opts)

    def add_mesh_from_bytes(
        self,
        name: str,
        data: bytes,
        **opts: Any,
    ) -> None:
        """Load a mesh from raw file bytes.

        See :meth:`add_volume_from_bytes` for the design notes.

        Parameters
        ----------
        name : str
            Filename used for extension-based dispatch (``.mz3``,
            ``.gii``, ``.obj``, etc.).
        data : bytes
            Raw file contents.
        **opts
            NiiVue ``LoadFromUrlParams`` overrides in snake_case.
        """
        self.load_meshes([{**_bytes_opts(opts), "url": data, "name": name}])

    def add_mesh_from_arrays(
        self,
        vertices: Any,
        faces: Any,
        layers: Iterable[dict[str, Any]] = (),
        name: str = "mesh.mz3",
        **opts: Any,
    ) -> None:
        """Load a mesh from arrays. Requires :mod:`numpy`.

        Like the other ``add_mesh_from_*`` methods, it replaces the meshes
        shown.

        Parameters
        ----------
        vertices : array_like of shape (n, 3)
            Positions in mm.
        faces : array_like of shape (m, 3)
            Vertex indices of each triangle.
        layers : iterable of dict, optional
            Maps to draw on the mesh. Each has ``values``, of shape ``(n,)``
            or ``(n, frames)``, and NiiVue ``MeshLayerFromUrlOptions`` in
            snake_case.
        name : str, optional
            Name of the mesh.
        **opts
            NiiVue ``LoadFromUrlParams`` overrides in snake_case.

        Examples
        --------
        >>> nv.add_mesh_from_arrays(vertices, faces, layers=[
        ...     {"values": sulc, "colormap": "gray", "opacity": 0.7},
        ...     {"values": stat, "colormap": "warm", "cal_min": 2.3},
        ... ])
        """
        import numpy as np

        xyz = np.asarray(vertices, dtype="<f4")
        tri = np.asarray(faces)
        if xyz.ndim != 2 or xyz.shape[1] != 3 or tri.ndim != 2 or tri.shape[1] != 3:
            raise ValueError("vertices and faces must have shape (n, 3)")
        if tri.size and (tri.min() < 0 or tri.max() >= len(xyz)):
            raise ValueError("faces name a vertex that does not exist")
        mesh_layers = []
        for i, layer in enumerate(layers):
            values, _ = _layer_values(layer["values"])
            if len(layer["values"]) != len(xyz):
                raise ValueError(f"layer {i} needs one value per vertex ({len(xyz)})")
            layer_opts = _camel_opts({k: v for k, v in layer.items() if k != "values"})
            layer_name = layer_opts.get("name", f"layer {i + 1}")
            data = _mz3(8, 0, len(xyz)) + values
            mesh_layers.append({**layer_opts, "name": f"{layer_name}.mz3", "url": data})
        data = _mz3(3, len(tri), len(xyz)) + tri.astype("<u4").tobytes() + xyz.tobytes()
        mesh = {**_camel_opts(opts), "url": data, "name": name}
        self.load_meshes([{**mesh, "layers": mesh_layers} if mesh_layers else mesh])

    def set_mesh_layer_values(self, mesh_index: int, layer_index: int, values: Any) -> None:
        """Replace the values of one mesh layer. Requires :mod:`numpy`.

        The mesh, the layer's colormap and its range stay as they are.

        Parameters
        ----------
        mesh_index, layer_index : int
            Which layer.
        values : array_like of shape (n,) or (n, frames)
            One value per vertex.
        """
        data, frames = _layer_values(values)
        self.set_mesh_layer_property(
            mesh_index, layer_index, {"values": data, "nFrame4D": frames, "frame4D": 0}
        )

    def to_html(self, path: str | pathlib.Path | None = None) -> str:
        """Write the viewer to one HTML page that needs no kernel.

        The page holds NiiVue, the settings and the files that Python loaded;
        it fetches what was loaded by URL when opened. It works before the
        viewer was ever displayed. Drawings and
        slide planes are not included.

        Parameters
        ----------
        path : str or pathlib.Path, optional
            File to write.

        Returns
        -------
        str
            The page.

        Examples
        --------
        >>> nv = NiiVue()
        >>> nv.add_volume_from_path("mni152.nii.gz")
        >>> page = nv.to_html("viewer.html")
        """
        if not self.keep_scene:
            raise ValueError("to_html() needs keep_scene=True")
        files: dict[str, bytes] = {}
        args = _pack(
            self._scene.commands(assume_loaded=True), files, lambda: f"_slot_{len(files) + 1}"
        )
        own = set(self.trait_names(sync=True)) - set(anywidget.AnyWidget.class_trait_names())
        private = {"_msg_inbox", "_msg_inbox_ack", "_msg_outbox", "_msg_outbox_ack"}
        private |= {"_subscribed_events", "key_events", "_esm", "_css"}
        names = (n for n in own if n not in private and not n.startswith("_slot_"))
        state = {n: getattr(self, n) for n in names}
        body = {"cmd": "__replay__", "args": args, "_slots": list(files)}
        state["_msg_inbox"] = [{"seq": 1, "body": body}]
        html = _export.page(_STATIC / "widget.js", state, files)
        if path is not None:
            pathlib.Path(path).write_text(html, encoding="utf-8")
        return html

    def download_bitmap(
        self,
        filename: str = "myBitmap.png",
        quality: float = 0.92,
    ) -> None:
        """Queue a browser download using NiiVue's ``saveBitmap`` method.

        This is intentionally fire-and-forget. The browser-side command
        queue preserves ordering, so callers can queue a volume load and
        then queue this method without waiting for a Python-visible ready
        response.

        Parameters
        ----------
        filename : str, optional
            Suggested filename for the downloaded image. Defaults to
            ``"myBitmap.png"``.
        quality : float, optional
            JPEG quality in [0, 1] (ignored for PNG). Defaults to 0.92.
        """
        self.send({"cmd": "saveBitmap", "args": [filename, quality]})

    # Drawing extension (nv-ext-drawing)

    async def find_drawing_boundary_slices(
        self,
        axis: int = 0,
    ) -> dict[str, Any] | None:
        """Find first/last slices containing drawing data along an axis.

        Reads the live drawing bitmap from the JS-side extension context.
        Returns ``None`` if no drawing volume exists yet (call
        :meth:`create_empty_drawing` first) or if no voxels are drawn.

        Parameters
        ----------
        axis : int, optional
            Slice axis: 0=Axial, 1=Coronal, 2=Sagittal. Defaults to 0.

        Returns
        -------
        dict or None
            ``{"first": int, "last": int, "elapsed_ms": float}`` if any
            voxels are drawn along ``axis``; ``None`` otherwise.
        """
        return await self._request("__ext_drawing_find_boundaries", [axis])

    async def interpolate_drawing_slices(
        self,
        axis: int = 0,
        use_intensity_guided: bool = False,
        intensity_weight: float = 0.7,
        intensity_sigma: float = 0.1,
        binary_threshold: float = 0.38,
        apply_smoothing_to_slices: bool = True,
    ) -> dict[str, Any]:
        """Interpolate between drawn slices to fill gaps.

        Use after drawing on a few non-adjacent slices to fill the
        in-between slices. Heavy work runs in a Web Worker on the JS
        side; the result is written back into NiiVue's drawing volume
        before this call returns.

        Parameters
        ----------
        axis : int, optional
            Slice axis to interpolate along: 0=Axial, 1=Coronal,
            2=Sagittal. Defaults to 0.
        use_intensity_guided : bool, optional
            If True, use the background volume's intensity to guide
            interpolation (better for anatomical boundaries). Defaults
            to False.
        intensity_weight : float, optional
            Weight of the intensity term in [0, 1] when
            ``use_intensity_guided`` is True. Defaults to 0.7.
        intensity_sigma : float, optional
            Gaussian sigma for intensity similarity in [0, 1].
            Defaults to 0.1.
        binary_threshold : float, optional
            Final binarization threshold in [0, 1]. Defaults to 0.38.
        apply_smoothing_to_slices : bool, optional
            Smooth the source slices before interpolating. Defaults
            to True.

        Returns
        -------
        dict
            ``{"before": int, "after": int, "elapsed_ms": float}``
            voxel counts before and after interpolation.
        """
        options = {
            "intensityWeight": intensity_weight,
            "intensitySigma": intensity_sigma,
            "binaryThreshold": binary_threshold,
            "applySmoothingToSlices": apply_smoothing_to_slices,
        }
        return await self._request(
            "__ext_drawing_interpolate_slices",
            [axis, bool(use_intensity_guided), options],
        )

    # Image-processing extension (nv-ext-image-processing)

    async def apply_image_transform(
        self,
        name: str,
        volume_index: int = 0,
        options: dict[str, Any] | None = None,
        replace_background: bool = False,
    ) -> dict[str, Any]:
        """Apply a bundled image-processing transform to a loaded volume.

        Bundled transforms (registered automatically on widget mount):
        ``otsu``, ``removeHaze``, ``conform``, ``connectedLabel``. Use
        :meth:`get_volume_transform_info` to discover the option schema
        for any transform.

        Heavy work runs in a Web Worker on the JS side, so this does not
        block the browser. The result volume is added to the scene as an
        overlay; pass ``replace_background=True`` to remove existing
        volumes first (the right call for ``removeHaze``).

        Parameters
        ----------
        name : str
            Transform name. Must be present in :attr:`volume_transforms`
            (the read-only traitlet seeded from NiiVue at mount).
        volume_index : int, optional
            Source volume index. Defaults to 0 (background).
        options : dict, optional
            Transform-specific options. See
            :meth:`get_volume_transform_info` for the schema.
        replace_background : bool, optional
            If True, remove all volumes first and load the result as the
            new background. If False (default), add as an overlay.

        Returns
        -------
        dict
            ``{"name": str, "elapsed_ms": float}``.

        Examples
        --------
        >>> info = await nv.get_volume_transform_info("otsu")
        >>> await nv.apply_image_transform("otsu", 0)
        """
        return await self._request(
            "__ext_apply_image_transform",
            [name, volume_index, options or {}, bool(replace_background)],
        )

    # Event subscription

    def on(
        self,
        event: str,
        callback: Callable[[Any], None],
    ) -> Callable[[], None]:
        """Subscribe to a NiiVue event.

        The callback receives the event's ``detail`` payload (whatever JS
        attaches to the corresponding ``CustomEvent``). Detail shapes are
        documented in the niivue ``NVEventMap`` interface and are
        delivered to Python as plain dicts/lists/scalars.

        Parameters
        ----------
        event : str
            Event name; must be a member of :data:`NIIVUE_EVENT_NAMES`.
        callback : Callable[[Any], None]
            Function invoked with the event's detail payload.

        Returns
        -------
        Callable[[], None]
            Unsubscribe function. Calling it removes ``callback`` from
            this event's listener list.

        Raises
        ------
        ValueError
            If ``event`` is not a known NiiVue event.

        Examples
        --------
        >>> unsubscribe = nv.on(
        ...     "locationChange",
        ...     lambda detail: print(detail.get("string")),
        ... )
        >>> unsubscribe()

        With a slide plane, ``locationChange`` carries ``slide`` (one
        sample per channel; ``value`` is ``None`` when unavailable, and
        ``missing`` says why):

        >>> def on_slide(detail):
        ...     for s in (detail.get("slide") or {}).get("samples", []):
        ...         print(s["name"], s["value"], s.get("missing"))
        >>> unsubscribe = nv.on("locationChange", on_slide)
        """
        if event not in NIIVUE_EVENT_NAMES:
            known = ", ".join(sorted(NIIVUE_EVENT_NAMES))
            msg = f"Unknown NiiVue event {event!r}. Known events: {known}"
            raise ValueError(msg)
        self._event_callbacks.setdefault(event, []).append(callback)
        self._sync_subscribed_events()

        def unsubscribe() -> None:
            cbs = self._event_callbacks.get(event, [])
            if callback in cbs:
                cbs.remove(callback)
                self._sync_subscribed_events()

        return unsubscribe

    def _sync_subscribed_events(self) -> None:
        active = sorted(k for k, v in self._event_callbacks.items() if v)
        if active != self._subscribed_events:
            self._subscribed_events = active

    def off(
        self,
        event: str,
        callback: Callable[[Any], None] | None = None,
    ) -> None:
        """Remove a previously-registered event callback.

        Parameters
        ----------
        event : str
            Event name to unsubscribe from.
        callback : Callable[[Any], None], optional
            Specific callback to remove. If omitted, all callbacks for
            ``event`` are removed.
        """
        if callback is None:
            self._event_callbacks.pop(event, None)
            self._sync_subscribed_events()
            return
        cbs = self._event_callbacks.get(event)
        if cbs and callback in cbs:
            cbs.remove(callback)
            self._sync_subscribed_events()

    # Internal: route messages from JS

    def _dispatch_message(self, content: Any) -> None:
        if not isinstance(content, dict):
            return
        kind = content.get("kind")
        if kind == "event":
            name = content.get("name")
            if not isinstance(name, str):
                return
            self._call_back(name, content.get("detail"))
        elif kind == "response":
            req_id = content.get("req_id")
            future = self._pending.get(req_id) if req_id is not None else None
            if future is None or future.done():
                return
            if content.get("ok"):
                future.set_result(_decode_js_value(content.get("result")))
            else:
                err = content.get("error", "unknown error from JS side")
                future.set_exception(RuntimeError(str(err)))
        elif kind == "error":
            detail = {k: content.get(k) for k in ("source", "name", "message")}
            # A caller awaiting the command gets the error itself.
            if not self._event_callbacks.get("loadError") and not content.get("awaited"):
                print("[ipyniivue] {source}: {name}: {message}".format(**detail), file=sys.stderr)
            self._call_back("loadError", detail)
        elif kind == "replay":
            page = content.get("page")
            # It asks until it has an answer, which may be on its way.
            if any(item["body"].get("_page") == page for item in self._msg_inbox):
                return
            if not self.keep_scene:
                self._colormaps.clear()
            slots: dict[str, bytes] = {}
            args = _pack(self._scene.commands(), slots, self._take_slot)
            body = {"cmd": "__replay__", "args": args, "_page": page}
            self._post(next(self._inbox_counter), body, slots)
        elif kind == "sync" and "id" in content:
            self._scene.settle(
                content["id"], content["ok"], content.get("skipped", False), content.get("kept")
            )

    def _call_back(self, event: str, detail: Any) -> None:
        for cb in list(self._event_callbacks.get(event, [])):
            try:
                cb(detail)
            except Exception:
                # One bad callback must not break the widget.
                traceback.print_exc()


def _snake_to_camel(name: str) -> str:
    """Convert snake_case to camelCase for NiiVue option keys.

    Used by ``NiiVue.add_volume_from_url`` etc. so Python users can pass
    ``cal_min=30`` and have it land at the JS side as ``calMin: 30``.

    Names without underscores are returned unchanged. Each underscore-
    separated segment after the first is title-cased, which has the side
    effect of uppercasing the first letter following any digit run
    (because :py:meth:`str.title` treats non-letters as word boundaries).
    Concretely, ``in_3d`` becomes ``in3D`` and ``pan_2_dxyzmm`` becomes
    ``pan2Dxyzmm`` — which is what we want, since several niivue option
    keys mix digits and a trailing capital (``in3D``, ``pan2Dxyzmm``).
    Pass already-camelCase names directly if you need a different
    convention.
    """
    parts = name.split("_")
    return parts[0] + "".join(p.title() for p in parts[1:] if p)


def _camel_opts(opts: dict[str, Any]) -> dict[str, Any]:
    return {_snake_to_camel(k): v for k, v in opts.items()}


def _bytes_opts(opts: dict[str, Any]) -> dict[str, Any]:
    if "url" in opts:
        raise TypeError("'url' is reserved; the bytes are the source")
    return _camel_opts(opts)


def _pack(value: Any, slots: dict[str, bytes], take_slot: Callable[[], str]) -> Any:
    """Copy arguments, with bytes moved to ``slots`` and named where they were.

    Bytes become a file in the browser if they are the ``url`` of something
    with a ``name``, and float32 values if they are its ``values``.
    """
    if isinstance(value, list):
        return [_pack(v, slots, take_slot) for v in value]
    if isinstance(value, bytes):
        raise TypeError('pass bytes as {"url": data, "name": "file.nii.gz"}')
    if not isinstance(value, dict):
        return value
    out = {}
    for key, v in value.items():
        if key not in ("url", "values") or not isinstance(v, bytes):
            out[key] = _pack(v, slots, take_slot)
            continue
        if key == "url" and not value.get("name"):
            raise ValueError("bytes need a name, such as 'map.nii.gz', that gives their format")
        slot = take_slot()
        slots[slot] = v
        out[key] = {"__ipyniivue_slot__": slot}
        if key == "url":
            out[key]["name"] = value["name"]
    return out


def _mz3(attributes: int, n_faces: int, n_vertices: int) -> bytes:
    return struct.pack("<HHIII", 23117, attributes, n_faces, n_vertices, 0)


def _layer_values(values: Any) -> tuple[bytes, int]:
    """Values per vertex as float32 bytes, one frame after another."""
    import numpy as np

    arr = np.asarray(values, dtype="<f4")
    if arr.ndim not in (1, 2):
        raise ValueError("values must have shape (n,) or (n, frames)")
    return arr.T.tobytes(), 1 if arr.ndim == 1 else arr.shape[1]


def _decode_js_value(value: Any) -> Any:
    """Decode JSON-safe response wrappers produced by the browser shim."""
    if isinstance(value, dict):
        if value.get("__ipyniivue_binary__") is True:
            data = value.get("data")
            if isinstance(data, str):
                return base64.b64decode(data.encode("ascii"))
        return {k: _decode_js_value(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_decode_js_value(v) for v in value]
    return value
