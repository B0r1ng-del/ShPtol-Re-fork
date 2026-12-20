#!/usr/bin/env python3
r"""
Read-only UnityPy extractor for Arknights Stronghold Protocol (卫戍协议)
prepare-phase UI prefabs:
  - auto_chess_prepare_page & common/ (prepare shell, bkg, trackpoint)
  - stageinfo/  (M1: 确认本局信息)
  - diychoose/  (M2: 自选干员 / 编队确认)
  - bandchoose/ (M3: 策略轮选)
  - battleready/ (M4: 协议开始 / 战前亮相)

Outputs:
  - game/public/assets/ui/prepare-native/prepare-layouts.json
  - game/public/assets/ui/prepare-native/sprites/*.webp

NEVER writes to H:\Arknights.
r"""

import hashlib
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE / 'local-extract') not in sys.path:
    sys.path.insert(0, str(HERE / 'local-extract'))
import aklz4  # noqa: E402,F401  (registers the LZ4AK decoder before UnityPy loads a bundle)
import UnityPy  # noqa: E402
import extract  # noqa: E402  (client location shared with the other extractors)

ARKNIGHTS_BUNDLES = Path(r"H:\Arknights\Arknights_Data\PersistentData\Bundles")
ARKNIGHTS_STREAMING_BUNDLES = Path(r"H:\Arknights\Arknights_Data\StreamingAssets\AB\Windows")
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "assets" / "ui" / "prepare-native"
SPRITE_DIR = OUT_DIR / "sprites"

TARGET_PREFAB_PREFIXES = (
    "dyn/ui/autochess/[uc]autochessouter/auto_chess_prepare_page.prefab",
    "dyn/ui/autochess/[uc]autochessouter/common/",
    "dyn/ui/autochess/[uc]autochessouter/stageinfo/",
    "dyn/ui/autochess/[uc]autochessouter/diychoose/",
    "dyn/ui/autochess/[uc]autochessouter/bandchoose/",
    "dyn/ui/autochess/[uc]autochessouter/battleready/",
)

# Runtime-loaded sprites (loaded via *_hub.asset in Unity rather than statically bound to Image.m_Sprite)
EXTRA_SPRITE_EXACT = {
    # Enemy type icons (特训敌人 + Boss)
    "autochess_icon_boss", "critic_icon", "dot_icon", "element_icon", "fly_icon",
    "invisible_icon", "reborn_icon", "reflection_icon", "special_icon", "times_icon",
    # DIY tier icons & row backgrounds
    "diy_choose_level_icon_5_c", "diy_choose_level_icon_5_g",
    "diy_choose_level_icon_6_c", "diy_choose_level_icon_6_g",
    "bg_line_1", "bg_line_1_top", "bg_line_2", "bg_line_2_top",
    "bg_line_3", "bg_line_3_top", "bg_line_4", "bg_line_4_top",
    "bg_line_5", "bg_line_5_top", "bg_line_6", "bg_line_6_top",
    "num_bg", "num_line", "diy_icon", "img_diy_icon",
    # Operator card badges & frames
    "img_chess_level_1", "img_chess_level_2", "img_chess_level_3",
    "img_chess_level_4", "img_chess_level_5", "img_chess_level_6",
    "chess_level_icon_1", "chess_level_icon_2", "chess_level_icon_3",
    "chess_level_icon_4", "chess_level_icon_5", "chess_level_icon_6",
    "shop_level_icon_1", "shop_level_icon_2", "shop_level_icon_3",
    "shop_level_icon_4", "shop_level_icon_5", "shop_level_icon_6",
    "char_elite_base_0", "char_elite_base_1", "char_elite_base_2",
    "char_elite_gold_0", "char_elite_gold_1", "char_elite_gold_2",
    "img_char_card_bg_mask", "char_mask",
    # Topbar / mascot / mode icons / stageinfo / bandchoose extras
    "img_return", "img_delay_bg", "entry_id_card_robot", "img_char_spine_outer",
    "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
    "countdown", "bar_solid", "bar_shadow",
    "chess_frame_level_five", "chess_frame_level_six", "chess_frame_normal",
    "mode_abyss_icon", "mode_fast_icon", "mode_funny_icon",
    "mode_hard_icon", "mode_normal_icon", "mode_training_icon",
    "title_team_logo_bg", "title_team_logo_master", "title_team_logo_victor",
    "img_bond_item_bkg", "img_bond_bkg", "img_bond_banned_bkg", "img_bond_banned",
    "img_chess_banned", "img_chess_banned_mask", "img_list_title_bkg",
    "img_list_title_text_bkg", "img_title_icon_perm_bond", "img_title_icon_temp_bond",
    "img_title_icon_chess", "img_title_icon_enemy", "img_bond_title_tip_bkg",
    "img_player_bg", "img_player_confirmed", "img_player_list_frame",
    "img_ready_bg", "img_confirm_btn_bkg", "img_enemy_frame",
    "img_split", "img_split_line", "img_check",
}


