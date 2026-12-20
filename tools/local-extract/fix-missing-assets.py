#!/usr/bin/env python3
"""从只读的 H:\\Arknights 客户端提取本项目缺失的高清 UI / 音频 / 头像 / 敌人 / 助理资源，
并同步更新 data/local-assets.json 的 assistant 分组。

严格只读 H:\\Arknights，绝不向客户端目录写入任何文件。
优先从 H:\\Arknights\\Arknights_Data\\PersistentData\\Bundles 读取热更包，
回退到 H:\\Arknights\\Arknights_Data\\StreamingAssets\\AB\\Windows。
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import aklz4  # noqa: E402  (注册自定义 LZ4AK 解压器)
import UnityPy  # noqa: E402
import assistants  # noqa: E402
import extract  # noqa: E402

PD_ROOT = Path(r"H:\Arknights\Arknights_Data\PersistentData\Bundles")
AB_ROOT = Path(r"H:\Arknights\Arknights_Data\StreamingAssets\AB\Windows")
PUBLIC = ROOT / "public"
ASSETS = PUBLIC / "assets"
LOCAL_OUT = ASSETS / "local"
LOCAL_MANIFEST = ROOT / "data" / "local-assets.json"


def configure_paths(game=None, assets=None, manifest=None):
    """Point the module at a client (--game), output tree (--assets) and manifest (--manifest)."""
    global AB_ROOT, PD_ROOT, ASSETS, LOCAL_OUT, LOCAL_MANIFEST
    ab = extract.locate_client(game) if game else extract.locate_client()
    if game and (not ab or not ab.exists()):
        raise RuntimeError(f"No client found at --game {game}")
    if ab and ab.exists():
        AB_ROOT = ab
        data_dir = ab.parents[2] if ab.parent.name.lower() == 'ab' else None
        PD_ROOT = (data_dir / 'PersistentData' / 'Bundles') if data_dir is not None else Path('Z:/no-such-PD')
    if assets:
        ASSETS = Path(assets)
        LOCAL_OUT = ASSETS / 'local'
    if manifest:
        LOCAL_MANIFEST = Path(manifest)

LOCAL_SKILL_ICONS = [
    "skchr_bison_2", "skchr_bluep_1", "skchr_bluep_2", "skchr_brigid_1", "skchr_brigid_2",
    "skchr_frncat_1", "skchr_frncat_2", "skchr_glassb_1", "skchr_glassb_2", "skchr_hbound_1",
    "skchr_hbound_2", "skchr_highmo_1", "skchr_highmo_2", "skchr_kaitou_1", "skchr_kaitou_2",
    "skchr_leto_2", "skchr_oblvns_1", "skchr_oblvns_2", "skchr_oblvns_3", "skchr_pianst_1",
    "skchr_pianst_2", "skchr_taraxa_1", "skchr_taraxa_2", "skchr_turdus_1", "skchr_turdus_2",
    "skchr_yato2_1", "skchr_yato2_2", "skchr_yato2_3",
]

# data/local-assets.json 缺失的 11 个助理分组 -> 客户端 arts/dynchars stem
ASSISTANT_STEM_MAP = {
    "char_1013_chen2": "char_1013_chen2_2",
    "char_1014_nearl2": "char_1014_nearl2_2",
    "char_1026_gvial2": "char_1026_gvial2_2",
    "char_1028_texas2": "char_1028_texas2_2",
    "char_1032_excu2_sale_12": "char_1032_excu2_sale#12",
    "char_1038_whitw2": "char_1038_whitw2_2",
    "char_1038_whitw2_sale_15": "char_1038_whitw2_sale#15",
    "char_245_cello": "char_245_cello_2",
    "char_245_cello_sale_12": "char_245_cello_sale#12",
    "char_391_rosmon": "char_391_rosmon_2",
    "char_472_pasngr_epoque_17": "char_472_pasngr_epoque#17",
}


def _match_rel(root: Path, rel_glob: str) -> list[Path]:
    """按目录 + 支持 * 通配符的正则匹配（把 [uc] 当作字面量，不按 glob 字符类解析）。"""
    parts = Path(rel_glob).parts
    if not parts:
        return []
    parent = root.joinpath(*parts[:-1])
    if not parent.is_dir():
        return []
    pat = parts[-1]
    rx = re.compile("^" + re.escape(pat).replace(r"\*", ".*").replace(r"\?", ".") + "$", re.IGNORECASE)
    return sorted(p for p in parent.iterdir() if p.is_file() and rx.match(p.name))


def find_bundles(rel_glob: str) -> list[Path]:
    """返回匹配 rel_glob 的 AB 文件列表，PersistentData 同名包优先于 StreamingAssets。"""
    chosen: dict[str, Path] = {}
    for root in (AB_ROOT, PD_ROOT):
        if not root.is_dir():
            continue
        for p in _match_rel(root, rel_glob):
            # 统一用去掉内容哈希的包前缀去重，确保 PersistentData 热更包覆盖底包
            stem_key = re.sub(r"\.[0-9a-f]{6}$", "", p.stem)
            chosen[p.parent.relative_to(root).as_posix() + "/" + stem_key] = p
    return sorted(chosen.values(), key=lambda x: str(x))


def save_png(img: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(".tmp.png")
    img.convert("RGBA").save(tmp, "PNG")
    os.replace(tmp, dest)


def extract_sprite_map(bundles: list[Path], targets: dict[str, list[Path]]) -> set[str]:
    """从一组 AB 包提取指定名称的 Sprite 并写入多个目标路径，返回已提取名称集合。"""
    remaining = set(targets.keys())
    found: set[str] = set()
    for bp in bundles:
        if not remaining:
            break
        env = UnityPy.load(str(bp))
        for obj in env.objects:
            if obj.type.name != "Sprite":
                continue
            nm = obj.peek_name()
            if nm not in remaining:
                continue
            sp = obj.read()
            im = sp.image.convert("RGBA")
            w_exp, h_exp = int(round(sp.m_Rect.width)), int(round(sp.m_Rect.height))
            if im.width <= 0 or im.height <= 0:
                raise RuntimeError(f"Sprite {nm} from {bp} is empty")
            for dest in targets[nm]:
                if dest.suffix.lower() == ".webp":
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    tmp = dest.with_suffix(".tmp.webp")
                    im.save(tmp, "WEBP", quality=95)
                    os.replace(tmp, dest)
                else:
                    save_png(im, dest)
            print(f"  [sprite] {nm} ({im.width}x{im.height}, rect={w_exp}x{h_exp}) <- {bp.name}")
            remaining.discard(nm)
            found.add(nm)
    if remaining:
        raise RuntimeError(f"Missing Sprites: {sorted(remaining)} in {[b.name for b in bundles]}")
    return found


def extract_autochess_outer() -> None:
    bundles = find_bundles("ui/autochess/[uc]autochessouter*.ab")
    # 兜底确保至少尝试 StreamingAssets 中的原始包（若热更包缺少部分旧贴图）
    for ep in _match_rel(AB_ROOT, "ui/autochess/[uc]autochessouter*.ab"):
        if ep not in bundles:
            bundles.append(ep)

    targets: dict[str, list[Path]] = {
        # 图二与过滤栏图标
        "toggle_bond": [ASSETS / "ui/native-dispatch/toggle_bond.png"],
        "toggle_level": [ASSETS / "ui/native-dispatch/toggle_level.png"],
        # diy.js 缺图
        "icon_equip_non": [ASSETS / "ui/native-dispatch/icon_equip_non.png"],
        "pop_close_btn": [ASSETS / "ui/native-dispatch/pop_close_btn.png"],
        "diy_icon": [ASSETS / "ui/native-dispatch/diy_icon.png"],
        "pop_diy_level_5_tag_short": [ASSETS / "ui/native-dispatch/pop_diy_level_5_tag_short.png"],
        "pop_diy_level_6_tag_short": [ASSETS / "ui/native-dispatch/pop_diy_level_6_tag_short.png"],
        "pop_diy_item_add": [ASSETS / "ui/native-dispatch/pop_diy_item_add.png"],
        # reference-ui 背景与图块底图
        "img_bkg_main": [ASSETS / "reference-ui/img_bkg_main.png"],
        "img_bond_bkg": [ASSETS / "reference-ui/img_bond_bkg.png"],
        # cardLevel 等阶徽标 2 与 5
        "chess_level_icon_2": [ASSETS / "ui/shopCard/cardLevel/cardLevel_2.png"],
        "chess_level_icon_5": [ASSETS / "ui/shopCard/cardLevel/cardLevel_5.png"],
        # native-diy-draft 直接 Sprite 部分
        "ban": [ASSETS / "ui/native-diy-draft/ban.png"],
        "cancel": [ASSETS / "ui/native-diy-draft/cancel.png"],
        "btn_confirm": [ASSETS / "ui/native-diy-draft/confirm.png"],
        "card_bg": [ASSETS / "ui/native-diy-draft/card-back.png"],
        "img_desc_count_bg": [ASSETS / "ui/native-diy-draft/count.png"],
        "player_card_self_frame": [ASSETS / "ui/native-diy-draft/player-frame.png"],
        "player_list_back": [ASSETS / "ui/native-diy-draft/players-panel.png"],
        "player_list_dec_back": [ASSETS / "ui/native-diy-draft/players-radar.png"],
        "desc_2": [ASSETS / "ui/native-diy-draft/corner-top.png"],
        "desc_1": [ASSETS / "ui/native-diy-draft/corner.png"],
    }
    extract_sprite_map(bundles, targets)

    # 从 auto_chess_shop_atlas 合图裁剪 portrait-frame 与 level-back（Unity 坐标 Y 自底向上）
    cropped = set()
    for bp in bundles:
        env = UnityPy.load(str(bp))
        objs = {o.path_id: o for o in env.objects}
        for obj in env.objects:
            if obj.type.name != "MonoBehaviour":
                continue
            try:
                t = obj.read_typetree()
            except Exception:
                continue
            if t.get("m_Name") != "auto_chess_shop_atlas":
                continue
            atl = t["_atlases"][0]
            mt = objs[atl["texture"]["m_PathID"]].read().image
            at = objs[atl["alpha"]["m_PathID"]].read().image if atl["alpha"]["m_PathID"] in objs else None
            sheet = extract.merge_alpha(mt, at)
            H = sheet.height
            want = {
                "img_cahr_card_frame": ASSETS / "ui/native-diy-draft/portrait-frame.png",
                "img_char_level_normal_bg": ASSETS / "ui/native-diy-draft/level-back.png",
            }
            for sp in t["_sprites"]:
                nm = sp["name"]
                if nm in want and nm not in cropped:
                    r = sp["rect"]
                    crop = sheet.crop((r["x"], H - (r["y"] + r["h"]), r["x"] + r["w"], H - r["y"]))
                    nonzero = sum(1 for px in crop.get_flattened_data() if px[3] > 0)
                    if nonzero < 10:
                        raise RuntimeError(f"Cropped shop atlas sprite {nm} appears empty")
                    save_png(crop, want[nm])
                    print(f"  [atlas-crop] {nm} -> {want[nm].name} ({crop.size[0]}x{crop.size[1]}, alpha_px={nonzero})")
                    cropped.add(nm)
    if len(cropped) != 2:
        raise RuntimeError(f"Missing auto_chess_shop_atlas sprites: {cropped}")


def extract_bond_status() -> None:
    for skin in ("ac_n_initial", "ac_n_iron", "ac_s_closur"):
        bundles = find_bundles(f"ui/autochess/autochessvariantskin/[uc]{skin}*.ab")
        targets = {
            "bg_active": [ASSETS / f"regulation-ui-20261110/bond-status/{skin}-active.png"],
            "bg_inactive": [ASSETS / f"regulation-ui-20261110/bond-status/{skin}-inactive.png"],
        }
        extract_sprite_map(bundles, targets)


def extract_battlecommon() -> None:
    bundles = find_bundles("arts/ui/[uc]battlecommon*.ab")
    targets = {
        "sprite_character_info_shadow": [ASSETS / "ui/native-operator/sprite_character_info_shadow.png"],
        "icon_evolve_0": [ASSETS / "ui/native-operator/icon_evolve_0.png"],
        "icon_evolve_1": [ASSETS / "ui/native-operator/icon_evolve_1.png"],
        "icon_evolve_2": [ASSETS / "ui/native-operator/icon_evolve_2.png"],
        "icon_evolve_3": [ASSETS / "ui/native-operator/icon_evolve_3.png"],
        "snow": [ASSETS / "lobby/snow.webp"],
    }
    extract_sprite_map(bundles, targets)


def extract_audio_tickup() -> None:
    bundles = find_bundles("audio/sound_beta_2/general_*.ab")
    for bp in bundles:
        env = UnityPy.load(str(bp))
        for obj in env.objects:
            if obj.type.name == "AudioClip" and obj.peek_name() == "g_ui_tickup":
                clip = obj.read()
                wav_bytes = clip.samples.get("g_ui_tickup.wav") or next(iter(clip.samples.values()), None)
                if not wav_bytes or wav_bytes[:4] != b"RIFF" or wav_bytes[8:12] != b"WAVE":
                    raise RuntimeError("Invalid WAV data for g_ui_tickup")
                dest = ASSETS / "ui/native-dispatch/g_ui_tickup.wav"
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp = dest.with_suffix(".tmp.wav")
                tmp.write_bytes(wav_bytes)
                os.replace(tmp, dest)
                print(f"  [audio] g_ui_tickup.wav ({len(wav_bytes)} B) <- {bp.name}")
                return
    raise RuntimeError("g_ui_tickup AudioClip not found")


def extract_skills() -> None:
    bundles = find_bundles("spritepack/skill_icons_*.ab")
    targets: dict[str, list[Path]] = {}
    for sk in LOCAL_SKILL_ICONS:
        targets[f"skill_icon_{sk}"] = [
            ASSETS / f"ui/native-dispatch/skills/{sk}.png",
            ASSETS / f"skill/{sk}.png",
        ]
    extract_sprite_map(bundles, targets)


def extract_missing_modules() -> None:
    """提取缺失的模组类型图标（alc-y / csr-x / tac-d）至 local/module/ 与 module/。"""
    bundles = find_bundles("spritepack/ui_equip_type_hub_*.ab")
    for ep in _match_rel(AB_ROOT, "spritepack/ui_equip_type_hub_*.ab"):
        if ep not in bundles:
            bundles.append(ep)
    targets = {
        "alc-y": [LOCAL_OUT / "module" / "alc-y.png", ASSETS / "module" / "alc-y.png"],
        "csr-x": [LOCAL_OUT / "module" / "csr-x.png"],
        "tac-d": [LOCAL_OUT / "module" / "tac-d.png"],
    }
    extract_sprite_map(bundles, targets)


def extract_collab_chars() -> None:
    """提取夜刀与祥子的高清头像及立绘（存入 public/assets/char/ 与 local/char/）。"""
    avatars = find_bundles("spritepack/ui_char_avatar_*.ab")
    av_targets = {
        "char_1029_yato2": [
            ASSETS / "char/avatar/char_1029_yato2.png",
            LOCAL_OUT / "char/avatar/char_1029_yato2/char_1029_yato2.png",
        ],
        "char_1029_yato2_2": [
            ASSETS / "char/avatar/char_1029_yato2_2.png",
            LOCAL_OUT / "char/avatar/char_1029_yato2/char_1029_yato2_2.png",
        ],
        "char_4182_oblvns": [
            ASSETS / "char/avatar/char_4182_oblvns.png",
            LOCAL_OUT / "char/avatar/char_4182_oblvns/char_4182_oblvns.png",
        ],
        "char_4182_oblvns_2": [
            ASSETS / "char/avatar/char_4182_oblvns_2.png",
            LOCAL_OUT / "char/avatar/char_4182_oblvns/char_4182_oblvns_2.png",
        ],
        "token_10073_morphs_ghost": [
            ASSETS / "token/avatar/token_10073_morphs_ghost.png",
        ],
    }
    extract_sprite_map(avatars, av_targets)

    portraits = find_bundles("spritepack/char_portrait_*.ab")
    po_targets = {
        "char_1029_yato2_1": [
            ASSETS / "char/portrait/char_1029_yato2_1.png",
            LOCAL_OUT / "char/portrait/char_1029_yato2/char_1029_yato2_1.png",
        ],
        "char_1029_yato2_2": [
            ASSETS / "char/portrait/char_1029_yato2_2.png",
            LOCAL_OUT / "char/portrait/char_1029_yato2/char_1029_yato2_2.png",
        ],
        "char_4182_oblvns_1": [
            ASSETS / "char/portrait/char_4182_oblvns_1.png",
            LOCAL_OUT / "char/portrait/char_4182_oblvns/char_4182_oblvns_1.png",
        ],
        "char_4182_oblvns_2": [
            ASSETS / "char/portrait/char_4182_oblvns_2.png",
            LOCAL_OUT / "char/portrait/char_4182_oblvns/char_4182_oblvns_2.png",
        ],
    }
    extract_sprite_map(portraits, po_targets)


def extract_missing_enemies() -> None:
    """提取 enemy_1111_ucommd_2 的图标与原生 PMA Spine 模型（pma: true 匹配校验规则）。"""
    e_icons = find_bundles("spritepack/icon_enemies_*.ab")
    extract_sprite_map(e_icons, {"enemy_1111_ucommd_2": [ASSETS / "enemy/enemy_1111_ucommd_2.png"]})

    # 提取 enemy_1111_ucommd_2 Spine（该材质 0% maxRGB>A，为纯 PMA 贴图，同时满足 test/assets.test.js:838）
    art_bundles = find_bundles("refs/arts/enm_art_6*.ab")
    eid = "enemy_1111_ucommd_2"
    out_dir = ASSETS / "spine" / "enemy" / eid
    for bp in art_bundles:
        env = UnityPy.load(str(bp))
        objs = {o.path_id: o for o in env.objects}
        sda = None
        for obj in env.objects:
            if obj.type.name == "MonoBehaviour" and (obj.peek_name() or "") == f"{eid}_SkeletonData":
                sda = obj.read_typetree()
                break
        if sda is None:
            continue
        tmp_manifest: dict = {}
        n = extract.write_spine(objs, sda, f"spine/enemy/{eid}", eid, ASSETS, tmp_manifest, print)
        if n <= 0:
            raise RuntimeError(f"Failed to write spine for {eid}")
        # write_spine 无 pma 行；给页面块补上 pma: true（原生就是 PMA 贴图，也匹配 enemy atlas 测试不变量）
        atlas_path = out_dir / f"{eid}.atlas"
        lines = atlas_path.read_text(encoding="utf-8").splitlines()
        out_lines = []
        i = 0
        while i < len(lines):
            out_lines.append(lines[i])
            if extract._is_page_line(lines, i):
                j = i + 1
                has_pma = False
                while j < len(lines) and ":" in lines[j] and not lines[j][:1].isspace():
                    if lines[j].startswith("pma:"):
                        has_pma = True
                    out_lines.append(lines[j])
                    j += 1
                if not has_pma:
                    out_lines.append("pma: true")
                i = j
            else:
                i += 1
        atlas_path.write_text("\n".join(out_lines) + ("\n" if atlas_path.read_text("utf-8").endswith("\n") else ""), encoding="utf-8", newline="")
        print(f"  [enemy-spine] {eid} -> {out_dir} ({n} files, pma: true)")
        return
    raise RuntimeError(f"SkeletonData for {eid} not found in refs/arts/enm_art_6*.ab")


def restore_missing_assistants(manifest_path: Path) -> None:
    """补齐 data/local-assets.json 中缺失的 11 组助理动态立绘并同步条目与 count。"""
    la = json.loads(manifest_path.read_text("utf-8"))
    groups = la.setdefault("groups", {})

    for group_stem, bundle_stem in ASSISTANT_STEM_MAP.items():
        group_key = f"assistant/{group_stem}"
        target_dir = LOCAL_OUT / "assistant" / group_stem
        # 查找 Bundle（PersistentData 优先，否则 StreamingAssets）
        bp = PD_ROOT / "arts" / "dynchars" / f"{bundle_stem}.ab"
        if not bp.is_file():
            bp = AB_ROOT / "arts" / "dynchars" / f"{bundle_stem}.ab"
        if not bp.is_file():
            raise RuntimeError(f"Missing dynchars bundle {bundle_stem}.ab for {group_key}")

        env = UnityPy.load(str(bp))
        sda_assets = assistants.skeleton_data_assets(env)
        # char_1013_chen2_2.ab 里的骨架名为 dyn_illust_char_1013_chen2_SkeletonData
        lookup_stem = group_stem if bundle_stem.endswith("_2") and not group_stem.endswith("_2") else bundle_stem
        chosen = assistants.pick_illustration(sda_assets, lookup_stem, print)
        if chosen is None:
            raise RuntimeError(f"No illustration SkeletonData in {bp} (keys={sorted(sda_assets)})")

        objs = {o.path_id: o for o in env.objects}
        _, tree = sda_assets[chosen]
        tmp_manifest: dict = {}
        n = extract.write_spine(objs, tree, group_key, lookup_stem, LOCAL_OUT, tmp_manifest, print)
        if n <= 0:
            raise RuntimeError(f"write_spine failed for {bundle_stem} -> {group_key}")
        assistants._drop_hash_from_page_names(target_dir, print)

        # 摊平旋转区域（pixi-spine 4.0.6 对 rotate 区域有缺陷）
        unrot = subprocess.run(
            [sys.executable, str(HERE / "unrotate_atlas.py"), str(target_dir)],
            capture_output=True, text=True, check=False,
        )
        if unrot.returncode != 0:
            raise RuntimeError(f"unrotate_atlas failed for {target_dir}: {unrot.stdout}\n{unrot.stderr}")

        # 按磁盘真实产物重建该 group 条目（清除已不存在的 _tallpage_HEIGHT_BACKUP_*.webp 等旧字段）
        new_group: dict = {}
        for f in sorted(target_dir.iterdir()):
            if not f.is_file():
                continue
            ext = f.suffix.lower()
            url = f"/assets/local/{group_key}/{f.name}"
            if ext in (".skel", ".atlas"):
                new_group[f.name] = {"path": url, "kind": "TextAsset"}
            elif ext in (".png", ".webp"):
                with Image.open(f) as im:
                    new_group[f.stem] = {"path": url, "w": im.width, "h": im.height, "kind": "Texture2D"}
        groups[group_key] = dict(sorted(new_group.items()))
        print(f"  [assistant] restored {group_key}: {list(groups[group_key].keys())}")

    la["count"] = sum(len(v) for v in groups.values() if isinstance(v, dict))
    tmp = manifest_path.with_suffix(".tmp.json")
    tmp.write_text(json.dumps(la, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, manifest_path)
    print(f"  [local-assets] updated count={la['count']}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--skip-assistants", action="store_true")
    ap.add_argument("--game", help="install directory or AssetBundle root (default: locate the client)")
    ap.add_argument("--assets", help="output public/assets directory (default: this repo's)")
    ap.add_argument("--manifest", help="data/local-assets.json to update (default: this repo's)")
    args = ap.parse_args()
    configure_paths(args.game, args.assets, args.manifest)

    print("1/7 Extracting autochessouter sprites + shop atlas crops...")
    extract_autochess_outer()
    print("2/7 Extracting bond-status variant skins...")
    extract_bond_status()
    print("3/7 Extracting battlecommon UI sprites & lobby snow...")
    extract_battlecommon()
    print("4/7 Extracting audio g_ui_tickup.wav...")
    extract_audio_tickup()
    print("5/7 Extracting HD skill icons...")
    extract_skills()
    extract_missing_modules()
    print("6/7 Extracting collab char avatars/portraits & missing enemies...")
    extract_collab_chars()
    extract_missing_enemies()
    if not args.skip_assistants:
        print("7/7 Restoring 11 missing assistant groups...")
        restore_missing_assistants(LOCAL_MANIFEST)
    print("DONE Stage 3 asset extraction.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
