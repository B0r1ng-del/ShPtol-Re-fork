#!/usr/bin/env python3
"""从只读 H:\\Arknights 客户端（PersistentData 优先，回退 StreamingAssets）提取
全量高清战斗干员/皮肤小人 Spine 模型（Front & Back），替换公仓移动端压缩贴图。

用法：
  .venv-extract\\Scripts\\python.exe tools\\local-extract\\chibis.py --only char_003_kalts,char_1013_chen2 --pma-mode off --backup-dir .cache\\chibi-ab-backup
  .venv-extract\\Scripts\\python.exe tools\\local-extract\\chibis.py --all --pma-mode off

仅提取 battleSkin prefab（chararts/<cid>.ab 的 defaultskin.prefab 与 skinpack/<cid>.ab 的 <skin>.prefab），
严禁使用 build_char_* 基建/宿舍模型，并严格保持 data/assets.json 与本地磁盘已有目录结构及文件命名前缀。
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import aklz4  # noqa: E402  (注册自定义 LZ4AK 解压器)
import UnityPy  # noqa: E402
import extract  # noqa: E402

PD_ROOT = Path(r"H:\Arknights\Arknights_Data\PersistentData\Bundles")
AB_ROOT = Path(r"H:\Arknights\Arknights_Data\StreamingAssets\AB\Windows")
PUBLIC = ROOT / "public"
ASSETS = PUBLIC / "assets"
LOCAL_OUT = ASSETS / "local"
MANIFEST = ROOT / "data" / "assets.json"

COLLAB_EXTRA = {
    "char_1029_yato2": {
        "default": {
            "front": ("spine/op/char_1029_yato2/front", "char_1029_yato2"),
            "back": ("spine/op/char_1029_yato2/back", "char_1029_yato2"),
        },
        "skins": {},
    },
    "char_4182_oblvns": {
        "default": {
            "front": ("spine/op/char_4182_oblvns/front", "char_4182_oblvns"),
            "back": ("spine/op/char_4182_oblvns/back", "char_4182_oblvns"),
        },
        "skins": {
            "char_4182_oblvns@avemujica#1": {
                "front": ("spine/op/char_4182_oblvns_avemujica_1/front", "char_4182_oblvns_avemujica_1"),
                "back": ("spine/op/char_4182_oblvns_avemujica_1/back", "char_4182_oblvns_avemujica_1"),
            },
        },
    },
}


def resolve_ab(rel: str) -> Path | None:
    for root in (PD_ROOT, AB_ROOT):
        p = root / rel
        if p.is_file():
            return p
    return None


def configure_paths(game=None, assets=None, manifest=None):
    """Point the module at a client (--game) and output tree (--assets). Default keeps the old local paths."""
    global PD_ROOT, AB_ROOT, ASSETS, LOCAL_OUT, MANIFEST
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
        MANIFEST = Path(manifest)


def normalize_chibi_atlas(text: str, page_rename: dict[str, str], sizes: dict[str, tuple[int, int]], use_pma: bool) -> str:
    """规范化 Spine atlas：替换页面文件名、写入实时 size: W,H、按 use_pma 增删 pma: true 行。"""
    lines = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff").split("\n")
    out: list[str] = []
    i, n = 0, len(lines)
    while i < n:
        line = lines[i]
        if not extract._is_page_line(lines, i):
            out.append(line)
            i += 1
            continue
        raw_page = line.strip()
        disk_page = page_rename.get(raw_page, extract.safe_name(Path(raw_page).stem) + ".png")
        sz = sizes[disk_page]
        out.append(disk_page)
        out.append(f"size: {sz[0]},{sz[1]}")
        i += 1
        fields: list[str] = []
        while i < n and lines[i].strip() and ":" in lines[i] and not lines[i][:1].isspace():
            key = lines[i].split(":", 1)[0].strip().lower()
            if key in ("size", "pma"):
                i += 1
                continue
            fields.append(lines[i])
            i += 1
        out.extend(fields)
        if use_pma:
            out.append("pma: true")
    return "\n".join(out)


_UNPREMUL_LUT = [
    bytes(min(255, (c * 255 + (a // 2)) // a) if a else 0 for c in range(256))
    for a in range(256)
]


def unpremultiply_rgba(im: Image.Image) -> Image.Image:
    """将预乘 Alpha（PMA）RGBA 贴图还原为直通 Alpha（Straight RGBA），防止 Pixi createImageBitmap 二次预乘。"""
    rgba = im.convert("RGBA")
    raw = bytearray(rgba.tobytes("raw", "RGBA"))
    lut = _UNPREMUL_LUT
    for i in range(0, len(raw), 4):
        a = raw[i + 3]
        if a == 255:
            continue
        if a == 0:
            raw[i] = 0
            raw[i + 1] = 0
            raw[i + 2] = 0
            continue
        row = lut[a]
        raw[i] = row[raw[i]]
        raw[i + 1] = row[raw[i + 1]]
        raw[i + 2] = row[raw[i + 2]]
    return Image.frombytes("RGBA", rgba.size, bytes(raw))


def detect_pma_pages(pages: dict[str, Image.Image]) -> bool:
    """判断一组页面贴图在客户端内是否属于预乘 Alpha（semi pixels 中 max(RGB)>A <= 4%）。"""
    semi_total = 0
    over_a = 0
    for im in pages.values():
        for r, g, b, a in im.get_flattened_data():
            if 10 < a < 245:
                semi_total += 1
                if max(r, g, b) > a + 2:
                    over_a += 1
    if semi_total < 20:
        return False
    return (over_a / semi_total) <= 0.04


def extract_model_from_prefab(
    env,
    objs: dict[int, object],
    prefab_suffix: str,
    faces_targets: dict[str, tuple[str, str]],
    pma_mode: str,
    backup_dir: Path | None,
    copy_local_root: Path | None = None,
    unpremultiply: str = "auto",
) -> tuple[int, list[str]]:
    """从 bundle 内 prefab 提取 front/back Spine 模型到目标目录，返回 (写入模型数, 警告列表)。"""
    warnings: list[str] = []
    ref = next((v for k, v in env.container.items() if k.lower().endswith(prefab_suffix.lower())), None)
    if ref is None:
        return 0, [f"prefab missing: {prefab_suffix}"]
    nodes = extract.prefab_spine_nodes(ref.read_typetree(), objs)
    written = 0
    for face, (rel_dir, expected_stem) in faces_targets.items():
        cands = [n for n in nodes if n[0].lower() == face]
        if not cands and face == "front" and len(faces_targets) == 1:
            # 某些纯正面干员（如 char_1012_skadi2 浊心斯卡蒂）prefab 内单节点名为 Spine 而非 Front
            cands = [n for n in nodes if n[0].lower() == "spine"]
        node = next((n for n in cands if n[1]), cands[0] if cands else None)
        if node is None:
            warnings.append(f"missing node {face} in {prefab_suffix}")
            continue
        sda_ptr = node[2]
        if sda_ptr.get("m_FileID", 0) != 0:
            warnings.append(f"external SDA {face} in {prefab_suffix}")
            continue
        sda_obj = objs.get(sda_ptr.get("m_PathID", 0))
        if sda_obj is None:
            warnings.append(f"null SDA {face} in {prefab_suffix}")
            continue
        sda = sda_obj.read_typetree()
        skel_obj = objs.get((sda.get("skeletonJSON") or {}).get("m_PathID", 0))
        if skel_obj is None:
            warnings.append(f"missing skeletonJSON {face} in {prefab_suffix}")
            continue
        skel_bytes = extract._text_bytes(skel_obj.read())

        texts: list[str] = []
        raw_pages: dict[str, Image.Image] = {}
        for aref in sda.get("atlasAssets") or []:
            if not aref or aref.get("m_FileID", 0) != 0:
                continue
            aa = objs.get(aref.get("m_PathID", 0))
            if aa is None:
                continue
            at = aa.read_typetree()
            af = objs.get((at.get("atlasFile") or {}).get("m_PathID", 0))
            if af is not None:
                texts.append(extract._text_bytes(af.read()).decode("utf-8", "replace"))
            for mref in at.get("materials") or []:
                if not mref or mref.get("m_FileID", 0) != 0:
                    continue
                mo = objs.get(mref.get("m_PathID", 0))
                if mo is None:
                    continue
                mo_tree = mo.read_typetree()
                props = mo_tree["m_SavedProperties"]
                kw = set(mo_tree.get("m_ValidKeywords") or []) | set((mo_tree.get("m_ShaderKeywords") or "").split())
                floats = dict(props.get("m_Floats") or [])
                texs = dict(props.get("m_TexEnvs") or [])
                use_bleed = ("_USEBLEED_ON" in kw) or (floats.get("_UseBleed", 0.0) >= 0.5)
                main_ptr = (texs.get("_MainTex") or {}).get("m_Texture") or {}
                alpha_ptr = (texs.get("_AlphaTex") or {}).get("m_Texture") or {}
                main_obj = objs.get(main_ptr.get("m_PathID", 0)) if main_ptr.get("m_FileID", 0) == 0 else None
                alpha_obj = objs.get(alpha_ptr.get("m_PathID", 0)) if alpha_ptr.get("m_FileID", 0) == 0 else None
                if main_obj is None:
                    continue
                mt = main_obj.read()
                use_alpha = alpha_obj is not None and floats.get("_UseAlphaTex", 1.0) >= 0.5
                merged = extract.merge_alpha(mt.image, alpha_obj.read().image if use_alpha else None)
                page_key = extract.safe_name(mt.m_Name) + ".png"
                if unpremultiply == "on" or (
                    unpremultiply == "auto" and not use_bleed and detect_pma_pages({page_key: merged})
                ):
                    merged = unpremultiply_rgba(merged)
                raw_pages[page_key] = merged

        if not texts or not raw_pages:
            warnings.append(f"missing atlas/pages {face} in {prefab_suffix}")
            continue
        atlas_raw = texts[0] if len(texts) == 1 else "\n\n".join(t.strip("\n") for t in texts) + "\n"
        atlas_page_names = extract.atlas_pages(atlas_raw)

        # 建立 raw atlas page名 -> 磁盘安全文件名 的映射，确保 # -> _ 且保留原多页命名规范
        page_rename: dict[str, str] = {}
        pages: dict[str, Image.Image] = {}
        if set(atlas_page_names) == set(raw_pages):
            for n in atlas_page_names:
                safe_n = n.replace("#", "_")
                page_rename[n] = safe_n
                pages[safe_n] = raw_pages[n]
        else:
            by_norm = {extract.safe_name(Path(n).stem) + ".png": n for n in atlas_page_names}
            if set(by_norm) == set(raw_pages):
                for norm_k, img in raw_pages.items():
                    orig_n = by_norm[norm_k]
                    safe_n = orig_n.replace("#", "_")
                    page_rename[orig_n] = safe_n
                    pages[safe_n] = img
            elif len(atlas_page_names) == 1 and len(raw_pages) == 1:
                orig_n = atlas_page_names[0]
                safe_n = orig_n.replace("#", "_")
                page_rename[orig_n] = safe_n
                pages[safe_n] = next(iter(raw_pages.values()))
            else:
                warnings.append(f"page mismatch {face} in {prefab_suffix}: {atlas_page_names} vs {sorted(raw_pages)}")
                continue

        if pma_mode == "all":
            use_pma = True
        elif pma_mode == "auto":
            use_pma = detect_pma_pages(pages)
        else:
            use_pma = False

        sizes = {name: img.size for name, img in pages.items()}
        atlas_text = normalize_chibi_atlas(atlas_raw, page_rename, sizes, use_pma)

        dest_dir = ASSETS / rel_dir
        dest_dir.mkdir(parents=True, exist_ok=True)
        if backup_dir is not None and dest_dir.is_dir():
            bk_sub = backup_dir / rel_dir
            if not bk_sub.exists():
                bk_sub.mkdir(parents=True, exist_ok=True)
                for f in dest_dir.iterdir():
                    if f.is_file():
                        shutil.copy2(f, bk_sub / f.name)

        # 清理目录中本次不再引用的旧 png 页面，避免残留
        for old_png in dest_dir.glob("*.png"):
            if old_png.name not in pages:
                old_png.unlink()

        skel_tmp = dest_dir / f"{expected_stem}.skel.tmp"
        skel_tmp.write_bytes(skel_bytes)
        os.replace(skel_tmp, dest_dir / f"{expected_stem}.skel")

        atlas_tmp = dest_dir / f"{expected_stem}.atlas.tmp"
        atlas_tmp.write_text(atlas_text, encoding="utf-8", newline="\n")
        os.replace(atlas_tmp, dest_dir / f"{expected_stem}.atlas")

        for pname, img in pages.items():
            ptmp = dest_dir / f"{pname}.tmp.png"
            img.convert("RGBA").save(ptmp, "PNG")
            os.replace(ptmp, dest_dir / pname)

        if copy_local_root is not None:
            ldir = copy_local_root / face
            ldir.mkdir(parents=True, exist_ok=True)
            for old_png in ldir.glob("*.png"):
                if old_png.name not in pages:
                    old_png.unlink()
            for fname in (f"{expected_stem}.skel", f"{expected_stem}.atlas", *pages.keys()):
                shutil.copy2(dest_dir / fname, ldir / fname)

        written += 1
    return written, warnings


def build_jobs(only_cids: set[str] | None) -> list[tuple[str, dict, dict, bool]]:
    """收集每个干员的提取任务：(cid, default_faces, skin_map, copy_to_local)。"""
    manifest = json.loads(MANIFEST.read_text("utf-8"))
    chars = manifest.get("chars", {})
    jobs: list[tuple[str, dict, dict, bool]] = []

    all_cids = sorted(set(chars.keys()) | set(COLLAB_EXTRA.keys()))
    for cid in all_cids:
        if only_cids and cid not in only_cids:
            continue
        is_collab = cid in COLLAB_EXTRA and cid not in chars
        if is_collab:
            spec = COLLAB_EXTRA[cid]
            jobs.append((cid, spec["default"], spec["skins"], True))
            continue

        rec = chars[cid]
        def_faces: dict[str, tuple[str, str]] = {}
        for side in ("front", "back"):
            sp = (rec.get("spine") or {}).get(side)
            if sp and isinstance(sp.get("skel"), str):
                rel = sp["skel"].removeprefix("/assets/")
                rel_dir = Path(rel).parent.as_posix()
                stem = Path(rel).stem
                def_faces[side] = (rel_dir, stem)

        skin_map: dict[str, dict[str, tuple[str, str]]] = {}
        for sid, sk in (rec.get("skins") or {}).items():
            sfaces: dict[str, tuple[str, str]] = {}
            for side in ("front", "back"):
                ssp = (sk.get("spine") or {}).get(side)
                if ssp and isinstance(ssp.get("skel"), str):
                    rel = ssp["skel"].removeprefix("/assets/")
                    sfaces[side] = (Path(rel).parent.as_posix(), Path(rel).stem)
            if sfaces:
                skin_map[sid] = sfaces
        jobs.append((cid, def_faces, skin_map, False))
    return jobs


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Extract HD battle chibi Spines from H:\\Arknights")
    ap.add_argument("--only", help="comma-separated charIds")
    ap.add_argument("--all", action="store_true", help="extract all operators and skins")
    ap.add_argument("--pma-mode", choices=("off", "auto", "all"), default="off")
    ap.add_argument("--unpremultiply", choices=("auto", "on", "off"), default="auto")
    ap.add_argument("--backup-dir", help="optional directory to back up overwritten model files")
    ap.add_argument("--game", help="install directory or AssetBundle root (default: locate the client)")
    ap.add_argument("--assets", help="output public/assets directory (default: this repo's)")
    ap.add_argument("--manifest", help="data/assets.json listing the operators/skins to extract")
    args = ap.parse_args(argv)
    configure_paths(args.game, args.assets, args.manifest)

    if not args.all and not args.only:
        ap.error("Specify --all or --only <cid1,cid2,...>")

    only_cids = {s.strip() for s in args.only.split(",") if s.strip()} if args.only else None
    backup_dir = Path(args.backup_dir).resolve() if args.backup_dir else None
    jobs = build_jobs(only_cids)

    def_ok = def_fail = skin_ok = skin_fail = 0
    all_warnings: list[str] = []

    for idx, (cid, def_faces, skin_map, copy_local) in enumerate(jobs, 1):
        # 1. Default Spine
        ab_def = resolve_ab(f"chararts/{cid}.ab")
        if ab_def is None:
            all_warnings.append(f"MISSING bundle chararts/{cid}.ab")
            def_fail += len(def_faces)
        else:
            env = UnityPy.load(str(ab_def))
            objs = {o.path_id: o for o in env.objects}
            local_copy = (LOCAL_OUT / "spine" / "char" / cid) if copy_local else None
            w, warns = extract_model_from_prefab(
                env, objs, f"/{cid}/defaultskin.prefab", def_faces, args.pma_mode, backup_dir, local_copy, args.unpremultiply
            )
            def_ok += w
            def_fail += max(0, len(def_faces) - w)
            all_warnings.extend(f"{cid} default: {m}" for m in warns)

        # 2. Installed Skin Spines
        if skin_map:
            ab_skin = resolve_ab(f"skinpack/{cid}.ab")
            if ab_skin is None:
                all_warnings.append(f"MISSING bundle skinpack/{cid}.ab")
                skin_fail += sum(len(f) for f in skin_map.values())
            else:
                env_s = UnityPy.load(str(ab_skin))
                objs_s = {o.path_id: o for o in env_s.objects}
                for sid, sfaces in skin_map.items():
                    stem_raw = sid.replace("@", "_")
                    local_sk = (LOCAL_OUT / "spine" / "char" / stem_raw.replace("#", "_")) if copy_local else None
                    w, warns = extract_model_from_prefab(
                        env_s, objs_s, f"/{stem_raw}.prefab", sfaces, args.pma_mode, backup_dir, local_sk, args.unpremultiply
                    )
                    skin_ok += w
                    skin_fail += max(0, len(sfaces) - w)
                    all_warnings.extend(f"{sid}: {m}" for m in warns)

        if idx % 40 == 0 or idx == len(jobs):
            print(f"[chibis] progress {idx}/{len(jobs)}: def_models={def_ok} skin_models={skin_ok} fails={def_fail + skin_fail}")

    print(f"DONE chibis.py (pma={args.pma_mode}): def_ok={def_ok} def_fail={def_fail} skin_ok={skin_ok} skin_fail={skin_fail}")
    if all_warnings:
        print(f"Warnings ({len(all_warnings)}):")
        for w in all_warnings[:30]:
            print(" ", w)
    return 0 if (def_fail + skin_fail) == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
