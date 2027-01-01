"""What Python remembers of a scene, for a page that starts without it."""

from __future__ import annotations

from typing import Any

# What each command changes. Loads and clears replace everything of a part.
_LOADS = {"loadVolumes": "volumes", "loadMeshes": "meshes", "loadAnnotationsJSON": "annotations"}
_CLEARS = {
    "removeAllVolumes": "volumes",
    "removeAllMeshes": "meshes",
    "removeAllSignals": "signals",
    "clearAnnotations": "annotations",
}
# One more item, after the others: no index changes.
_ADDS = {
    "addVolume": "volumes",
    "addMesh": "meshes",
    "addMeshLayer": "meshes",
    "loadSignals": "signals",
    "addSignal": "signals",
    "addMrsiSignal": "signals",
    "addAnnotation": "annotations",
}
# Commands after which an index may name another item, or nobody knows how many
# there are. None: any part.
_SHUFFLES = {
    "removeVolume": "volumes",
    "moveVolumeUp": "volumes",
    "moveVolumeDown": "volumes",
    "moveVolumeToTop": "volumes",
    "moveVolumeToBottom": "volumes",
    "__ext_apply_image_transform": "volumes",
    "removeMesh": "meshes",
    "removeMeshLayer": "meshes",
    "removeSignal": "signals",
    "removeAnnotation": "annotations",
    "removeAnnotations": "annotations",
    "replaceAnnotations": "annotations",
    "annotationUndo": "annotations",
    "annotationRedo": "annotations",
    "loadDocument": None,
    "loadImage": None,
    "addImage": None,
}
# Commands that depend on what came before, so every one is kept, in order.
_STEPS = {
    "resetVolumeAffine": "volumes",
    "applyVolumeTransform": "volumes",
    "setVolumeChunkGrid": "volumes",
    "loadDeferred4DVolumes": "volumes",
    "loadImgV1": "volumes",
    "moveCrosshairInVox": "view",
    "resetSettings": "page",
}
# Commands that set how something looks, and the positions of the arguments
# that say what: a later call on the same target replaces the earlier one.
_DISPLAY: dict[str, tuple[str, tuple[int, ...]]] = {
    "setVolume": ("volumes", (0,)),
    "setFrame4D": ("volumes", (0,)),
    "setVolumeAffine": ("volumes", (0,)),
    "setModulationImage": ("volumes", (0,)),
    "setVolumeBrickOpacity": ("volumes", (0,)),
    "setVolumeChunkExplode": ("volumes", (0,)),
    "updateVolumeData": ("volumes", (0,)),
    "recalculateCalMinMax": ("volumes", (0,)),
    "setAtlasOutline": ("volumes", (1,)),
    "setMesh": ("meshes", (0,)),
    "setTractOptions": ("meshes", (0,)),
    "setConnectomeOptions": ("meshes", (0,)),
    "updateMeshPositions": ("meshes", (0,)),
    "setMeshLayerProperty": ("meshes", (0, 1)),
    "setMeshLayerFrame4D": ("meshes", (0, 1)),
    "setSignal": ("signals", (0,)),
    "setGraphRange": ("signals", ()),
    "setAnnotationText": ("annotations", (0,)),
    "setCrosshairPos": ("view", ()),
    "setClipPlane": ("view", ()),
    "setClipPlanes": ("view", ()),
    "setClipPlaneDepthAziElev": ("view", (3,)),
    "setViewport": ("view", ()),
    # A document leaves these alone.
    "setGlobalCamera": ("page", ()),
    "setInstances": ("page", ()),
    "setBounds": ("page", ()),
    "clearBounds": ("page", ()),
    "setDragMode": ("page", ()),
    "loadMatcap": ("page", ()),
    "setFontFromUrl": ("page", ()),
    "addColormap": ("page", (0,)),
    "addColormapFromUrl": ("page", (1,)),
    "broadcastTo": ("page", ()),
}
_PARTS = {
    **_LOADS,
    **_CLEARS,
    **_ADDS,
    **_SHUFFLES,
    **_STEPS,
    **{cmd: part for cmd, (part, _) in _DISPLAY.items()},
}
# Changing these also changes other options, or merges with what was set.
_SIDE_EFFECTS = {"colormap", "colorBy", "display"}
# Each of these uses the frame, voxels or window another one left.
_FRAME = {"setFrame4D", "updateVolumeData", "recalculateCalMinMax"}

Command = dict[str, Any]


def queue_role(cmd: str) -> dict[str, str]:
    """What lets a later load skip this command while it waits in the browser."""
    if cmd in ("loadVolumes", "loadMeshes"):
        return {"_role": "load", "_part": _LOADS[cmd]}
    if cmd in _DISPLAY:
        return {"_role": "display", "_part": _DISPLAY[cmd][0]}
    return {}


def is_reported(cmd: str) -> bool:
    """Whether the browser should say how the command went: see `settle`."""
    return _is_load(cmd) or cmd in _ADDS or _is_crosshair(cmd)


def _is_load(cmd: str) -> bool:
    return cmd in _LOADS or cmd in ("loadDocument", "loadImage", "addImage")


