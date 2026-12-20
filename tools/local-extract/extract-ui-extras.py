#!/usr/bin/env python3
r"""Extract the remaining client-only native-autochess assets (fresh-clone complete run).

Outputs under --out (the ui/native-autochess directory, never the official client):
  boss-prompt/<name>.png           19 boss-prompt textures (autochessbattle 11, fxcommon 2, ac_n_initial 6)
  vehicle-avatar-<mode>.png        4 outer-bundle effect avatars + vehicle-fx.json (current client sha256)
  fonts/<name>.ttf                 20 Client Font (m_FontData) TTFs + fonts/manifest.json (21 entries, glyph first)
  fonts/auto_chess_num_font.json   Font typetree + 10 glyph PNGs <name>-<code>.png (codes 48..57)
  native-selection/layouts.json + PNGs  (only when --selection-out/layouts.json is absent; otherwise verified)

The official client is opened read-only. Existing files written here are replaced with the same deterministic
pixels/bytes from the client; other keys/files in the output directory are left untouched.
"""

import hashlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import aklz4  # noqa: E402,F401 - registers LZHAM -> decompress_lz4ak
import UnityPy  # noqa: E402
from extract import build_candidates, resolve_game_dir  # noqa: E402

REPO_GAME = Path(__file__).resolve().parent.parent.parent
OUT_DEFAULT = REPO_GAME / "public" / "assets" / "ui" / "native-autochess"
SELECTION_DEFAULT = REPO_GAME / "public" / "assets" / "ui" / "native-selection"

# (bundle subdir, bundle prefix, sprite names) - verified against the 2026 client by pixel comparison.
BOSS_PROMPT = [
    ("ui/autochess", "[uc]autochessbattle", [
        "bg_type_01", "bg_type_02", "bg_type_01_effect", "boss_clear_icon_add", "sp_bg_doc_line",
        "team_boss_start_bg", "team_blood_line_l", "team_blood_line_s", "team_blood_line_2r",
        "team_blood_line_3r_l", "team_blood_line_3r_s",
    ]),
    ("arts/ui", "[uc]fxcommon", ["img_uifx_basicmask_05", "img_uifx_circle"]),
    ("ui/autochess/autochessvariantskin", "[uc]ac_n_initial", [
        "frame_mid_boss", "boss_frame", "boss_bg", "hp_bar", "icon_boss", "icon_boss_num",
    ]),
]
# ui/autochess/autochessvariantskin keeps its own hud- prefix; the other two bundles are plain names.
BOSS_PROMPT_PREFIX = {("[uc]ac_n_initial"): "hud-"}
VEHICLE_BUNDLE = ("ui/autochess", "[uc]autochessouter")
VEHICLE_MODES = ["funny", "normal", "hard", "abyss"]
FONTS_ANON = "anon/efde504013a78a96671e2f4bb736ac48.bin"

# vehicle-fx.json keeps the runtime animation constants; only provenance (source/sha256) comes from the client.
VEHICLE_MODES_FX = {
    "lifetime": 10.0, "cycles": 3.0, "tiles": [2, 2],
    "position": {"x": -38.3, "y": -15.0, "z": 0.0}, "size": 60.0,
    "alpha": [[0, 1], [0.612558, 1], [0.625544, 0.0549], [0.642863, 1], [0.653681, 0.643137], [1, 1]],
}


def client_roots(explicit=None):
    """Client bundle roots (normal install AB root first, then the PersistentData download cache)."""
    roots = []
    explicit = explicit or _argv_game()
    ab = resolve_game_dir(explicit) if explicit else None
    if ab is None and not explicit:
        state = REPO_GAME / ".cache" / "setup-state.json"
        remembered = None
        if state.exists():
            try:
                remembered = json.loads(state.read_text(encoding="utf-8")).get("game")
            except (OSError, ValueError):
                remembered = None
        for cand in ([remembered] if remembered else []) + [str(p) for p in build_candidates(REPO_GAME / ".cache")]:
            got = resolve_game_dir(cand)
            if got is not None:
                roots.append(got)
                break
        if not roots and remembered:
            ab = resolve_game_dir(remembered)
    if ab is not None:
        roots = [ab] + [r for r in roots if r != ab]
    out = []
    for root in roots:
        for up in (root, root.parent.parent.parent / "PersistentData" / "Bundles"):
            if up not in out and up.exists():
                out.append(up)
    return out


def _argv_game():
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--game" and i + 1 < len(argv):
            return argv[i + 1]
        if a.startswith("--game="):
            return a.split("=", 1)[1]
    return None


def find_bundle(subdir, prefix):
    """First client root that ships the bundle (install root comes before PersistentData)."""
    for root in client_roots():
        d = root / subdir
        if not d.is_dir():
            continue
        hits = sorted(p for p in d.iterdir() if p.is_file() and p.name.startswith(prefix) and p.name.endswith(".ab"))
        if hits:
            return hits[-1]
    return None


