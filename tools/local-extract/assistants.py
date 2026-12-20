"""Extract lobby-assistant dynamic illustrations from the local client into
`public/assets/local/assistant/<dir>/`.

Why this file exists: the 30 assistant bundles that shipped before 2026-12-12 were made by hand —
no tracked tool wrote them, and `public/assets/lobby/catalog.json` has no generator either. This
is that missing tool: one `arts/dynchars/<stem>.ab` in, one <dir> with `.skel` + `.atlas` + page
`.png` out, in exactly the layout the lobby already loads.

The client bundle holds BOTH a full illustration and a half-body portrait
(`dyn_illust_<id>.skel` and `dyn_portrait_<id>.skel`). The lobby needs the full one, so the
portrait pair is dropped: its skeleton and atlas simply never leave the bundle.

Usage (from the repo root, with the client at its default path):

    python tools/local-extract/assistants.py --list
    python tools/local-extract/assistants.py char_1046_sbell2_ambiencesynesthesia#8
    python tools/local-extract/assistants.py --all --dry-run
    python tools/local-extract/assistants.py --all

Rotated atlas regions are NOT handled here. Every output must be followed by

    python tools/local-extract/unrotate_atlas.py public/assets/local/assistant/<dir>

because pixi-spine 4.0.6 draws `rotate: true` regions with mismatched UV/size and stretches thin
limbs into slivers. `--all` runs that pass itself after writing (unless `--dry-run`); a single-stem
run only tells you to run it.

The client is opened read-only; nothing under the client path is ever written.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import aklz4  # noqa: E402,F401  (registers the LZ4AK decoder before UnityPy loads a bundle)
import extract  # noqa: E402  (the sibling module owns write_spine / normalize_atlas)

OUT_SUB = "assistant"


def client_dirs(explicit):
    """Candidate dynchars directories: the explicit one first, then the detected local install."""
    out = []
    if explicit:
        out.append(Path(explicit))
    detected = extract.locate_client(explicit)
    if detected:
        d = detected / "arts" / "dynchars"
        if d.is_dir():
            out.append(d)
    return out


def find_dir(explicit):
    for d in client_dirs(explicit):
        if d.is_dir():
            return d
    return None


def stems_in(dyn_dir, want_effect=False):
    """Every `<stem>.ab` in the client's dynchars dir, sorted. `effect.ab` is a shared shader
    bundle, not an illustration, so it is skipped unless explicitly asked for."""
    out = sorted(p.stem for p in dyn_dir.iterdir() if p.is_file() and p.suffix == ".ab")
    if not want_effect:
        out = [s for s in out if s != "effect"]
    return out


def out_dir_for(stem):
    """`char_1046_sbell2_ambiencesynesthesia#8` -> `char_1046_sbell2_ambiencesynesthesia_8`.

    The `#` cannot appear in a directory name the atlas loader resolves, and every existing
    assistant bundle already uses this exact spelling."""
    return stem.replace("#", "_")


def skeleton_data_assets(env):
    """The `*_SkeletonData` MonoBehaviours of a bundle, as {name: (object, typetree)}.

    A dynchars bundle carries two: `dyn_illust_*` (the full illustration, what the lobby draws)
    and `dyn_portrait_*` (a half-body portrait used elsewhere in the game)."""
    found = {}
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        try:
            tree = obj.read_typetree()
        except Exception:
            continue
        name = tree.get("m_Name") or ""
        if name.endswith("_SkeletonData"):
            found[name] = (obj, tree)
    return found


def pick_illustration(assets, stem, log):
    """Which `*_SkeletonData` of a dynchars bundle is the illustration the lobby draws.

    A bundle can hold four skeletons and picking the alphabetical first is wrong: the client ships
    `dyn_illust_<stem>` (the illustration), `dyn_illust_<stem>_Start` (a short entrance variant),
    `sp_dyn_illust_<stem>` (the same art split into more pages for a low-memory build) and
    `dyn_portrait_<stem>` (a half body portrait). Only the exact `dyn_illust_<stem>` draw is used;
    the others stay in the bundle.
    """
    exact = f"dyn_illust_{stem}_SkeletonData"
    if exact in assets:
        others = [n for n in assets if n.startswith("dyn_illust_") and n != exact]
        if others:
            log(f"  note {stem}: skipping {sorted(others)}")
        return exact
    cands = [n for n in assets
             if n.startswith("dyn_illust_") and not n.endswith("_Start_SkeletonData")]
    if not cands:
        return None
    log(f"  warn {stem}: no exact dyn_illust_{stem}_SkeletonData; taking {cands[0]}")
    return cands[0]


def _drop_hash_from_page_names(sub_dir, log):
    """Rewrite the `#` in a page name to `_`, in the file name and in the atlas that names it.

    The client names the bundle page `..._ambienceSynesthesia#8.png`; a `#` in a URL is a fragment
    delimiter, so the lobby could never fetch that page. Every assistant already on disk spells it
    `_`, and the atlas page line has to agree with the file or pixi-spine finds no texture."""
    for png in sorted(sub_dir.glob('*#*.png')):
        fixed = png.with_name(png.name.replace('#', '_'))
        if fixed.exists():
            log(f'  warn {png.name}: {fixed.name} already exists; leaving the # name alone')
            continue
        png.rename(fixed)
        log(f'    ~ {png.name} -> {fixed.name}')
        for atlas in sub_dir.glob('*.atlas'):
            text = atlas.read_text(encoding='utf-8')
            if png.name in text:
                atlas.write_text(text.replace(png.name, fixed.name), encoding='utf-8', newline='')
                log(f'    ~ {atlas.name}: page renamed')


def extract_stem(stem, dyn_dir, out_root, dry_run, log):
    """One client bundle -> one assistant directory. Returns the file count (0 = nothing written)."""
    import UnityPy

    bundle = dyn_dir / f"{stem}.ab"
    if not bundle.is_file():
        log(f"  skip {stem}: no such bundle")
        return 0
    env = UnityPy.load(str(bundle))

    assets = skeleton_data_assets(env)
    chosen = pick_illustration(assets, stem, log)
    if chosen is None:
        log(f"  skip {stem}: no dyn_illust_*_SkeletonData in the bundle "
            f"(found {sorted(assets) or 'nothing'})")
        return 0

    objects = {o.path_id: o for o in env.objects}
    _, tree = assets[chosen]
    sub = f"{OUT_SUB}/{out_dir_for(stem)}"

    if dry_run:
        log(f"  would write {sub} from {chosen}")
        return 1

    out_root = Path(out_root)
    before = {p for p in (out_root / sub).glob("*")} if (out_root / sub).is_dir() else set()
    manifest = {}
    n = extract.write_spine(objects, tree, sub, stem, out_root, manifest, log)
    if n == 0:
        log(f"  FAIL {stem}: write_spine wrote nothing (skeleton / atlas / page texture missing)")
        return 0
    _drop_hash_from_page_names(out_root / sub, log)

    after = {p for p in (out_root / sub).glob("*")}
    for p in sorted(after - before):
        log(f"    + {p.name}  {p.stat().st_size} B")
    log(f"  wrote {sub}: {n} file(s)")
    return n


def main(argv=None):
    ap = argparse.ArgumentParser(description="Extract lobby-assistant dynamic illustrations "
                                             "from the local client.")
    ap.add_argument("stems", nargs="*", help="client bundle stems, e.g. char_1046_sbell2_ambiencesynesthesia#8")
    ap.add_argument("--all", action="store_true", help="every illustration in the client's dynchars dir")
    ap.add_argument("--list", action="store_true", help="list the available stems and exit")
    ap.add_argument("--dry-run", action="store_true", help="report what would be written")
    ap.add_argument("--client", help="dynchars dir (default: locate the local client, see extract.locate_client)")
    ap.add_argument("--out", default=str(ROOT / "public" / "assets" / "local"),
                    help="public/assets/local (default)")
    args = ap.parse_args(argv)

    dyn_dir = find_dir(args.client)
    if dyn_dir is None:
        print(f"client dynchars dir not found: {args.client or ' (no local client detected; pass --client <dir>)'}", file=sys.stderr)
        return 2
    print(f"client: {dyn_dir}")

    available = stems_in(dyn_dir)
    if args.list:
        print(f"{len(available)} illustration bundle(s):")
        for s in available:
            print("  " + s)
        return 0

    wants = list(args.stems)
    if args.all:
        wants = available
    if not wants:
        print("nothing to do: name one or more stems, or pass --all", file=sys.stderr)
        return 2

    unknown = [w for w in wants if w not in available]
    for w in unknown:
        print(f"  skip {w}: not in {dyn_dir}", file=sys.stderr)
    wants = [w for w in wants if w in available]
    if not wants:
        return 1

    log = print
    written = failed = 0
    done = []
    for stem in wants:
        if extract_stem(stem, dyn_dir, args.out, args.dry_run, log):
            written += 1
            done.append(stem)
        else:
            failed += 1
    print(f"\n写出 {written} / 失败 {failed}" + ("  (dry run)" if args.dry_run else ""))
    unrot_failed = 0
    if written and not args.dry_run and args.all:
        # 写完后对每个新目录摊平旋转区域；import 放在这里，单 stem 模式无需 Pillow 的 unrotate 模块。
        import unrotate_atlas
        print("\n摊平旋转区域（unrotate_atlas）——")
        for stem in done:
            sub = Path(args.out) / OUT_SUB / out_dir_for(stem)
            res = unrotate_atlas.process_dir(sub)
            ok = bool(res.get("written")) or res.get("skip") == "already clean"
            if ok:
                print(f"  OK  {res['dir']:38s} rot={res.get('rot', 0):3d}  {res.get('page', '')}".rstrip())
            else:
                unrot_failed += 1
                print(f"  FAIL {res.get('dir', sub.name):38s} {res.get('skip')}", file=sys.stderr)
        print(f"unrotate：{len(done) - unrot_failed} ok / {unrot_failed} 失败")
    elif written and not args.dry_run:
        print("\n下一步（必须）：对每个新目录跑旋转区域摊平 ——")
        for stem in done:
            print(f"  python tools/local-extract/unrotate_atlas.py "
                  f"public/assets/local/{OUT_SUB}/{out_dir_for(stem)}")
    return 0 if failed == 0 and unrot_failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