def find_bundle(subdir: str, prefix: str) -> Path | None:
    for root in (ARKNIGHTS_BUNDLES, ARKNIGHTS_STREAMING_BUNDLES):
        d = root / subdir
        if not d.exists():
            continue
        matches = sorted(p for p in d.iterdir() if p.is_file() and p.name.startswith(prefix) and p.name.endswith(".ab"))
        if matches:
            return matches[-1]
    return None


def configure_paths(game=None, out_dir=None):
    """Point the module at a client (--game) and output dir (--out). Default keeps the old local paths."""
    global ARKNIGHTS_BUNDLES, ARKNIGHTS_STREAMING_BUNDLES, OUT_DIR, SPRITE_DIR
    ab = extract.locate_client(game) if game else extract.locate_client()
    if game and (not ab or not ab.exists()):
        raise RuntimeError(f"No client found at --game {game}")
    if ab and ab.exists():
        ARKNIGHTS_STREAMING_BUNDLES = ab
        data_dir = ab.parents[2] if ab.parent.name.lower() == 'ab' else None
        ARKNIGHTS_BUNDLES = (data_dir / 'PersistentData' / 'Bundles') if data_dir is not None else Path('Z:/no-such-PD')
    if out_dir:
        OUT_DIR = Path(out_dir)
        SPRITE_DIR = OUT_DIR / 'sprites'


def safe_filename(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_\-]", "_", name).strip("_") or "sprite"


def r4(v: float) -> float:
    return round(float(v), 4)


def vec2(v) -> dict:
    if isinstance(v, dict):
        return {"x": r4(v.get("x", 0)), "y": r4(v.get("y", 0))}
    return {"x": r4(getattr(v, "x", 0)), "y": r4(getattr(v, "y", 0))}


def vec3(v) -> dict:
    if isinstance(v, dict):
        return {"x": r4(v.get("x", 1)), "y": r4(v.get("y", 1)), "z": r4(v.get("z", 1))}
    return {"x": r4(getattr(v, "x", 1)), "y": r4(getattr(v, "y", 1)), "z": r4(getattr(v, "z", 1))}


def quat(v) -> dict:
    if isinstance(v, dict):
        return {"x": r4(v.get("x", 0)), "y": r4(v.get("y", 0)), "z": r4(v.get("z", 0)), "w": r4(v.get("w", 1))}
    return {"x": r4(getattr(v, "x", 0)), "y": r4(getattr(v, "y", 0)), "z": r4(getattr(v, "z", 0)), "w": r4(getattr(v, "w", 1))}


def color_dict(c) -> dict:
    if isinstance(c, dict):
        return {
            "r": r4(c.get("r", 1)),
            "g": r4(c.get("g", 1)),
            "b": r4(c.get("b", 1)),
            "a": r4(c.get("a", 1)),
        }
    return {"r": 1, "g": 1, "b": 1, "a": 1}