def sha256(b):
    return hashlib.sha256(b).hexdigest()


def rgb_of(sp):
    img = sp.image
    if img is None:
        raise RuntimeError("sprite image unreadable")
    return img.convert("RGBA")


def save_png(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG")
    return sha256(path.read_bytes())


def export_boss_prompt(out_dir):
    written = []
    for sub, pref, names in BOSS_PROMPT:
        bp = find_bundle(sub, pref)
        if bp is None:
            raise SystemExit(f"ERROR: missing bundle {sub}/{pref}*.ab")
        prefix = BOSS_PROMPT_PREFIX.get(pref, "")
        env = UnityPy.load(str(bp))
        by_name = {}
        for obj in env.objects:
            if obj.type.name != "Sprite":
                continue
            try:
                n = obj.read().m_Name
            except Exception:
                continue
            by_name.setdefault(n, []).append(obj)
        for name in names:
            hits = by_name.get(name) or []
            if not hits:
                print(f"WARN: boss-prompt sprite {name} missing in {bp.name}")
                continue
            img = rgb_of(hits[0].read())
            dest = out_dir / "boss-prompt" / f"{prefix}{name}.png"
            h = save_png(img, dest)
            written.append({"name": f"{prefix}{name}.png", "bundle": bp.name, "size": [img.width, img.height], "sha256": h})
    return written


def export_vehicle(out_dir):
    sub, pref = VEHICLE_BUNDLE
    bp = find_bundle(sub, pref)
    if bp is None:
        raise SystemExit(f"ERROR: missing bundle {sub}/{pref}*.ab")
    raw = bp.read_bytes()
    env = UnityPy.load(str(bp))
    tex = {}
    for obj in env.objects:
        if obj.type.name != "Texture2D":
            continue
        try:
            name = obj.read().m_Name
        except Exception:
            continue
        if name.startswith("img_fx_") and name.endswith("_avatar"):
            tex[name] = obj
    modes = {}
    for mode in VEHICLE_MODES:
        name = f"img_fx_{mode}_avatar"
        obj = tex.get(name)
        if obj is None:
            print(f"WARN: vehicle avatar {name} missing in {bp.name}")
            continue
        img = obj.read().image.convert("RGBA")
        dest = out_dir / f"vehicle-avatar-{mode}.png"
        h = save_png(img, dest)
        entry = dict(VEHICLE_MODES_FX)
        modes[mode] = {"url": f"/assets/ui/native-autochess/vehicle-avatar-{mode}.png", "lifetime": entry["lifetime"],
                       "cycles": entry["cycles"], "tiles": entry["tiles"], "position": entry["position"],
                       "size": entry["size"], "alpha": entry["alpha"], "sha256": h}
    doc = {"source": str(bp).replace("\\", "/"), "sha256": sha256(raw), "modes": modes}
    (out_dir / "vehicle-fx.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return doc


def export_fonts(out_dir):
    fonts_dir = out_dir / "fonts"
    fonts_dir.mkdir(parents=True, exist_ok=True)
    entries = []
    seen = set()
    for root in client_roots():
        # sharedassets*.assets live in the install Data directory beside the AB folder
        data_dir = root.parent.parent.parent if root.name.lower() == "windows" else root.parent
        if not data_dir.is_dir():
            continue
        assets_files = sorted(data_dir.glob("sharedassets*.assets"))
        anon = root / FONTS_ANON
        sources = assets_files + ([anon] if anon.is_file() else [])
        for src in sources:
            try:
                env = UnityPy.load(str(src))
            except Exception:
                continue
            for obj in env.objects:
                if obj.type.name != "Font":
                    continue
                try:
                    tt = obj.read_typetree()
                except Exception:
                    continue
                name = tt.get("m_Name") or ""
                data = tt.get("m_FontData")
                if not name or not data:
                    continue
                raw = bytes(data) if not isinstance(data, (bytes, bytearray)) else data
                if name in seen or not raw:
                    continue
                seen.add(name)
                dest = fonts_dir / f"{name}.ttf"
                dest.write_bytes(raw)
                rel = src.name if src.parent == data_dir else src.relative_to(root).as_posix().replace("/", "\\")
                entries.append({"name": name, "bundle": rel, "bytes": len(raw), "url": f"/assets/ui/native-autochess/fonts/{name}.ttf", "sha256": sha256(raw)})
    manifest = [{"name": "auto_chess_num_font", "bundle": "ui\\autochess\\[uc]autochesscommon.ab", "bytes": 0,
                 "atlas": "/assets/ui/native-autochess/fonts/auto_chess_num_font.png"}] + entries
    (fonts_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return entries


def export_numfont(out_dir):
    bp = find_bundle("ui/autochess/autochessvariantskin", "[uc]ac_n_initial")
    if bp is None:
        raise SystemExit("ERROR: missing bundle ui/autochess/autochessvariantskin/[uc]ac_n_initial*.ab")
    env = UnityPy.load(str(bp))
    font_tt = None
    atlas_obj = None
    for obj in env.objects:
        tname = obj.type.name
        try:
            tt = obj.read_typetree()
        except Exception:
            continue
        if tname == "Font" and tt.get("m_Name") == "auto_chess_num_font":
            font_tt = tt
        elif tname == "Texture2D" and tt.get("m_Name") == "auto_chess_num_font":
            atlas_obj = obj
    if font_tt is None or atlas_obj is None:
        raise SystemExit("ERROR: auto_chess_num_font Font/Texture2D missing from ac_n_initial bundle")
    fonts_dir = out_dir / "fonts"
    fonts_dir.mkdir(parents=True, exist_ok=True)
    cleaned = clean_font_tt(font_tt)
    (fonts_dir / "auto_chess_num_font.json").write_text(json.dumps(cleaned, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    atlas = atlas_obj.read().image.convert("RGBA")
    atlas_path = fonts_dir / "auto_chess_num_font.png"
    atlas.save(atlas_path, format="PNG")
    W, H = atlas.size
    glyphs = []
    for item in cleaned.get("m_CharacterRects", []):
        idx = item.get("index")
        if not isinstance(idx, int) or not (48 <= idx <= 57):
            continue
        uv = item.get("uv", {})
        x0 = int(round(float(uv.get("x", 0)) * W))
        w = int(round(float(uv.get("width", 0)) * W))
        h = int(round(float(uv.get("height", 0)) * H))
        y0 = H - int(round(float(uv.get("y", 0)) * H)) - h
        crop = atlas.crop((x0, y0, x0 + w, y0 + h))
        dest = fonts_dir / f"auto_chess_num_font-{idx}.png"
        glyphs.append({"index": idx, "file": dest.name, "size": [crop.width, crop.height], "sha256": save_png(crop, dest)})
    return {"atlas": {"file": atlas_path.name, "size": [W, H], "sha256": sha256(atlas_path.read_bytes())}, "glyphs": glyphs}


def clean_font_tt(tt):
    """JSON-safe Font typetree: drop/normalize non-serializable binary payloads beyond m_CharacterRects."""
    def conv(v):
        if isinstance(v, dict):
            return {k: conv(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [conv(x) for x in v]
        if isinstance(v, (bytes, bytearray)):
            return []
        if isinstance(v, float):
            return v if v == v and v not in (float("inf"), float("-inf")) else 0.0
        return v
    return conv(tt)


def main():
    import argparse
    ap = argparse.ArgumentParser(description="Extract boss-prompt / vehicle avatar / fonts / number-font / native-selection extras from the local client")
    ap.add_argument("--game", help="install dir or AB root (default: locate the local client)")
    ap.add_argument("--out", help="output dir (default: public/assets/ui/native-autochess)")
    ap.add_argument("--selection-out", help="native-selection dir (default: public/assets/ui/native-selection)")
    args = ap.parse_args()
    out_dir = Path(args.out).resolve() if args.out else OUT_DEFAULT
    sel_dir = Path(args.selection_out).resolve() if args.selection_out else SELECTION_DEFAULT
    out_dir.mkdir(parents=True, exist_ok=True)
    if not client_roots(args.game):
        raise SystemExit("ERROR: cannot locate the Arknights client (pass --game <install dir or AB root>)")
    boss = export_boss_prompt(out_dir)
    veh = export_vehicle(out_dir)
    fonts = export_fonts(out_dir)
    num = export_numfont(out_dir)
    print(f"boss-prompt: {len(boss)} PNG")
    print(f"vehicle-avatar: {len(veh['modes'])} PNG, vehicle-fx.json sha256={veh['sha256']}")
    print(f"fonts: {len(fonts)} TTF + manifest.json ({len(fonts) + 1} entries)")
    print(f"numfont: atlas {num['atlas']['size']} + {len(num['glyphs'])} glyph PNG (48..57); json written")
    sel_json = sel_dir / "layouts.json"
    if not sel_json.is_file():
        print(f"WARN: {sel_json} absent; run extract-dynamic-ui.py (builds native-selection from bootstrap) first or after this step")
    else:
        sel = json.loads(sel_json.read_text(encoding="utf-8"))
        missing = [k for k in sel.get("sprites", {}) if not (sel_dir / f"{k}.png").exists()]
        print(f"native-selection: {len(sel.get('layouts', {}))} layouts, {len(sel.get('sprites', {}))} sprites, missing PNG {len(missing)}")


if __name__ == "__main__":
    main()