def _is_crosshair(cmd: str) -> bool:
    return cmd in ("setCrosshairPos", "moveCrosshairInVox")


class Scene:
    """The commands that rebuild the scene, without those a later one undid.

    What a command replaced is dropped only when the browser has reported that
    it worked, as NiiVue keeps the old volumes when a load fails.
    """

    def __init__(self) -> None:
        self._commands: list[Command] = []

    def commands(self, assume_loaded: bool = False) -> list[Command]:
        """The commands to replay. Without a browser to ask, assume loads work."""
        commands = self._commands
        if assume_loaded:
            settled = [{**c, "pending": _is_crosshair(c["cmd"])} for c in commands]
            return [{"cmd": c["cmd"], "args": c["args"]} for c in _compact(settled)]
        return [
            {
                "cmd": c["cmd"],
                "args": c["args"],
                "_kept": c["seq"],
                **({"_id": c["seq"]} if c["pending"] else {}),
            }
            for c in commands
        ]

    def add(self, cmd: str, args: list[Any], seq: int) -> bool:
        """Remember a command. Returns whether it is part of the scene."""
        if cmd not in _PARTS:
            return False
        new: Command = {"cmd": cmd, "args": args, "seq": seq, "pending": is_reported(cmd)}
        if cmd == "recalculateCalMinMax":
            self._forget_update(args)
        # ponytail: a mesh file may bring layers Python cannot count, so replacing
        # a layer by remove_mesh_layer + add_mesh_layer keeps them all.
        # set_mesh_layer_values does not grow.
        if cmd not in _DISPLAY or self._supersede(new):
            self._commands = _compact([*self._commands, new])
        return True

    def settle(
        self, seq: int, ok: bool, skipped: bool = False, kept: list[int] | None = None
    ) -> None:
        """Learn how a command went, or that a newer load made it pointless.

        `kept`: which items of a failed mesh load replaced the old meshes.
        """
        for i, c in enumerate(self._commands):
            # A second tab also reports; the first one counts.
            if c["seq"] != seq or not c["pending"]:
                continue
            rest = self._commands[i + 1 :]
            if skipped:  # with the display commands meant for it
                part = _PARTS[c["cmd"]]
                end = next((n for n, r in enumerate(rest) if r["cmd"] == c["cmd"]), len(rest))
                rest = [
                    r
                    for n, r in enumerate(rest)
                    if n >= end or r["cmd"] not in _DISPLAY or _PARTS[r["cmd"]] != part
                ]
            # The browser also sent where the crosshair is: see `crosshair_pos`.
            keep = ok and not _is_crosshair(c["cmd"])
            settled = [{**c, "pending": False}] if keep else []
            if kept is not None:
                loaded = c["args"][0] if isinstance(c["args"][0], list) else c["args"][:1]
                args = [[loaded[n] for n in kept]]
                settled = [{**c, "cmd": "loadMeshes", "args": args, "pending": False}]
            self._commands = _compact(self._commands[:i] + settled + rest)
            return

    def _forget_update(self, args: list[Any]) -> None:
        """Keep one pair of a loop that updates voxels, then recalculates the window."""
        tail = self._commands[-3:]
        update = "updateVolumeData"
        if (
            [c["cmd"] for c in tail] == [update, "recalculateCalMinMax", update]
            and tail[1]["args"] == args
            and tail[0]["args"][0] == tail[2]["args"][0] == args[0]
            and _same_length(tail[0]["args"], tail[2]["args"])
        ):
            del self._commands[-3:-1]

    def _supersede(self, new: Command) -> bool:
        """Drop what `new` sets again. Returns whether it still does anything."""
        cmd, args = new["cmd"], new["args"]
        part, positions = _DISPLAY[cmd]

        def target(a: list[Any]) -> list[Any]:
            return [a[i] if i < len(a) else None for i in positions]

        def blocks(c: Command) -> bool:
            if c["cmd"] == "resetSettings":
                return True
            if cmd == "setVolumeAffine" and _is_crosshair(c["cmd"]):
                return True  # its mm are on the earlier grid
            if _PARTS[c["cmd"]] not in (part, None):
                return False
            # After these, an index may name another item, or its first.
            if any(c["cmd"] in kind for kind in (_LOADS, _CLEARS, _ADDS, _SHUFFLES, _STEPS)):
                return True
            return c["cmd"] != cmd and _uses_frame(c) and _uses_frame(new)

        options = positions and len(args) == len(positions) + 1 and isinstance(args[-1], dict)
        options = options and cmd != "addColormap"
        if options:
            new["args"] = args = [*args[:-1], dict(args[-1])]
        changed = set()  # options with side effects that a nearer command set
        for i in range(len(self._commands) - 1, -1, -1):
            c = self._commands[i]
            if blocks(c):
                break
            if c["cmd"] != cmd or target(c["args"]) != target(args):
                continue
            if options and isinstance(c["args"][-1], dict):
                rest = dict(c["args"][-1])
                for key in list(rest):
                    if key in _SIDE_EFFECTS:
                        if key not in changed and rest[key] == args[-1].get(key):
                            del args[-1][key]  # already so
                        changed.add(key)
                    elif key in args[-1]:
                        del rest[key]
                if rest:
                    self._commands[i] = {**c, "args": [*c["args"][:-1], rest]}
                    continue
            elif cmd == "updateVolumeData" and not _same_length(c["args"], args):
                break
            del self._commands[i]
        return not options or bool(args[-1])


