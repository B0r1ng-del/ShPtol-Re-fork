#!/usr/bin/env python3
r"""
Read-only incremental UnityPy extractor for Arknights Stronghold Protocol (卫戍协议)
dynamic UI prefabs, sprites, and AnimationClips.

Merges missing layouts, sprites, and clips into:
  - game/public/assets/ui/native-autochess/layouts.json
  - game/public/assets/ui/native-autochess/animations.json
  - game/public/assets/ui/native-autochess/*.png

NEVER modifies H:\Arknights and NEVER deletes existing keys in layouts.json / animations.json.
"""

import hashlib
import json
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import aklz4  # noqa: E402,F401 - registers LZHAM -> decompress_lz4ak
import UnityPy  # noqa: E402
from extract import build_candidates, resolve_game_dir  # noqa: E402 - the repo's one client locator

REPO_GAME = Path(__file__).resolve().parent.parent.parent


def _client_roots() -> list[Path]:
    """The bundle roots of the local official client, in search order.

    Resolved the same way tools/local-extract/extract.py does it: ``--game`` first, then the install
    candidates the repo already knows about, then .cache/setup-state.json (what tools/setup.mjs
    remembered). Nothing here is pinned to one machine — the client is strictly read-only.
    """
    roots: list[Path] = []
    raw = None
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--game" and i + 1 < len(argv):
            raw = argv[i + 1]
        elif a.startswith("--game="):
            raw = a.split("=", 1)[1]
    if raw:
        ab = resolve_game_dir(raw)
        if ab is None:
            raise SystemExit(f"--game {raw}: not an Arknights install directory, AB root or PlayCover container")
        roots.append(ab)
    state = REPO_GAME / ".cache" / "setup-state.json"
    remembered = None
    if state.exists():
        try:
            remembered = json.loads(state.read_text(encoding="utf-8")).get("game")
        except (OSError, ValueError):
            remembered = None
    cache = REPO_GAME / ".cache"
    for cand in ([Path(remembered)] if remembered else []) + build_candidates(cache):
        ab = Path(cand)
        if ab not in roots and (ab / "ui" / "autochess").exists():
            roots.append(ab)
    # A bundle lives either beside the AB root (StreamingAssets/AB/Windows/...) or in the
    # PersistentData download cache; walk up from each AB root to cover both.
    out: list[Path] = []
    for ab in roots:
        for up in (ab, ab.parent.parent.parent / "PersistentData" / "Bundles"):
            if up not in out:
                out.append(up)
    return out
OUT_DIR = REPO_GAME / "public" / "assets" / "ui" / "native-autochess"
SELECTION_DIR = REPO_GAME / "public" / "assets" / "ui" / "native-selection"

TARGET_BUNDLES = [
    ("ui/autochess", "[uc]autochessbattle"),
    ("ui/autochess/autochessvariantskin", "[uc]ac_n_initial"),
    ("ui/autochess", "[uc]autochesscommon"),
    ("battle", "[pack]common"),
    ("arts/ui", "[uc]battlecommon"),
    ("arts/ui", "[uc]fxcommon"),
]

# Runtime-loaded sprites (not always statically attached to Image components in prefabs)
EXTRA_SPRITE_EXACT = {
    "img_sell_chess_normal",
    "img_sell_chess_hover",
    "img_sell_equip_normal",
    "img_sell_equip_hover",
    "img_sell_shadow",
    "win_streak_1_base",
    "win_streak_2_base",
    "broadcast_bkg",
    "broadcast_icon",
    "sprite_cost",
    "sprite_cost_slider_back",
    "sprite_cost_slider_fill",
    "sprite_cost_max_icon",
    "sprite_lost_shield",
    "sprite_lost_person",
    "sprite_white",
    "sprite_character_menu_frame",
    "btn_escape",
    "sprite_skill_notready",
    "sprite_skill_ready",
    "sprite_skill_ready_not_full",
    "sprite_skill_stop",
    "sprite_skill_bullet",
    "sprite_skill_amount",
    "sprite_auto",
    "img_uifx_basicmask_05",
    "img_uifx_circle",
    "player_list_shadow",
    "player_clum_back",
    "name_card_cover",
    "card_note",
    "combo_win_back",
    "detail_list_back",
    "icon_noinfo",
    "team_check_frame",
    "team_check_icon",
    "char_avatar_frame",
    "char_avatar_gold_gradient",
}


