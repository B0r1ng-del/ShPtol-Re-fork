#!/usr/bin/env python3
"""排查并补齐四个版本（默认 act2、v2_1、v3_1、v3_1_1）干员缺失的局内皮肤（仅从只读 H:\\Arknights 提取）。

用法：
  .venv-extract\\Scripts\\python.exe tools\\local-extract\\sync-missing-skins.py
  .venv-extract\\Scripts\\python.exe tools\\local-extract\\sync-missing-skins.py --dry-run

执行后请运行 `node tools/local-extract/sync-chibi-manifest.mjs` 解析 Spine 动画角色、重算校验哈希与本地清单。
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import aklz4  # noqa: E402
import UnityPy  # noqa: E402
import chibis  # noqa: E402
import extract  # noqa: E402

_fma_spec = importlib.util.spec_from_file_location("fix_missing_assets", HERE / "fix-missing-assets.py")
fma = importlib.util.module_from_spec(_fma_spec)
_fma_spec.loader.exec_module(fma)

DATA_DIR = ROOT / "data"
PUBLIC = ROOT / "public"
ASSETS = PUBLIC / "assets"
LOCAL_OUT = ASSETS / "local"
MANIFEST_PATH = DATA_DIR / "assets.json"
LOCAL_MANIFEST_PATH = DATA_DIR / "local-assets.json"
SKINS_INSTALLED_PATH = DATA_DIR / "skins-installed.json"
BACKUPS_PATH = DATA_DIR / "backups.json"
SKIN_TABLE_CACHE = ROOT / ".cache" / "gamedata" / "excel" / "skin_table.json"

SKIN_TABLE_URLS = (
    "https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/skin_table.json",
    "https://cdn.jsdelivr.net/gh/Kengxxiao/ArknightsGameData@master/zh_CN/gamedata/excel/skin_table.json",
)


def write_json_atomic(path: Path, obj: object, indent: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(f".tmp.{os.getpid()}.json")
    text = json.dumps(obj, ensure_ascii=False, indent=indent) if indent is not None else json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    if indent is not None:
        text += "\n"
    with tmp.open("w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)
    os.replace(tmp, path)


def ensure_skin_table() -> dict:
    if SKIN_TABLE_CACHE.is_file():
        return json.loads(SKIN_TABLE_CACHE.read_text("utf-8"))
    last_err: Exception | None = None
    for url in SKIN_TABLE_URLS:
        try:
            with urllib.request.urlopen(url, timeout=20) as resp:
                raw = resp.read().decode("utf-8")
            parsed = json.loads(raw)
            if isinstance(parsed, dict) and isinstance(parsed.get("charSkins"), dict):
                SKIN_TABLE_CACHE.parent.mkdir(parents=True, exist_ok=True)
                tmp = SKIN_TABLE_CACHE.with_suffix(".tmp.json")
                tmp.write_text(raw, encoding="utf-8")
                os.replace(tmp, SKIN_TABLE_CACHE)
                return parsed
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"无法获取官方 skin_table.json（需要皮肤名称/分组映射）：{last_err}")


def collect_all_operators(assets: dict, local_assets: dict) -> set[str]:
    roots = [
        DATA_DIR,
        DATA_DIR / "versions" / "act2autochess-v2_1",
        DATA_DIR / "versions" / "act3autochess-v3_1",
        DATA_DIR / "versions" / "act3autochess-v3_1_1",
    ]
    ops: set[str] = set()
    for d in roots:
        chess_p = d / "chess.json"
        if chess_p.is_file():
            for rec in json.loads(chess_p.read_text("utf-8")).values():
                if not isinstance(rec, dict):
                    continue
                if rec.get("charId"):
                    ops.add(rec["charId"])
                bk = rec.get("backup")
                if isinstance(bk, dict) and bk.get("charId"):
                    ops.add(bk["charId"])
        bk_p = d / "backups.json"
        if bk_p.is_file():
            units = json.loads(bk_p.read_text("utf-8")).get("units") or {}
            ops.update(units.keys())
        cfg_p = d / "config.json"
        if cfg_p.is_file():
            diy = json.loads(cfg_p.read_text("utf-8")).get("diy") or {}
            ops.update(diy.get("ownedPool") or [])
            ops.update((diy.get("operators") or {}).keys())
    ops.update((assets.get("chars") or {}).keys())
    ops.update((local_assets.get("chars") or {}).keys())
    return ops


def extract_sprites_ci(bundles: list[Path], targets: dict[str, list[Path]]) -> None:
    """提取 Sprite 到多个目标路径：先精确名称匹配，遗漏时回退忽略大小写匹配。"""
    if not targets:
        return
    remaining = set(targets.keys())
    lower_lookup = {k.lower(): k for k in targets}
    for bp in bundles:
        if not remaining:
            break
        env = UnityPy.load(str(bp))
        for obj in env.objects:
            if obj.type.name != "Sprite":
                continue
            nm = obj.peek_name()
            key = nm if nm in remaining else lower_lookup.get(nm.lower())
            if not key or key not in remaining:
                continue
            sp = obj.read()
            im = sp.image.convert("RGBA")
            if im.width <= 0 or im.height <= 0:
                raise RuntimeError(f"Sprite {nm} from {bp.name} is empty")
            for dest in targets[key]:
                fma.save_png(im, dest)
            remaining.discard(key)
    if remaining:
        raise RuntimeError(f"Missing sprites in H:\\Arknights: {sorted(remaining)}")


def disk_ok(url: str | None) -> bool:
    if not isinstance(url, str) or not url.startswith("/assets/"):
        return False
    p = PUBLIC / url.lstrip("/")
    return p.is_file() and p.stat().st_size > 0


def find_missing_skins(
    skin_table: dict,
    all_ops: set[str],
    assets: dict,
    local_assets: dict,
    diy_excluded: set[str],
) -> list[dict]:
    by_cid: dict[str, list[dict]] = {}
    for sid, rec in (skin_table.get("charSkins") or {}).items():
        if "@" not in sid or not isinstance(rec, dict):
            continue
        cid = rec.get("tmplId") or rec.get("charId")
        if cid not in all_ops:
            continue
        is_excluded = cid in diy_excluded
        existing_skins = (
            ((local_assets.get("chars") or {}).get(cid) or {}).get("skins")
            if is_excluded
            else ((assets.get("chars") or {}).get(cid) or {}).get("skins")
        ) or {}
        existing = existing_skins.get(sid)
        if isinstance(existing, dict) and disk_ok(existing.get("avatar")) and disk_ok(existing.get("portrait")) and disk_ok(((existing.get("spine") or {}).get("front") or {}).get("skel")):
            continue
        prefab_id = ((rec.get("battleSkin") or {}).get("skinOrPrefabId")) or sid.replace("@", "_")
        if not prefab_id or prefab_id == "DefaultSkin":
            continue
        stem = sid.replace("@", "_").replace("#", "_")
        disp = rec.get("displaySkin") or {}
        by_cid.setdefault(cid, []).append(
            {
                "cid": cid,
                "skinId": sid,
                "stem": stem,
                "excluded": is_excluded,
                "avatarId": rec.get("avatarId") or sid.replace("@", "_"),
                "portraitId": rec.get("portraitId") or sid.replace("@", "_"),
                "prefabId": prefab_id,
                "name": disp.get("skinName") or sid,
                "group": disp.get("skinGroupName") or "",
            }
        )

    confirmed: list[dict] = []
    for cid in sorted(by_cid):
        ab = chibis.resolve_ab(f"skinpack/{cid}.ab")
        if ab is None:
            continue
        env = UnityPy.load(str(ab))
        objs = {o.path_id: o for o in env.objects}
        for item in sorted(by_cid[cid], key=lambda x: x["skinId"]):
            suf = f"/{item['prefabId']}.prefab".lower()
            ref = next((v for k, v in env.container.items() if k.lower().endswith(suf)), None)
            if ref is None:
                continue
            nodes = [n[0].lower() for n in extract.prefab_spine_nodes(ref.read_typetree(), objs)]
            has_front = ("front" in nodes) or ("spine" in nodes)
            if not has_front:
                continue
            item["hasBack"] = "back" in nodes
            confirmed.append(item)
    return confirmed


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Extract missing operator skins from H:\\Arknights")
    ap.add_argument("--dry-run", action="store_true", help="Only inspect and list missing skins without writing files")
    ap.add_argument("--normalize", action="store_true", help="Normalize skins-installed.json to LF even when no skins are missing")
    ap.add_argument("--game", help="install directory or AssetBundle root (default: locate the client)")
    ap.add_argument("--assets", help="output public/assets directory (default: this repo's)")
    ap.add_argument("--manifest", help="data/assets.json to update (default: this repo's)")
    args = ap.parse_args(argv)

    global ASSETS, LOCAL_OUT, MANIFEST_PATH, LOCAL_MANIFEST_PATH
    ab_dir = extract.locate_client(args.game) if args.game else extract.locate_client()
    if args.game and (not ab_dir or not ab_dir.exists()):
        raise RuntimeError(f"No client found at --game {args.game}")
    fma.configure_paths(args.game)
    chibis.configure_paths(args.game)
    if args.assets:
        ASSETS = Path(args.assets)
        LOCAL_OUT = ASSETS / "local"
    if args.manifest:
        MANIFEST_PATH = Path(args.manifest)
        if not args.assets:
            LOCAL_MANIFEST_PATH = MANIFEST_PATH.with_name("local-assets.json")

    assets = json.loads(MANIFEST_PATH.read_text("utf-8"))
    local_assets = json.loads(LOCAL_MANIFEST_PATH.read_text("utf-8")) if LOCAL_MANIFEST_PATH.is_file() else {}
    diy_excluded = set((json.loads(BACKUPS_PATH.read_text("utf-8")).get("diy") or {}).get("excluded") or [])
    installed_doc = json.loads(SKINS_INSTALLED_PATH.read_text("utf-8")) if SKINS_INSTALLED_PATH.is_file() else {"version": 1, "installed": []}
    installed_set = set(installed_doc.get("installed") or [])

    skin_table = ensure_skin_table()
    all_ops = collect_all_operators(assets, local_assets)
    missing = find_missing_skins(skin_table, all_ops, assets, local_assets, diy_excluded)

    print(f"[skins] 4-version unique operators={len(all_ops)}, missing extractable skins={len(missing)}")
    for item in missing:
        tag = "local(diy.excluded)" if item["excluded"] else "assets"
        print(f"  - [{tag}] {item['cid']} -> {item['skinId']} ({item['name']} / {item['group']}) back={item['hasBack']}")

    if args.dry_run:
        return 0
    if not missing:
        if args.normalize:
            installed_doc["version"] = installed_doc.get("version") or 1
            installed_doc["installed"] = sorted(installed_set)
            write_json_atomic(SKINS_INSTALLED_PATH, installed_doc, indent=1)
            print(f"[skins] normalized {SKINS_INSTALLED_PATH.name} to LF (installed={len(installed_set)})")
        return 0

    # 1. Batch extract avatars & portraits
    av_targets: dict[str, list[Path]] = {}
    po_targets: dict[str, list[Path]] = {}
    for item in missing:
        stem = item["stem"]
        if item["excluded"]:
            av_dest = LOCAL_OUT / "char" / "avatar" / stem / f"{stem}.png"
            po_dest = LOCAL_OUT / "char" / "portrait" / stem / f"{stem}.png"
        else:
            av_dest = ASSETS / "char" / "avatar" / "skin" / f"{stem}.png"
            po_dest = ASSETS / "char" / "portrait" / "skin" / f"{stem}.png"
        av_targets.setdefault(item["avatarId"], []).append(av_dest)
        po_targets.setdefault(item["portraitId"], []).append(po_dest)

    print(f"[skins] extracting {len(av_targets)} avatars...")
    extract_sprites_ci(fma.find_bundles("spritepack/ui_char_avatar_*.ab"), av_targets)
    print(f"[skins] extracting {len(po_targets)} portraits...")
    extract_sprites_ci(fma.find_bundles("spritepack/char_portrait_*.ab"), po_targets)

    # 2. Extract battle Spines & update assets.json / skins-installed.json
    by_cid: dict[str, list[dict]] = {}
    for item in missing:
        by_cid.setdefault(item["cid"], []).append(item)

    warnings: list[str] = []
    extracted_count = 0
    for cid, items in sorted(by_cid.items()):
        ab = chibis.resolve_ab(f"skinpack/{cid}.ab")
        if ab is None:
            warnings.append(f"MISSING skinpack/{cid}.ab")
            continue
        env = UnityPy.load(str(ab))
        objs = {o.path_id: o for o in env.objects}
        for item in items:
            stem = item["stem"]
            faces_targets: dict[str, tuple[str, str]] = {
                "front": (f"spine/op/{stem}/front", stem),
            }
            if item["hasBack"]:
                faces_targets["back"] = (f"spine/op/{stem}/back", stem)
            copy_local_root = (LOCAL_OUT / "spine" / "char" / stem) if item["excluded"] else None
            written, warns = chibis.extract_model_from_prefab(
                env,
                objs,
                f"/{item['prefabId']}.prefab",
                faces_targets,
                pma_mode="off",
                backup_dir=None,
                copy_local_root=copy_local_root,
                unpremultiply="auto",
            )
            warnings.extend(f"{item['skinId']}: {w}" for w in warns)
            if written != len(faces_targets):
                raise RuntimeError(f"Failed to extract spine for {item['skinId']}: {warns}")

            extracted_count += 1
            if not item["excluded"]:
                chars = assets.setdefault("chars", {})
                c_rec = chars.setdefault(cid, {})
                c_skins = c_rec.setdefault("skins", {})
                spine_stub = {
                    "front": {"skel": f"/assets/spine/op/{stem}/front/{stem}.skel"},
                }
                if item["hasBack"]:
                    spine_stub["back"] = {"skel": f"/assets/spine/op/{stem}/back/{stem}.skel"}
                c_skins[item["skinId"]] = {
                    "avatar": f"/assets/char/avatar/skin/{stem}.png",
                    "portrait": f"/assets/char/portrait/skin/{stem}.png",
                    "name": item["name"],
                    "group": item["group"],
                    "spine": spine_stub,
                }
            installed_set.add(item["skinId"])

    if warnings:
        print(f"[skins] Warnings ({len(warnings)}):")
        for w in warnings:
            print(" ", w)

    installed_doc["version"] = installed_doc.get("version") or 1
    installed_doc["installed"] = sorted(installed_set)
    write_json_atomic(MANIFEST_PATH, assets)
    write_json_atomic(SKINS_INSTALLED_PATH, installed_doc, indent=1)
    print(f"[skins] DONE extracted={extracted_count} (assets.json + skins-installed.json updated; run sync-chibi-manifest.mjs next)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