def _compact(commands: list[Command]) -> list[Command]:
    """Drop what commands that are known to have worked made pointless."""
    i = 0
    while i < len(commands):
        cmd, part = commands[i]["cmd"], _PARTS[commands[i]["cmd"]]
        before = commands[:i]
        after = commands[i:]
        # A position in mm needs the image it was set on.
        waits = any(
            c["pending"]
            and (
                _PARTS[c["cmd"]] in (part, None) or (part == "volumes" and _is_crosshair(c["cmd"]))
            )
            for c in before
        )
        if commands[i]["pending"]:
            pass
        elif cmd == "loadDocument":
            before = [c for c in before if _PARTS[c["cmd"]] == "page"]
        elif (cmd in _LOADS or cmd in _CLEARS) and not (
            part == "volumes" and any(_is_crosshair(c["cmd"]) for c in before)
        ):
            before = [c for c in before if _PARTS[c["cmd"]] != part]
        elif cmd in ("removeVolume", "removeMesh") and not waits:
            kept = _forget(before, part, commands[i]["args"])
            if kept is not None:
                before, after = kept, after[1:]
                commands = before + after
                i = len(before)
                continue
        commands = before + after
        i = len(before) + 1
    return commands


def _forget(commands: list[Command], part: str | None, args: list[Any]) -> list[Command] | None:
    """Make it as if the item being removed had never been added.

    Items are only ever added at the end, so until something moves them each
    keeps its index. None: not known.
    """
    items: list[tuple[int, int | None]] | None = []
    for i, c in enumerate(commands):
        cmd = c["cmd"]
        if _PARTS[cmd] not in (part, None):
            continue
        if cmd in _LOADS:
            loaded = c["args"][0]
            items = [(i, j) for j in range(len(loaded) if isinstance(loaded, list) else 1)]
        elif cmd in _CLEARS:
            items = []
        elif cmd in _SHUFFLES and cmd != "removeMeshLayer":
            items = None
        elif items is not None and cmd in ("addVolume", "addMesh"):
            items.append((i, None))
    index = args[0] if args else None
    if items is None or not isinstance(index, int) or not 0 <= index < len(items):
        return None
    if part == "volumes":
        commands = _pin_ids(commands, items)
    source, member = items[index]
    kept = commands[:source]
    if member is not None:
        load = commands[source]
        loaded = load["args"][0]
        rest = loaded[:member] + loaded[member + 1 :] if isinstance(loaded, list) else []
        kept.append({**load, "args": [rest, *load["args"][1:]]})
    for c in commands[source + 1 :]:
        at = _index_position(c["cmd"]) if _PARTS[c["cmd"]] == part else None
        if at is not None and at < len(c["args"]) and isinstance(c["args"][at], int):
            if c["args"][at] == index:
                continue
            if c["args"][at] > index:
                shifted = [*c["args"]]
                shifted[at] -= 1
                c = {**c, "args": shifted}
        kept.append(c)
    return kept


def _pin_ids(commands: list[Command], items: list[tuple[int, int | None]]) -> list[Command]:
    """Write down the id of each volume NiiVue had to number, as `map-2`.

    It keeps that id when the other copy goes: see `uniqueVolumeId` in volumeIds.ts.
    """
    commands = list(commands)
    ids: set[Any] = set()
    for source, member in items:
        c = commands[source]
        loaded, at = c["args"][0], member or 0
        item = loaded[at] if isinstance(loaded, list) else loaded
        name = item.get("id") or item.get("name") or item.get("url")
        unique, n = name, 2
        while unique in ids:
            unique, n = f"{name}-{n}", n + 1
        ids.add(unique)
        if unique != name:
            item = {**item, "id": unique}
            if isinstance(loaded, list):
                item = [*loaded[:at], item, *loaded[at + 1 :]]
            commands[source] = {**c, "args": [item, *c["args"][1:]]}
    return commands


def _index_position(cmd: str) -> int | None:
    """Which argument is the index of a volume or mesh."""
    if cmd in _DISPLAY:
        positions = _DISPLAY[cmd][1]
        return positions[0] if positions else None
    return None if cmd in _LOADS or cmd in ("addVolume", "addMesh") else 0


def _uses_frame(c: Command) -> bool:
    options = c["args"][-1] if c["cmd"] == "setVolume" else None
    return c["cmd"] in _FRAME or (isinstance(options, dict) and "frame4D" in options)


def _same_length(a: list[Any], b: list[Any]) -> bool:
    """Whether two voxel updates write the same voxels: one frame, or all."""
    return len(a) > 1 and len(b) > 1 and len(a[1]) == len(b[1])
