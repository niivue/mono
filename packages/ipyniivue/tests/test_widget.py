from __future__ import annotations

import base64
import struct

import pytest
import traitlets

from ipyniivue import NiiVue, SliceType
from ipyniivue._generated import _JS_UNDEFINED, _UNSET, _make_args
from ipyniivue.widget import _decode_js_value


def _report(nv: NiiVue, command: int, **how: object) -> None:
    """Answer as the browser does once it has run a command."""
    seq = nv._msg_inbox[command]["body"]["_id"]
    nv._dispatch_message({"kind": "sync", "id": seq, **how})


def _report_all(nv: NiiVue) -> None:
    for item in nv._msg_inbox:
        if "_id" in item["body"]:
            nv._dispatch_message({"kind": "sync", "id": item["body"]["_id"], "ok": True})


def _replay(nv: NiiVue) -> list[tuple[str, list]]:
    """What a page opened now would be sent."""
    page = f"p{len(nv._msg_inbox)}"
    nv._dispatch_message({"kind": "replay", "page": page})
    body = nv._msg_inbox[-1]["body"]
    assert (body["cmd"], body["_page"]) == ("__replay__", page)
    return [(c["cmd"], c["args"]) for c in body["args"]]


def test_generated_optional_args_omit_trailing_unset_values() -> None:
    assert _make_args(_UNSET, _UNSET) == []
    assert _make_args("scene.nvd", _UNSET) == ["scene.nvd"]
    assert _make_args(_UNSET, 0.5) == [_JS_UNDEFINED, 0.5]


def test_generated_optional_args_preserve_explicit_none() -> None:
    nv = NiiVue()

    nv.save_document()
    assert nv._msg_inbox[-1]["body"] == {"cmd": "saveDocument", "args": []}

    nv.save_document(None)
    assert nv._msg_inbox[-1]["body"] == {"cmd": "saveDocument", "args": [None]}


def test_non_json_serializable_loader_hook_is_not_exposed() -> None:
    assert not hasattr(NiiVue, "use_loader")


def test_non_json_serializable_overlay_hooks_are_not_exposed() -> None:
    assert not hasattr(NiiVue, "register_overlay_renderer")
    assert not hasattr(NiiVue, "unregister_overlay_renderer")


def test_internal_members_are_not_exposed() -> None:
    assert not hasattr(NiiVue, "update_tiles_from_instances")
    assert not hasattr(NiiVue, "restore_slide_plane_view")


def test_binary_response_payload_decodes_to_bytes() -> None:
    payload = {
        "__ipyniivue_binary__": True,
        "data": base64.b64encode(b"nvd bytes").decode("ascii"),
        "byteLength": 9,
        "dtype": "Uint8Array",
    }

    assert _decode_js_value(payload) == b"nvd bytes"


def test_generated_wheel_zoom_anchor_is_an_enum_trait() -> None:
    # Paired public accessors on NVControlBase become synced traits; a string
    # union becomes an Enum so a typo cannot reach the widget.
    nv = NiiVue()
    assert nv.wheel_zoom_anchor is None
    nv.wheel_zoom_anchor = "pointer"
    assert nv.wheel_zoom_anchor == "pointer"
    with pytest.raises(traitlets.TraitError):
        nv.wheel_zoom_anchor = "cursor"


def test_generated_single_view_fill_canvas_is_a_bool_trait() -> None:
    nv = NiiVue()
    assert nv.is_single_view_fill_canvas is None
    nv.is_single_view_fill_canvas = False
    assert nv.is_single_view_fill_canvas is False


def test_generated_pan_following_crosshair_is_a_bool_trait() -> None:
    nv = NiiVue()
    assert nv.is_pan_following_crosshair is None
    nv.is_pan_following_crosshair = True
    assert nv.is_pan_following_crosshair is True


def test_generated_custom_data_takes_any_json_value() -> None:
    # customData is `unknown` in TypeScript: any JSON value syncs as is.
    nv = NiiVue()
    assert nv.custom_data is None
    nv.custom_data = {"note": "hello, world!", "ids": [1, 2]}
    assert nv.custom_data == {"note": "hello, world!", "ids": [1, 2]}


def test_unknown_constructor_argument_is_rejected() -> None:
    with pytest.raises(TypeError, match="slice_typ"):
        NiiVue(slice_typ=SliceType.RENDER)
    # `layout` is inherited from ipywidgets.
    assert NiiVue(slice_type=SliceType.RENDER, layout={"width": "50%"}).slice_type == 4


