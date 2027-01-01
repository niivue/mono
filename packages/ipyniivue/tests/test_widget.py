from __future__ import annotations

import base64

import pytest
import traitlets

from ipyniivue import NiiVue, SliceType
from ipyniivue._generated import _JS_UNDEFINED, _UNSET, _make_args
from ipyniivue.widget import _decode_js_value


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

    slots = [item["body"]["_slot"] for item in nv._msg_inbox[:2]]
    nv._msg_inbox_ack = 1
    assert [getattr(nv, slot) for slot in slots] == [b"", b"second"]
    assert nv.traits()[slots[0]].default_value == b""
    nv.add_volume_from_bytes("c.nii", b"third")
    assert nv._msg_inbox[-1]["body"]["_slot"] == slots[0]
    assert getattr(nv, slots[0]) == b"third"
