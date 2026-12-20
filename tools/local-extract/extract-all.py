#!/usr/bin/env python3
"""One-shot local extraction orchestrator for Arknights Stronghold Protocol.

Runs every extractor this repository needs from a local Arknights client, in order:
  1. core       tools/local-extract/extract.py      (art, spines, 21 scenes + scene/tex)
  2. fx         tools/local-extract/extract.py --only fx --fx-set used  (official effects catalog)
  3. assistants tools/local-extract/assistants.py --all  (lobby dynamic illustrations + unrotate)
  4. fix        tools/local-extract/fix-missing-assets.py --skip-assistants  (HD icons, collab chars, ...)
  5. prepare    tools/extract-prepare-ui.py          (ui/prepare-native)
  6. battlehud  tools/local-extract/battle_hud.py    (ui/battleHud)
  7. dynamic    tools/local-extract/extract-dynamic-ui.py   (ui/native-autochess + ui/native-selection)
  8. extras     tools/local-extract/extract-ui-extras.py    (boss prompts, vehicle FX, fonts, number glyphs)

Every step receives explicit paths, so an isolated run (--assets/--manifest/--fx-manifest) never
touches the repository data or assets. A failure stops the run and prints the one command to retry.
Output: JSON report at --report (default <repo>/.cache/local-extract-report.json).
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import shlex
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent

STEP_NAMES = ("core", "fx", "assistants", "fix", "prepare", "battlehud", "dynamic", "extras")


def default_paths():
    return {
        "assets": ROOT / "public" / "assets",
        "manifest": ROOT / "data" / "local-assets.json",
        "fx_manifest": ROOT / "data" / "local-fx.json",
        "report": ROOT / ".cache" / "local-extract-report.json",
    }


def build_steps(ab_root, assets, local_out, ui_out, manifest, fx_manifest, plugin_art):
    """Return [(name, argv, env)] in execution order."""
    game = str(ab_root)
    assets_s, local_s, ui_s, manifest_s, fx_s = map(str, (assets, local_out, ui_out, manifest, fx_manifest))
    extract_py = str(HERE / "extract.py")
    core = [sys.executable, extract_py, "--game", game, "--out", local_s, "--manifest", manifest_s]
    if plugin_art:
        core.append("--plugin-art")
    fx = [sys.executable, extract_py, "--game", game, "--out", local_s, "--manifest", manifest_s,
          "--only", "fx", "--fx-set", "used", "--fx-manifest", fx_s]
    dynchars = ab_root / "arts" / "dynchars"
    assistants = [sys.executable, str(HERE / "assistants.py"), "--all", "--out", local_s]
    if dynchars.is_dir():
        assistants += ["--client", str(dynchars)]
    fix = [sys.executable, str(HERE / "fix-missing-assets.py"), "--game", game, "--assets", assets_s,
           "--manifest", manifest_s, "--skip-assistants"]
    prepare = [sys.executable, str(ROOT / "tools" / "extract-prepare-ui.py"), "--game", game,
               "--out", str(ui_out / "prepare-native")]
    battlehud = [sys.executable, str(HERE / "battle_hud.py"), "--game", game,
                 "--out", str(ui_out / "battleHud")]
    dynamic = [sys.executable, str(HERE / "extract-dynamic-ui.py"), "--game", game,
               "--out", str(ui_out / "native-autochess"), "--selection-out", str(ui_out / "native-selection")]
    extras = [sys.executable, str(HERE / "extract-ui-extras.py"), "--game", game,
              "--out", str(ui_out / "native-autochess"), "--selection-out", str(ui_out / "native-selection")]
    return [("core", core), ("fx", fx), ("assistants", assistants), ("fix", fix),
            ("prepare", prepare), ("battlehud", battlehud), ("dynamic", dynamic), ("extras", extras)]


def cmd_text(argv):
    return subprocess.list2cmdline([str(a) for a in argv]) if os.name == "nt" else shlex.join([str(a) for a in argv])


def count_files(directory, pattern="*"):
    d = Path(directory)
    return sum(1 for p in d.glob(pattern) if p.is_file()) if d.is_dir() else 0


def read_json(path):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def collect_stats(assets, ui_out, manifest, fx_manifest):
    """Numbers the report and setup use to judge the extraction. Missing files count as 0/None."""
    stats = {}
    doc = read_json(manifest)
    groups = doc.get("groups") if isinstance(doc, dict) and isinstance(doc.get("groups"), dict) else {}
    stats["localAssets"] = {"present": isinstance(doc, dict), "count": doc.get("count") if isinstance(doc, dict) else None,
                            "entries": sum(len(v) for v in groups.values() if isinstance(v, dict)),
                            "groups": len(groups)}
    fx_doc = read_json(fx_manifest)
    fx_groups = fx_doc.get("groups") if isinstance(fx_doc, dict) and isinstance(fx_doc.get("groups"), dict) else {}
    stats["fx"] = {"present": isinstance(fx_doc, dict), "count": fx_doc.get("count") if isinstance(fx_doc, dict) else None,
                   "entries": sum(len(v) for v in fx_groups.values() if isinstance(v, dict)),
                   "groups": sorted(fx_groups), "version": fx_doc.get("version") if isinstance(fx_doc, dict) else None}
    native = Path(ui_out) / "native-autochess"
    sel = Path(ui_out) / "native-selection"
    np_ = Path(ui_out) / "prepare-native"
    bh = Path(ui_out) / "battleHud"
    stats["nativeAutochess"] = {
        "png": count_files(native, "*.png"),
        "layouts": len((read_json(native / "layouts.json") or {}).get("layouts", {})),
        "animations": len(read_json(native / "animations.json") or {}),
        "difficultyLayouts": len((read_json(native / "difficulty-layouts.json") or {}).get("layouts", {})),
        "difficultyAnimations": len(read_json(native / "difficulty-animations.json") or {}),
        "bossPrompt": count_files(native / "boss-prompt", "*.png"),
        "vehicleAvatars": count_files(native, "vehicle-avatar-*.png"),
        "vehicleFxModes": len((read_json(native / "vehicle-fx.json") or {}).get("modes", {})),
        "fonts": count_files(native / "fonts", "*.ttf"),
        "fontManifest": len(read_json(native / "fonts" / "manifest.json") or []),
        "numGlyphs": count_files(native / "fonts", "auto_chess_num_font-*.png"),
    }
    sel_doc = read_json(sel / "layouts.json") or {}
    stats["nativeSelection"] = {"layouts": len(sel_doc.get("layouts", {})), "sprites": len(sel_doc.get("sprites", {})),
                               "png": count_files(sel, "*.png")}
    prep = read_json(np_ / "prepare-layouts.json") or {}
    stats["prepareNative"] = {"layouts": len(prep.get("layouts", {})), "sprites": len(prep.get("sprites", {})),
                             "webp": count_files(np_ / "sprites", "*.webp")}
    bh_doc = read_json(bh / "manifest.json") or {}
    stats["battleHud"] = {"count": bh_doc.get("count"), "manifest": len(bh_doc.get("sprites", {})),
                          "png": count_files(bh, "*.png")}
    stats["assistants"] = count_dirs(Path(assets) / "local" / "assistant")
    return stats


def count_dirs(directory):
    d = Path(directory)
    return sum(1 for p in d.iterdir() if p.is_dir()) if d.is_dir() else 0


def main(argv=None):
    defaults = default_paths()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--game", help="install directory or AssetBundle root (default: locate the local client)")
    ap.add_argument("--assets", default=str(defaults["assets"]), help="public/assets root (default: repo)")
    ap.add_argument("--local-out", help="output dir for local art (default: <assets>/local)")
    ap.add_argument("--ui-out", help="output dir for UI trees (default: <assets>/ui)")
    ap.add_argument("--manifest", default=str(defaults["manifest"]), help="data/local-assets.json")
    ap.add_argument("--fx-manifest", help="data/local-fx.json (default: beside --manifest)")
    ap.add_argument("--report", default=str(defaults["report"]), help="JSON report path (default: .cache/local-extract-report.json)")
    ap.add_argument("--plugin-art", action="store_true", help="include referenced official operator art (passed to core extract)")
    ap.add_argument("--skip", default="", help="comma-separated step names to skip: " + ",".join(STEP_NAMES))
    ap.add_argument("--dry-run", action="store_true", help="print the commands and exit")
    args = ap.parse_args(argv)

    assets = Path(args.assets).resolve()
    local_out = Path(args.local_out).resolve() if args.local_out else assets / "local"
    ui_out = Path(args.ui_out).resolve() if args.ui_out else assets / "ui"
    manifest = Path(args.manifest).resolve()
    fx_manifest = Path(args.fx_manifest).resolve() if args.fx_manifest else manifest.with_name("local-fx.json")
    report_path = Path(args.report).resolve() if args.report else defaults["report"]
    skip = {s.strip() for s in args.skip.split(",") if s.strip()}
    unknown = skip - set(STEP_NAMES)
    if unknown:
        print(f"unknown --skip step(s): {', '.join(sorted(unknown))}; valid: {', '.join(STEP_NAMES)}", file=sys.stderr)
        return 2

    sys.path.insert(0, str(HERE))
    import extract  # noqa: E402  (client location only; no UnityPy import needed here)
    ab_root = extract.locate_client(args.game)
    if not ab_root or not ab_root.exists():
        print("No Arknights install found. Pass --game <install directory or AssetBundle root>.", file=sys.stderr)
        return 2
    ab_root = Path(ab_root)

    steps = [(n, a) for n, a in build_steps(ab_root, assets, local_out, ui_out, manifest, fx_manifest, args.plugin_art)
             if n not in skip]
    if args.dry_run:
        for name, a in steps:
            print(f"[{name}] {cmd_text(a)}")
        return 0

    for p in (local_out, ui_out, manifest.parent, fx_manifest.parent, report_path.parent):
        p.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1", "PYTHONDONTWRITEBYTECODE": "1"}

    started = datetime.now(timezone.utc).isoformat(timespec="seconds")
    report = {"startedAt": started, "game": str(ab_root), "assets": str(assets), "localOut": str(local_out),
              "uiOut": str(ui_out), "manifest": str(manifest), "fxManifest": str(fx_manifest),
              "steps": [], "ok": False, "failed": None, "retry": None}
    t_all = time.time()
    for i, (name, a) in enumerate(steps, 1):
        cmd_show = cmd_text(a)
        print(f"\n[{i}/{len(steps)}] {name}: {cmd_show}", flush=True)
        t0 = time.time()
        tail_buf = collections.deque(maxlen=12)
        with subprocess.Popen(
            [str(x) for x in a],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
        ) as proc:
            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    line = raw_line.rstrip("\r\n")
                    if line:
                        tail_buf.append(line)
                        print(f"    {line}", flush=True)
            rc = proc.wait()
        secs = round(time.time() - t0, 1)
        tail = list(tail_buf)
        print(f"    exit {rc} ({secs}s)", flush=True)
        report["steps"].append({"name": name, "cmd": cmd_show, "exit": rc, "seconds": secs, "tail": tail})
        if rc != 0:
            report["failed"] = {"step": name, "exit": rc, "cmd": cmd_show}
            report["retry"] = cmd_show
            report["seconds"] = round(time.time() - t_all, 1)
            report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            print(f"\nFAILED step {name} (exit {rc}). Retry just this step:\n  {cmd_show}", file=sys.stderr)
            return rc or 1
        # Persist a partial report so an interrupted run still leaves a trace of finished steps.
        Path(report_path).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    report["stats"] = collect_stats(assets, ui_out, manifest, fx_manifest)
    report["seconds"] = round(time.time() - t_all, 1)
    report["finishedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    report["ok"] = True
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    st = report["stats"]
    print(f"\ndone in {report['seconds']}s: local {st['localAssets']['entries']} entries/{st['localAssets']['groups']} groups, "
          f"fx {st['fx']['entries']} entries, native-autochess {st['nativeAutochess']['layouts']} layouts/"
          f"{st['nativeAutochess']['png']} PNG, prepare {st['prepareNative']['layouts']} layouts, "
          f"battleHud {st['battleHud']['manifest']}, selection {st['nativeSelection']['sprites']} sprites")
    print(f"report: {report_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