def test_broadcast_to_sends_viewer_ids() -> None:
    a, b, c = NiiVue(), NiiVue(), NiiVue()
    a.broadcast_to([b, c], {"3d": True})
    assert a._msg_inbox[-1]["body"]["args"] == [[b._viewer_id, c._viewer_id], {"3d": True}]
    a.broadcast_to(b)
    assert a._msg_inbox[-1]["body"]["args"] == [[b._viewer_id]]
    a.broadcast_to()
    assert a._msg_inbox[-1]["body"]["args"] == [[]]
    assert len({a._viewer_id, b._viewer_id, c._viewer_id}) == 3


def test_outbox_delivers_each_message_once() -> None:
    nv = NiiVue()
    seen = []
    nv.on("pointerUp", seen.append)
    items = [
        {"seq": i, "body": {"kind": "event", "name": "pointerUp", "detail": i}} for i in (1, 2, 3)
    ]
    nv._msg_outbox = items[:2]
    nv._msg_outbox = items
    assert seen == [1, 2, 3]
    assert nv._msg_outbox_ack == 3


def test_colab_poll_resends_unseen_commands_once(monkeypatch: pytest.MonkeyPatch) -> None:
    nv = NiiVue()
    nv.add_volume_from_bytes("a.nii", b"abc")
    sent: list[list[str]] = []
    monkeypatch.setattr(nv, "send_state", sent.append)
    seq = nv._msg_inbox[-1]["seq"]
    for seen in (seq, seq - 1, seq - 1):
        nv._handle_custom_msg({"inbox_seen": seen}, [])
    assert sent == [["_msg_inbox", "_slot_1"]]


def test_file_bytes_are_sent_once_then_released(monkeypatch: pytest.MonkeyPatch) -> None:
    nv = NiiVue()
    sent: list[bytes] = []
    monkeypatch.setattr(nv, "_send", lambda _msg, buffers=None: sent.extend(filter(None, buffers or [])))
    nv.add_volume_from_bytes("a.nii", b"first")
    nv.add_mesh_from_bytes("b.mz3", b"second")
    nv.draw_undo()  # unacknowledged, so the inbox travels again
    assert sent == [b"first", b"second"]

    slots = [item["body"]["_slots"][0] for item in nv._msg_inbox[:2]]
    nv._msg_inbox_ack = 1
    assert [getattr(nv, slot) for slot in slots] == [b"", b"second"]
    assert nv.traits()[slots[0]].default_value == b""
    nv.add_volume_from_bytes("c.nii", b"third")
    assert nv._msg_inbox[-1]["body"]["_slots"] == slots[:1]
    assert getattr(nv, slots[0]) == b"third"


def test_bytes_may_stand_in_for_any_url() -> None:
    nv = NiiVue()
    nv.add_volume({"url": b"stat", "name": "stat.nii.gz", "colormap": "warm"})
    nv.load_meshes(
        [{"url": "a.mz3", "layers": [{"url": bytearray(b"curv"), "name": "a.curv"}]}]
    )
    volume, mesh = (item["body"] for item in nv._msg_inbox)
    assert getattr(nv, volume["_slots"][0]) == b"stat"
    file = mesh["args"][0][0]["layers"][0]["url"]
    assert file["name"] == "a.curv"
    assert getattr(nv, file["__ipyniivue_slot__"]) == b"curv"
    with pytest.raises(ValueError, match="name"):
        nv.add_volume({"url": b"stat"})
    assert len(_replay(nv)) == 2  # not the refused one


def test_a_new_page_gets_the_scene_without_what_was_replaced() -> None:
    nv = NiiVue()
    nv.add_volume_from_bytes("old.nii", b"old")
    nv.set_volume(0, {"opacity": 0.1})
    nv.add_volume_from_bytes("t1.nii", b"t1")
    for i in range(3):
        nv.add_volume({"url": b"stat", "name": "stat.nii"})
        nv.set_volume(1, {"calMin": i, "opacity": 0.5})
        nv.set_volume(1, {"calMin": i + 1})
        if i < 2:
            nv.remove_volume(1)
    _report_all(nv)
    nv._msg_inbox_ack = 1000
    replay = _replay(nv)
    assert [cmd for cmd, _ in replay] == ["loadVolumes", "addVolume", "setVolume", "setVolume"]
    assert [args for cmd, args in replay if cmd == "setVolume"] == [
        [1, {"opacity": 0.5}],
        [1, {"calMin": 3}],
    ]
    slot = replay[0][1][0][0]["url"]["__ipyniivue_slot__"]
    assert getattr(nv, slot) == b"t1"

    nv.move_volume_up(0)
    nv.set_volume(1, {"calMin": 9})  # another volume than before the move
    assert [cmd for cmd, _ in _replay(nv)].count("setVolume") == 3
    nv.remove_all_volumes()
    assert _replay(nv) == [("removeAllVolumes", [])]
    nv.keep_scene = False
    nv.add_volume_from_bytes("t1.nii", b"t1")
    assert _replay(nv) == []