def find_bundle(subdir: str, prefix: str) -> Path | None:
    for root in _client_roots():
        d = root / subdir
        if not d.exists():
            continue
        matches = sorted(
            p for p in d.iterdir()
            if p.is_file() and p.name.startswith(prefix) and p.name.endswith(".ab")
        )
        if matches:
            return matches[-1]
    return None


def cab_of(obj) -> str:
    af = getattr(obj, "assets_file", None) or getattr(obj, "assetsfile", None)
    return getattr(af, "name", "")


def safe_filename(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_\- ]", "_", name).strip("_") or "sprite"


def r4(v) -> float:
    return round(float(v), 6)


def sanitize_json(val):
    if isinstance(val, float):
        if math.isnan(val):
            return 0.0
        if math.isinf(val):
            return "inf" if val > 0 else "-inf"
        return val
    if isinstance(val, dict):
        return {k: sanitize_json(v) for k, v in val.items()}
    if isinstance(val, list):
        return [sanitize_json(x) for x in val]
    if isinstance(val, tuple):
        return [sanitize_json(x) for x in val]
    return val


def vec2(v) -> dict:
    if isinstance(v, dict):
        return {"x": float(v.get("x", 0)), "y": float(v.get("y", 0))}
    return {"x": float(getattr(v, "x", 0)), "y": float(getattr(v, "y", 0))}


def vec3(v) -> dict:
    if isinstance(v, dict):
        return {"x": float(v.get("x", 1)), "y": float(v.get("y", 1)), "z": float(v.get("z", 1))}
    return {"x": float(getattr(v, "x", 1)), "y": float(getattr(v, "y", 1)), "z": float(getattr(v, "z", 1))}


def quat(v) -> dict:
    if isinstance(v, dict):
        return {
            "x": float(v.get("x", 0)),
            "y": float(v.get("y", 0)),
            "z": float(v.get("z", 0)),
            "w": float(v.get("w", 1)),
        }
    return {
        "x": float(getattr(v, "x", 0)),
        "y": float(getattr(v, "y", 0)),
        "z": float(getattr(v, "z", 0)),
        "w": float(getattr(v, "w", 1)),
    }