def main():
    import argparse
    ap = argparse.ArgumentParser(description="Extract the native autochess prepare UI layouts/sprites (read-only client)")
    ap.add_argument("--game", help="install directory or AssetBundle root (default: locate the client)")
    ap.add_argument("--out", help="output directory (default: public/assets/ui/prepare-native)")
    args = ap.parse_args()
    configure_paths(args.game, args.out)
    outer_ab = find_bundle("ui/autochess", "[uc]autochessouter")
    common_ab = find_bundle("ui/autochess", "[uc]autochesscommon")
    act3_ab = find_bundle("activity", "[uc]act3autochess")
    init_skin_ab = find_bundle("ui/autochess/autochessvariantskin", "[uc]ac_n_initial")

    if not outer_ab:
        print("ERROR: [uc]autochessouter*.ab not found in", ARKNIGHTS_BUNDLES, file=sys.stderr)
        sys.exit(1)

    bundle_paths = [p for p in (outer_ab, common_ab, act3_ab, init_skin_ab) if p and p.exists()]
    print("Loading bundles (read-only):")
    for bp in bundle_paths:
        print(" ", bp)

    env = UnityPy.load(*[str(p) for p in bundle_paths])

    # Build lookup of all Sprite objects by (assets_file.name, path_id) and path_id
    sprite_by_cab_pid = {}
    sprite_by_pathid = {}
    for obj in env.objects:
        if obj.type.name == "Sprite":
            cab = getattr(obj.assets_file, "name", "")
            sprite_by_cab_pid[(cab, obj.path_id)] = obj
            sprite_by_pathid[obj.path_id] = obj

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    SPRITE_DIR.mkdir(parents=True, exist_ok=True)

    sprites_meta: dict[str, dict] = {}
    exported_files = 0

    def resolve_pptr(owner_obj, pptr_dict):
        if not isinstance(pptr_dict, dict):
            return None
        pid = pptr_dict.get("m_PathID", 0)
        if not pid:
            return None
        fid = pptr_dict.get("m_FileID", 0)
        af = getattr(owner_obj, "assets_file", None)
        if af is not None:
            if fid == 0:
                hit = sprite_by_cab_pid.get((getattr(af, "name", ""), pid))
                if hit is not None:
                    return hit
            elif 0 < fid <= len(getattr(af, "externals", [])):
                ext_path = af.externals[fid - 1].path
                ext_cab = ext_path.rsplit("/", 1)[-1]
                hit = sprite_by_cab_pid.get((ext_cab, pid))
                if hit is not None:
                    return hit
        return sprite_by_pathid.get(pid)

    def ensure_sprite(sprite_obj) -> str | None:
        nonlocal exported_files
        if sprite_obj is None or sprite_obj.type.name != "Sprite":
            return None
        try:
            sp = sprite_obj.read()
        except Exception:
            return None
        sp_name = getattr(sp, "m_Name", "") or f"sprite_{sprite_obj.path_id}"
        key = f"{safe_filename(sp_name)}_{sprite_obj.path_id}"
        if key in sprites_meta:
            return key
        try:
            img = sp.image
        except Exception:
            return None
        if img is None:
            return None
        out_name = f"{key}.webp"
        out_path = SPRITE_DIR / out_name
        img.save(out_path, format="WEBP", lossless=True, method=4)
        exported_files += 1
        raw_bytes = out_path.read_bytes()
        sha = hashlib.sha256(raw_bytes).hexdigest()

        border = [0, 0, 0, 0]
        try:
            b = sp.m_Border
            border = [r4(b.x), r4(b.y), r4(b.z), r4(b.w)]
        except Exception:
            pass

        sprites_meta[key] = {
            "url": f"/assets/ui/prepare-native/sprites/{out_name}",
            "name": sp_name,
            "size": [img.width, img.height],
            "border": border,
            "sha256": sha,
        }
        return key

    def parse_rect(rt_obj) -> dict:
        rt = rt_obj.read()
        return {
            "m_AnchoredPosition": vec2(rt.m_AnchoredPosition),
            "m_SizeDelta": vec2(rt.m_SizeDelta),
            "m_AnchorMin": vec2(rt.m_AnchorMin),
            "m_AnchorMax": vec2(rt.m_AnchorMax),
            "m_Pivot": vec2(rt.m_Pivot),
            "m_LocalScale": vec3(rt.m_LocalScale),
            "m_LocalRotation": quat(rt.m_LocalRotation),
        }

    def parse_go(go_obj, parent_path: str) -> dict | None:
        try:
            go = go_obj.read()
        except Exception:
            return None
        name = getattr(go, "m_Name", "node")
        node_path = f"{parent_path}/{name}"
        node = {
            "name": name,
            "path": node_path,
            "active": bool(getattr(go, "m_IsActive", True)),
            "children": [],
        }

        rt_comp = None
        for comp_ref in getattr(go, "m_Components", []):
            comp_type = comp_ref.type.name
            if comp_type == "RectTransform":
                rt_comp = comp_ref
                node["rect"] = parse_rect(comp_ref)
            elif comp_type == "CanvasGroup":
                try:
                    cg = comp_ref.read_typetree()
                    node["alpha"] = r4(cg.get("m_Alpha", 1))
                except Exception:
                    pass
            elif comp_type == "MonoBehaviour":
                try:
                    tt = comp_ref.read_typetree()
                except Exception:
                    continue
                if not isinstance(tt, dict):
                    continue
                # UGUI Image / RawImage
                if "m_Sprite" in tt and "m_Color" in tt:
                    sp_obj = resolve_pptr(comp_ref, tt.get("m_Sprite"))
                    sp_key = ensure_sprite(sp_obj) if sp_obj else None
                    img_info = {
                        "color": color_dict(tt.get("m_Color")),
                        "type": int(tt.get("m_Type", 0)),
                        "fill": r4(tt.get("m_FillAmount", 1)),
                        "preserve": int(tt.get("m_PreserveAspect", 0)),
                        "fillMethod": int(tt.get("m_FillMethod", 4)),
                        "fillOrigin": int(tt.get("m_FillOrigin", 0)),
                        "fillClockwise": int(tt.get("m_FillClockwise", 1)),
                    }
                    if sp_key:
                        img_info["key"] = sp_key
                    node["image"] = img_info
                # UGUI Text or TMP Text
                elif "m_Text" in tt or "m_text" in tt:
                    txt = tt.get("m_Text") if "m_Text" in tt else tt.get("m_text", "")
                    font_size = tt.get("m_fontSize")
                    if font_size is None and isinstance(tt.get("m_FontData"), dict):
                        font_size = tt["m_FontData"].get("m_FontSize")
                    color = tt.get("m_fontColor") or tt.get("m_Color")
                    node["text"] = {
                        "value": str(txt or ""),
                        "fontSize": r4(font_size) if font_size is not None else None,
                        "color": color_dict(color) if color else None,
                    }
                # LayoutGroup (Horizontal / Vertical / Grid)
                elif "m_Padding" in tt and ("m_Spacing" in tt or "m_CellSize" in tt):
                    lay = {
                        "padding": tt.get("m_Padding"),
                        "childAlignment": tt.get("m_ChildAlignment"),
                    }
                    if "m_CellSize" in tt:
                        lay["kind"] = "grid"
                        lay["cellSize"] = vec2(tt.get("m_CellSize"))
                        lay["spacing"] = vec2(tt.get("m_Spacing"))
                    else:
                        lay["kind"] = "box"
                        lay["spacing"] = r4(tt.get("m_Spacing", 0))
                    node["layout"] = lay

        if rt_comp is not None:
            rt = rt_comp.read()
            for ch_ref in getattr(rt, "m_Children", []):
                try:
                    ch_rt = ch_ref.read()
                    ch_go_ref = ch_rt.m_GameObject
                    child_node = parse_go(ch_go_ref, node_path)
                    if child_node:
                        node["children"].append(child_node)
                except Exception:
                    continue

        return node

    layouts = {}
    matched_prefabs = []
    for cpath, obj in sorted(env.container.items(), key=lambda kv: kv[0]):
        if not cpath.endswith(".prefab"):
            continue
        if any(cpath.startswith(pref) or cpath == pref for pref in TARGET_PREFAB_PREFIXES):
            matched_prefabs.append((cpath, obj))

    print(f"Matched {len(matched_prefabs)} target prefabs:")
    for cpath, obj in matched_prefabs:
        stem = Path(cpath).stem
        parsed = parse_go(obj, "")
        if parsed:
            layouts[stem] = parsed
            print(f"  + {stem} ({cpath})")

    # Export runtime-loaded hub sprites (enemy type icons, DIY tier Roman numerals, card badges, etc.)
    extra_count = 0
    for obj in env.objects:
        if obj.type.name != "Sprite":
            continue
        try:
            sp_name = getattr(obj.read(), "m_Name", "")
        except Exception:
            continue
        if sp_name in EXTRA_SPRITE_EXACT:
            if ensure_sprite(obj):
                extra_count += 1
    print(f"Exported/ensured {extra_count} runtime hub sprites.")

    manifest = {
        "schema": "prepare-native-v1",
        "sources": [bp.name for bp in bundle_paths],
        "sprites": sprites_meta,
        "layouts": layouts,
    }

    out_json = OUT_DIR / "prepare-layouts.json"
    out_json.write_text(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"\nDone! Layouts: {len(layouts)}, Sprites: {len(sprites_meta)} (new/written: {exported_files})")
    print(f"Wrote: {out_json} ({out_json.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
