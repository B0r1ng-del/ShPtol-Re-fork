"""Extract Arknights battle HUD sprites (health/SP bars, boss icon, EP rings) to public/assets/ui/battleHud/.

Reads H:/Arknights read-only (PersistentData/Bundles first, fallback StreamingAssets/AB/Windows).
Handles tight-cropped sprites (such as slider_ep_color_enemy: 27x27 content inside 51x51 rect)
by placing d.image onto an RGBA canvas of (round(m_Rect.width), round(m_Rect.height)).
"""

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

# Must be imported before UnityPy so AkLZ4 bundle decompression registers automatically.
import aklz4  # noqa: F401,E402
import UnityPy  # noqa: E402
import extract  # noqa: E402

OUT_DIR = HERE.parent.parent / "public" / "assets" / "ui" / "battleHud"

TARGET_SPRITES = (
    "sprite_bg",
    "sprite_white_slider_fill",
    "sprite_enemy_boss_hud_small",
    "sprite_enemy_boss_hp_bg",
    "slider_ep_back",
    "slider_ep_fill",
    "sprite_ep_color",
    "sprite_ep_icon",
    "sprite_ep_water_icon",
    "sprite_ep_fire_icon",
    "sprite_ep_dark_icon",
    "sprite_ep_anger_icon",
    "sprite_ep_hit_spread",
    "sprite_ep_break_spread",
    "sprite_ep_break_hint",
    "slider_ep_back_enemy",
    "slider_ep_color_enemy",
    "slider_ep_fill_back_enemy",
    "slider_ep_fill_enemy",
)


def find_battlecommon_bundles(ab_root):
    roots = []
    # Arknights_Data/StreamingAssets/AB/Windows -> Arknights_Data/PersistentData/Bundles
    if ab_root.name.lower() in ("windows", "android", "ios") and ab_root.parent.name.lower() == "ab":
        pd_root = ab_root.parents[2] / "PersistentData" / "Bundles"
        if pd_root.is_dir():
            roots.append(pd_root)
    roots.append(ab_root)
    found = []
    for root in roots:
        ui_dir = root / "arts" / "ui"
        if ui_dir.is_dir():
            found.extend(
                sorted(p for p in ui_dir.iterdir() if p.is_file() and "battlecommon" in p.name and p.suffix == ".ab")
            )
    return found


def export_sprite_image(obj, data):
    img = data.image.convert("RGBA")
    r = data.m_Rect
    target_w = max(1, int(round(r.width)))
    target_h = max(1, int(round(r.height)))
    off_x = 0.0
    off_y = 0.0
    try:
        tt = obj.read_typetree()
        rd_off = tt.get("m_RD", {}).get("textureRectOffset", {})
        off_x = float(rd_off.get("x", 0.0))
        off_y = float(rd_off.get("y", 0.0))
        border_tt = tt.get("m_Border", {})
        border = {
            "left": int(round(float(border_tt.get("x", 0.0)))),
            "bottom": int(round(float(border_tt.get("y", 0.0)))),
            "right": int(round(float(border_tt.get("z", 0.0)))),
            "top": int(round(float(border_tt.get("w", 0.0)))),
        }
    except Exception:
        b = getattr(data, "m_Border", None)
        border = {
            "left": int(round(float(getattr(b, "x", 0.0)))) if b else 0,
            "bottom": int(round(float(getattr(b, "y", 0.0)))) if b else 0,
            "right": int(round(float(getattr(b, "z", 0.0)))) if b else 0,
            "top": int(round(float(getattr(b, "w", 0.0)))) if b else 0,
        }

    if img.size != (target_w, target_h):
        canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        px = int(round(off_x))
        # Unity textureRectOffset.y measures from bottom up; PIL pastes from top down.
        py = int(round(target_h - off_y - img.height))
        canvas.paste(img, (px, py))
        img = canvas

    meta = {
        "width": target_w,
        "height": target_h,
        "rawSize": [data.image.width, data.image.height],
        "offset": [round(off_x, 3), round(off_y, 3)],
        "border": border,
    }
    return img, meta


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--game", help="install directory or AssetBundle root (…/AB/Windows)")
    ap.add_argument("--out", help="output directory (default: public/assets/ui/battleHud)")
    args = ap.parse_args()
    out_dir = Path(args.out).resolve() if args.out else OUT_DIR
    ab_root = extract.locate_client(args.game)
    if not ab_root or not ab_root.exists():
        raise RuntimeError("No Arknights install found. Pass --game <install directory or AssetBundle root>.")
    bundles = find_battlecommon_bundles(ab_root)
    if not bundles:
        raise RuntimeError(f"No [uc]battlecommon*.ab bundle found under {ab_root}")

    wanted = set(TARGET_SPRITES)
    extracted = {}
    out_dir.mkdir(parents=True, exist_ok=True)

    for bundle_path in bundles:
        if len(extracted) == len(wanted):
            break
        env = UnityPy.load(str(bundle_path))
        for obj in env.objects:
            if obj.type.name != "Sprite":
                continue
            data = obj.read()
            name = data.m_Name
            if name not in wanted or name in extracted:
                continue
            img, meta = export_sprite_image(obj, data)
            out_png = out_dir / f"{name}.png"
            img.save(out_png)
            meta["sourceBundle"] = bundle_path.name
            extracted[name] = meta

    missing = [name for name in TARGET_SPRITES if name not in extracted]
    if missing:
        raise RuntimeError(f"Missing target sprites: {missing}")

    manifest = {
        "version": 1,
        "count": len(TARGET_SPRITES),
        "sprites": {name: extracted[name] for name in TARGET_SPRITES},
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Extracted {len(TARGET_SPRITES)} sprites to {out_dir}")


if __name__ == "__main__":
    main()