def color_dict(c) -> dict:
    if isinstance(c, dict):
        return {
            "r": float(c.get("r", 1)),
            "g": float(c.get("g", 1)),
            "b": float(c.get("b", 1)),
            "a": float(c.get("a", 1)),
        }
    return {"r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0}


def full_go_path(go_obj) -> str:
    parts = []
    cur = go_obj
    seen = set()
    while cur is not None:
        key = (cab_of(cur), cur.path_id)
        if key in seen:
            break
        seen.add(key)
        try:
            go = cur.read()
        except Exception:
            break
        parts.append(getattr(go, "m_Name", "?"))
        rt_ref = next((c for c in getattr(go, "m_Components", []) if c.type.name == "RectTransform"), None)
        if rt_ref is None:
            break
        try:
            rt = rt_ref.read()
            father = getattr(rt, "m_Father", None)
            if father is None or not getattr(father, "path_id", 0):
                break
            frt = father.read()
            cur = getattr(frt, "m_GameObject", None)
            if cur is None or not getattr(cur, "path_id", 0):
                break
        except Exception:
            break
    return "/".join(reversed(parts))


def main():
    bundle_paths = []
    for sub, pref in TARGET_BUNDLES:
        bp = find_bundle(sub, pref)
        if not bp:
            print(f"ERROR: missing bundle {sub}/{pref}*.ab under {_client_roots()}", file=sys.stderr)
            sys.exit(1)
        bundle_paths.append(bp)

    print("Loading bundles (read-only):")
    for bp in bundle_paths:
        print(" ", bp)

    env = UnityPy.load(*[str(p) for p in bundle_paths])

    by_cab_pid = {}
    by_type_pid = {}
    for obj in env.objects:
        tname = obj.type.name
        if tname in ("Sprite", "Material", "Font", "MonoBehaviour"):
            by_cab_pid[(cab_of(obj), obj.path_id)] = obj
            by_type_pid.setdefault((tname, obj.path_id), obj)

    layouts_path = OUT_DIR / "layouts.json"
    animations_path = OUT_DIR / "animations.json"
    layouts_doc = json.loads(layouts_path.read_text(encoding="utf-8"))
    animations_doc = json.loads(animations_path.read_text(encoding="utf-8"))

    sprites_meta = layouts_doc.setdefault("sprites", {})
    layouts_map = layouts_doc.setdefault("layouts", {})
    exported_files = 0
    unresolved_sprites = []

    def resolve_pptr(owner_obj, pptr_dict):
        if not isinstance(pptr_dict, dict):
            return None
        pid = pptr_dict.get("m_PathID", 0)
        if not pid:
            return None
        fid = pptr_dict.get("m_FileID", 0)
        af = getattr(owner_obj, "assets_file", None) or getattr(owner_obj, "assetsfile", None)
        if af is not None:
            if fid == 0:
                hit = by_cab_pid.get((getattr(af, "name", ""), pid))
                if hit is not None:
                    return hit
            elif 0 < fid <= len(getattr(af, "externals", [])):
                ext_path = af.externals[fid - 1].path
                ext_cab = ext_path.rsplit("/", 1)[-1]
                hit = by_cab_pid.get((ext_cab, pid))
                if hit is not None:
                    return hit
        return None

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
        existing = sprites_meta.get(key)
        if existing:
            rel_url = existing.get("url", "")
            disk_path = REPO_GAME / "public" / rel_url.lstrip("/") if rel_url.startswith("/") else None
            if disk_path and disk_path.exists() and disk_path.stat().st_size > 0:
                return key
        try:
            img = sp.image
        except Exception:
            return None
        if img is None:
            return None
        out_name = f"{key}.png"
        out_path = OUT_DIR / out_name
        img.save(out_path, format="PNG")
        exported_files += 1
        sha = hashlib.sha256(out_path.read_bytes()).hexdigest()

        border = [0, 0, 0, 0]
        try:
            b = sp.m_Border
            border = [float(b.x), float(b.y), float(b.z), float(b.w)]
        except Exception:
            pass

        sprites_meta[key] = {
            "url": f"/assets/ui/native-autochess/{out_name}",
            "size": [img.width, img.height],
            "border": border,
            "sha256": sha,
        }
        return key

    def parse_material(comp_ref, pptr_dict) -> dict | None:
        mat_obj = resolve_pptr(comp_ref, pptr_dict)
        if mat_obj is None or mat_obj.type.name != "Material":
            return None
        try:
            mat = mat_obj.read_typetree()
        except Exception:
            return None
        sp = mat.get("m_SavedProperties", {})
        floats = dict(sp.get("m_Floats", []))
        colors = dict(sp.get("m_Colors", []))
        dst_val = floats.get("_DstBlend", 0.0)
        if dst_val == 0.0 and floats.get("_Dst", 0.0) == 1.0:
            dst_val = 1.0
        elif "_DstBlend" not in floats and "_Dst" in floats:
            dst_val = floats.get("_Dst", 10.0)
        info = {
            "name": mat.get("m_Name", ""),
            "color": color_dict(colors.get("_Color", {"r": 1, "g": 1, "b": 1, "a": 1})),
            "imageControl": bool(floats.get("_ImageControl", 0.0) > 0.5),
            "intensity": float(floats.get("_ColIntensity", floats.get("_Intensity", 1.0))),
            "dst": float(dst_val),
            "revert2": bool(floats.get("_Revert2", 0.0) > 0.5),
            "dissolve2": bool("_Dissolve2Clip" in floats or floats.get("_Dissolve2_Threshold", 0.0) > 0),
        }
        return info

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

    def resolve_font_name(comp_ref, font_pptr) -> str | None:
        fobj = resolve_pptr(comp_ref, font_pptr)
        if fobj is None:
            return None
        try:
            f = fobj.read()
            return getattr(f, "m_Name", None)
        except Exception:
            return None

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
                    node["alpha"] = float(cg.get("m_Alpha", 1))
                except Exception:
                    pass
            elif comp_type == "MonoBehaviour":
                try:
                    tt = comp_ref.read_typetree()
                except Exception:
                    continue
                if not isinstance(tt, dict):
                    continue
                # UGUI Image
                if "m_Sprite" in tt and "m_Color" in tt:
                    pptr = tt.get("m_Sprite")
                    sp_obj = resolve_pptr(comp_ref, pptr)
                    sp_key = ensure_sprite(sp_obj) if sp_obj else None
                    img_info = {
                        "color": color_dict(tt.get("m_Color")),
                        "type": int(tt.get("m_Type", 0)),
                        "fill": float(tt.get("m_FillAmount", 1)),
                        "preserve": int(tt.get("m_PreserveAspect", 0)),
                        "fillMethod": int(tt.get("m_FillMethod", 4)),
                        "fillOrigin": int(tt.get("m_FillOrigin", 0)),
                        "fillClockwise": int(tt.get("m_FillClockwise", 1)),
                    }
                    mat_info = parse_material(comp_ref, tt.get("m_Material"))
                    if mat_info:
                        img_info["material"] = mat_info
                    if sp_key:
                        img_info["key"] = sp_key
                    elif isinstance(pptr, dict) and pptr.get("m_PathID", 0):
                        node["externalSprite"] = pptr
                        unresolved_sprites.append((node_path, pptr))
                    node["image"] = img_info
                # UGUI Text or TMP Text
                elif "m_Text" in tt or "m_text" in tt:
                    txt = tt.get("m_Text") if "m_Text" in tt else tt.get("m_text", "")
                    color = tt.get("m_fontColor") or tt.get("m_Color")
                    font_data = tt.get("m_FontData")
                    if isinstance(font_data, dict):
                        node["text"] = {
                            "font": font_data,
                            "color": color_dict(color),
                            "value": str(txt or ""),
                        }
                        fn = resolve_font_name(comp_ref, font_data.get("m_Font"))
                        if fn:
                            node["fontName"] = fn
                    else:
                        node["text"] = {
                            "font": {
                                "m_FontSize": float(tt.get("m_fontSize", 18)),
                                "m_MaxSize": float(tt.get("m_fontSizeMax", tt.get("m_fontSize", 18))),
                                "m_Alignment": int(tt.get("m_HorizontalAlignment", 4)),
                            },
                            "color": color_dict(color),
                            "value": str(txt or ""),
                        }
                        fn = resolve_font_name(comp_ref, tt.get("m_fontAsset"))
                        if fn:
                            node["fontName"] = fn
                # Mask / RectMask2D
                elif "m_ShowMaskGraphic" in tt:
                    node["mask"] = True
                    if not tt.get("m_ShowMaskGraphic", 1):
                        node["maskGraphic"] = False
                elif "m_Padding" in tt and "m_Softness" in tt:
                    node["mask"] = True
                # LayoutElement
                elif "m_IgnoreLayout" in tt:
                    node["ignoreLayout"] = bool(tt.get("m_IgnoreLayout", 0))
                # LayoutGroup
                elif "m_Padding" in tt and ("m_Spacing" in tt or "m_CellSize" in tt):
                    node["layout"] = {
                        k: v for k, v in tt.items()
                        if k in (
                            "m_Padding", "m_ChildAlignment", "m_Spacing",
                            "m_ChildForceExpandWidth", "m_ChildForceExpandHeight",
                            "m_ChildControlWidth", "m_ChildControlHeight",
                            "m_ChildScaleWidth", "m_ChildScaleHeight",
                            "m_ReverseArrangement", "m_CellSize", "m_StartCorner",
                            "m_StartAxis", "m_Constraint", "m_ConstraintCount",
                        )
                    }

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

    # Locate target roots cleanly by container or exact hierarchy path
    container_targets = {
        "dyn/ui/autochess/autochessvariantskin/[uc]ac_n_initial/prefabs/banner/game_start.prefab": "game_start",
        "dyn/ui/autochess/autochessvariantskin/[uc]ac_n_initial/prefabs/banner/effect_choose_self_select.prefab": "effect_choose_self_select",
        "dyn/ui/autochess/autochessvariantskin/[uc]ac_n_initial/prefabs/playeravatar/panel_win_streak.prefab": "panel_win_streak",
        "dyn/ui/autochess/[uc]autochessbattle/broadcast/broadcast_panel.prefab": "broadcast_panel",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/bubble/player_status_shop_level_bubble.prefab": "player_status_shop_level_bubble",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/bubble/player_status_golden_char_bubble.prefab": "player_status_golden_char_bubble",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/bubble/player_status_perfect_battle_bubble.prefab": "player_status_perfect_battle_bubble",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/bubble/player_status_dead_bubble.prefab": "player_status_dead_bubble",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/bubble/player_status_boss_hit_bubble.prefab": "player_status_boss_hit_bubble",
        "dyn/ui/autochess/[uc]autochessbattle/playeravatar/player_status_item.prefab": "player_status_item",
        "dyn/ui/autochess/[uc]autochessbattle/playerdetail/autochess_player_detail_dialog.prefab": "autochess_player_detail_dialog",
        "dyn/ui/autochess/[uc]autochessbattle/playerdetail/autochess_player_detail_row.prefab": "autochess_player_detail_row",
        "dyn/ui/autochess/[uc]autochessbattle/playerdetail/autochess_player_detail_bond_item.prefab": "autochess_player_detail_bond_item",
        "dyn/ui/autochess/[uc]autochessbattle/playerdetail/autochess_player_detail_chess_item.prefab": "autochess_player_detail_chess_item",
    }

    container_map = dict(env.container.items())
    extracted_layouts = 0
    for cpath, layout_key in container_targets.items():
        obj = container_map.get(cpath)
        if obj is None:
            print(f"WARN: missing container {cpath}", file=sys.stderr)
            continue
        parsed = parse_go(obj, "")
        if parsed:
            if layout_key not in layouts_map:
                layouts_map[layout_key] = parsed
                extracted_layouts += 1
                print(f"  + layout {layout_key}")
            else:
                print(f"  = layout {layout_key} already present")

    # Subtree targets (sell_char_view_root, sell_equip_view_root, panel_cost, life_lost_group)
    subtree_specs = {
        "sell_char_view_root": lambda p: p == "autochess_shop/sell_char_view_root",
        "sell_equip_view_root": lambda p: p == "autochess_shop/sell_equip_view_root",
        "panel_cost": lambda p: p == "UI/orthogonal_root/panel_root_scaler/group_static/panel_cost",
        "life_lost_group": lambda p: p == "UI/orthogonal_root/panel_root_scaler/group_static/panel_topbar/panel_status_3part/life_lost_group",
    }
    for obj in env.objects:
        if obj.type.name != "GameObject":
            continue
        try:
            nm = getattr(obj.read(), "m_Name", "")
        except Exception:
            continue
        if nm in subtree_specs and nm not in layouts_map:
            gp = full_go_path(obj)
            if subtree_specs[nm](gp):
                parsed = parse_go(obj, "")
                if parsed:
                    layouts_map[nm] = parsed
                    extracted_layouts += 1
                    print(f"  + subtree layout {nm} (from {gp})")

    # Extra runtime sprites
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
    print(f"Ensured {extra_count} extra runtime sprites.")

    # Verify native-selection PNGs exist on disk too
    if SELECTION_DIR.exists():
        sel_json = SELECTION_DIR / "layouts.json"
        if sel_json.exists():
            sel_doc = json.loads(sel_json.read_text(encoding="utf-8"))
            missing_sel = [
                k for k, v in sel_doc.get("sprites", {}).items()
                if not (REPO_GAME / "public" / v["url"].lstrip("/")).exists()
            ]
            if missing_sel:
                print("WARN: missing native-selection sprite files:", missing_sel, file=sys.stderr)
            else:
                print(f"Verified native-selection sprites on disk: {len(sel_doc.get('sprites', {}))} OK")

    # Merge missing AnimationClips
    added_clips = 0
    for obj in env.objects:
        if obj.type.name != "AnimationClip":
            continue
        try:
            tt = obj.read_typetree()
        except Exception:
            continue
        cname = tt.get("m_Name", "")
        if not cname or cname in animations_doc:
            continue
        animations_doc[cname] = sanitize_json(tt)
        added_clips += 1

    layouts_doc["sprites"] = sprites_meta
    layouts_doc["layouts"] = layouts_map

    layouts_path.write_text(json.dumps(sanitize_json(layouts_doc), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    animations_path.write_text(json.dumps(animations_doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(f"\nDone! Layouts total: {len(layouts_map)} (+{extracted_layouts}), Sprites total: {len(sprites_meta)} (newly written PNGs: {exported_files}), Clips total: {len(animations_doc)} (+{added_clips})")
    if unresolved_sprites:
        print(f"External unresolved placeholder sprites ({len(unresolved_sprites)}): {unresolved_sprites}")


if __name__ == "__main__":
    main()