def test_matplotlib_colormaps_are_registered_and_split() -> None:
    def cmap(x: float) -> tuple[float, float, float, float]:
        return (x, 0.0, 1 - x, 1.0)

    nv = NiiVue()
    cmap.name = "coolwarm"  # type: ignore[attr-defined]
    for _ in range(2):
        nv.add_volume_from_url("stat.nii", colormap=cmap, diverging=True)
    bodies = [item["body"] for item in nv._msg_inbox]
    assert [b["cmd"] for b in bodies] == ["addColormap"] * 2 + ["loadVolumes"] * 2
    luts = {b["args"][0]: b["args"][1]["R"] for b in bodies[:2]}
    volume = bodies[-1]["args"][0][0]
    positive, negative = luts[volume["colormap"]], luts[volume["colormapNegative"]]
    assert (positive[0], positive[-1]) == (128, 255)
    assert (negative[0], negative[-1]) == (128, 0)
    assert "diverging" not in volume

    def other(x: float) -> tuple[float, float, float, float]:
        return (0.0, x, 0.0, 1.0)

    other.name = "coolwarm"  # type: ignore[attr-defined]
    # Another viewer, as the page's viewers share colormaps.
    nv = NiiVue()
    nv.set_volume(0, {"colormap": other, "diverging": True})
    assert nv._msg_inbox[-1]["body"]["args"][1]["colormap"] not in luts


def test_load_errors_reach_python_once(capsys: pytest.CaptureFixture[str]) -> None:
    nv = NiiVue()
    error = {"source": "loadVolumes", "name": "a.nii", "message": "404"}
    nv._dispatch_message({"kind": "error", **error, "awaited": False})
    assert "loadVolumes: a.nii: 404" in capsys.readouterr().err
    seen: list[dict] = []
    nv.on("loadError", seen.append)
    nv._dispatch_message({"kind": "error", **error, "awaited": False})
    assert seen == [error]
    assert capsys.readouterr().err == ""


def test_mesh_arrays_become_mz3_with_frames_in_order() -> None:
    nv = NiiVue()
    vertices = [[0, 0, 0], [1, 0, 0], [0, 1, 0]]
    values = [[1, 4], [2, 5], [3, 6]]
    nv.add_mesh_from_arrays(vertices, [[0, 1, 2]], layers=[{"values": values, "cal_min": 2}])
    mesh = _replay(nv)[0][1][0][0]
    layer = mesh["layers"][0]
    assert layer["calMin"] == 2
    data = getattr(nv, mesh["url"]["__ipyniivue_slot__"])
    assert struct.unpack("<HHIII3I9f", data) == (23117, 3, 1, 3, 0, 0, 1, 2, *sum(vertices, []))
    data = getattr(nv, layer["url"]["__ipyniivue_slot__"])
    assert struct.unpack("<HHIII6f", data) == (23117, 8, 0, 3, 0, 1, 2, 3, 4, 5, 6)
    with pytest.raises(ValueError, match="per vertex"):
        nv.add_mesh_from_arrays(vertices, [[0, 1, 2]], layers=[{"values": [1, 2]}])


def _log(nv: NiiVue) -> list[tuple]:
    return [(c["cmd"], *c["args"]) for c in nv._scene.commands()]


def test_a_removed_item_is_forgotten_whatever_its_place() -> None:
    nv = NiiVue()
    nv.load_volumes([{"url": "bg"}, {"url": "map0"}, {"url": "atlas"}])
    nv.set_volume(2, {"opacity": 0.5})
    nv.set_atlas_outline(1, 2)
    nv.remove_volume(1)
    _report_all(nv)
    assert _log(nv) == [
        ("loadVolumes", [{"url": "bg"}, {"url": "atlas"}]),
        ("setVolume", 1, {"opacity": 0.5}),
        ("setAtlasOutline", 1, 1),
    ]
    for _ in range(3):
        nv.add_volume({"url": "map"})
        nv.remove_volume(1)
    _report_all(nv)
    assert _log(nv) == [("loadVolumes", [{"url": "bg"}]), ("addVolume", {"url": "map"})]
    # NiiVue named the second copy "map-2", and it keeps that id.
    nv.add_volume({"url": "map"})
    nv.set_frame_4d("map-2", 1)
    nv.remove_volume(1)
    _report_all(nv)
    assert _log(nv)[1:] == [
        ("addVolume", {"url": "map", "id": "map-2"}),
        ("setFrame4D", "map-2", 1),
    ]


def test_commands_that_use_earlier_ones_keep_their_order() -> None:
    def log(*calls: tuple) -> list[tuple]:
        nv = NiiVue()
        for name, *args in calls:
            getattr(nv, name)(*args)
        return _log(nv)

    edit = [
        ("set_frame_4d", "v", 1),
        ("update_volume_data", 0, [9]),
        ("set_frame_4d", "v", 0),
        ("update_volume_data", 0, [8]),
    ]
    assert len(log(*edit)) == 4
    assert len(log(edit[1], edit[3])) == 1
    # Choosing another colormap also sets the window; choosing the same does not.
    bones = {"colormap": "ct_bones"}
    assert log(
        ("set_volume", 0, bones),
        ("set_volume", 0, {"calMin": 1}),
        ("set_volume", 0, {**bones, "opacity": 1}),
        ("set_volume", 0, {"colormap": "gray"}),
        ("set_volume", 0, bones),
    ) == [
        ("setVolume", 0, bones),
        ("setVolume", 0, {"calMin": 1}),
        ("setVolume", 0, {"opacity": 1}),
        ("setVolume", 0, {"colormap": "gray"}),
        ("setVolume", 0, bones),
    ]


def test_a_load_replaces_the_scene_only_once_it_worked() -> None:
    nv = NiiVue()
    nv.load_volumes([{"url": "good"}])
    _report(nv, -1, ok=True)
    good = _log(nv)
    nv.load_volumes([{"url": "skipped"}])
    nv.set_volume(0, {"calMin": 1})
    nv.load_volumes([{"url": "broken"}])
    _report(nv, -3, ok=False, skipped=True)
    assert _log(nv) == [*good, ("loadVolumes", [{"url": "broken"}])]
    nv.remove_volume(0)  # of whichever scene the load leaves
    _report(nv, -2, ok=False)
    assert _log(nv) == [("loadVolumes", [])]
    nv.load_volumes([{"url": "new"}])
    _report(nv, -1, ok=True)
    assert _log(nv) == [("loadVolumes", [{"url": "new"}])]
    # NiiVue removes the old meshes first, and keeps the new ones that fit the GPU.
    nv.load_meshes([{"url": "old"}])
    _report(nv, -1, ok=True)
    nv.load_meshes([{"url": "too large"}, {"url": "small"}])
    _report(nv, -1, ok=False, kept=[1])
    assert _log(nv)[1:] == [("loadMeshes", [{"url": "small"}])]
    nv.load_image("broken.obj")
    _report(nv, -1, ok=False, kept=[])
    assert _log(nv)[1:] == [("loadMeshes", [])]


def test_a_new_item_gets_the_look_an_earlier_one_had() -> None:
    nv = NiiVue()
    hot = {"colormap": "hot"}
    nv.load_volumes([{"url": "a"}])
    nv.add_volume({"url": "typo"})
    nv.set_volume(1, hot)
    nv.add_volume({"url": "b"})
    nv.set_volume(1, hot)
    _report(nv, 1, ok=False)
    _report(nv, 3, ok=True)
    _report(nv, 3, ok=False)  # by another tab
    assert _log(nv)[-2:] == [("addVolume", {"url": "b"}), ("setVolume", 1, hot)]


def test_a_loop_of_updates_keeps_the_last() -> None:
    nv = NiiVue()
    for i in range(4):
        nv.update_volume_data(0, [i, i])
        nv.recalculate_cal_min_max(0)
    assert _log(nv) == [("updateVolumeData", 0, [3, 3]), ("recalculateCalMinMax", 0)]
    for _ in range(2):  # the page asks again while it waits
        nv._dispatch_message({"kind": "replay", "page": "p"})
    assert [m["body"]["cmd"] for m in nv._msg_inbox].count("__replay__") == 1


def test_a_crosshair_in_mm_keeps_the_image_it_was_set_on() -> None:
    nv = NiiVue()
    for name in ("a", "b"):
        nv.load_volumes([{"url": name}])
        _report(nv, -1, ok=True)
        if name == "a":
            nv.set_crosshair_pos([1, 2, 3])
    assert [cmd for cmd, *_ in _log(nv)] == ["loadVolumes", "setCrosshairPos", "loadVolumes"]
    # Once moved, crosshair_pos holds it as a fraction, as NiiVue does.
    _report(nv, 1, ok=True)
    assert _log(nv) == [("loadVolumes", [{"url": "b"}])]
    nv.set_volume_affine(0, [[2]])
    nv.set_crosshair_pos([1, 2, 3])
    nv.set_volume_affine(0, [[3]])
    assert [cmd for cmd, *_ in _log(nv)][1:] == [
        "setVolumeAffine",
        "setCrosshairPos",
        "setVolumeAffine",
    ]
