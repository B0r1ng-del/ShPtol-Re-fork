#!/usr/bin/env python3
"""Copy ONE Texture2D out of a local Arknights bundle as a lobby-assistant backdrop plate.

The lobby draws a backdrop as a plain DOM <img> under the Spine canvas (public/js/ui/
dynamicAssistant.js), so a plate has to be a self-contained scene at whatever aspect the file has.
Very few dynamic-illustration bundles carry one, and the ones that do are easy to mistake:

  · A texture the atlas does not name is not automatically a scene. Most are light effects,
    shards, masks or entrance variants - l2d_wisdel_start_01 is a white corridor (mean luminance
    214.6, 17.5 % pure white) and rendered as the full-screen white block reported for 超新星,
    while the actual scene is l2d_wisdel_01 (170.8 / 2.7) in the same bundle.
  · Region names in the atlas say nothing either: 年·乐逍遥 paints its whole scene with a region
    called A/Background and needs no plate, while 令·濯缨 has a BG_BLACK rectangle and does.

So this script never picks a texture. It copies the one you name and prints the numbers to judge
it by. Look at the plate before wiring it:

  python tools/local-extract/backdrop-plate.py --list 'char_1035_wisdel_sale#14'
  python tools/local-extract/backdrop-plate.py \
      'char_1035_wisdel_sale#14' l2d_wisdel_01 char_1035_wisdel_sale_14

--list prints every Texture2D in the bundle with its size, its measured luminance and whether the
atlas already draws it (those must NOT become a plate - the Spine layer would paint the same art a
second time). That is the three-step check docs/ASSETS.md records: list, look, measure.
"""
import argparse
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import extract as EX  # noqa: E402  (client locator; also registers the LZ4AK decoder)

DYN_SUB = 'arts/dynchars'
OUT_DIR = pathlib.Path('public/assets/local/assistant/backdrop')
# Straight RGBA, same as every installed plate: the lobby <img> draws the file as it is.
WEBP_QUALITY = 92
WEBP_METHOD = 4
MIN_AREA = 40000


def log(msg):
    print(msg, flush=True)


def dyn_dir(game_root):
    root = pathlib.Path(game_root)
    return root / DYN_SUB if (root / DYN_SUB).is_dir() else root


def normalise(name):
    """Texture name -> comparable key: lower-case, '#' -> '_', cut at the first '.'.

    The atlas names its page `..._sale_14-straight-rgba.webp` while the Texture2D is
    `..._sale#14`: the page was re-spelled on extraction ('#' cannot survive in a URL and the
    exporter appends the -straight-rgba marker). Comparing raw names matches nothing, which would
    let a plate be added for a texture the Spine layer already draws - the browser then paints the
    same art twice, offset. Normalise both sides before comparing.
    """
    return name.split('.')[0].replace('#', '_').lower()


def is_drawn(texture, pages):
    """Whether one of the atlas page names is this texture.

    A page name is not the texture name: the exporter re-spells it and appends a marker, so
    `..._sale#14` becomes the page `..._sale_14-straight-rgba`. A prefix test on the
    normalised forms is what actually matches, and each page carries exactly one texture.
    """
    key = normalise(texture)
    return any(page == key or page.startswith(key + '-') for page in pages)


def atlas_pages(bundle_dir_name):
    """The page names an extracted bundle's atlas declares (empty when it is not extracted)."""
    d = pathlib.Path('public/assets/local/assistant') / bundle_dir_name
    hits = sorted(d.glob('dyn_illust_*.atlas')) if d.is_dir() else []
    if not hits:
        return set()
    out = set()
    for line in hits[0].read_text(encoding='utf-8').split(chr(10)):
        s = line.strip()
        # A page line is unindented and ends in the image extension; region lines below it are
        # indented and carry key: value pairs, so both are rejected here.
        if not s or line[:1] in (' ', '\t') or ':' in s or '.' not in s:
            continue
        out.add(normalise(s))
    return out


def measure(img):
    """Mean luminance and pure-white share over the lit pixels - the numbers the guard reads."""
    a = np.asarray(img.convert('RGBA')).astype(np.float32)
    alpha = a[:, :, 3]
    lum = 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]
    lit = alpha > 8
    if not lit.any():
        return None
    white = (alpha > 200) & (a[:, :, 0] > 245) & (a[:, :, 1] > 245) & (a[:, :, 2] > 245)
    return {
        'lum': round(float(lum[lit].mean()), 1),
        'white': round(float(white.sum() / max(1, lit.sum()) * 100), 1),
        'coverage': round(float(lit.mean() * 100), 1),
    }


def load_bundle(game_root, stem):
    import UnityPy

    path = dyn_dir(game_root) / (stem + '.ab')
    if not path.is_file():
        log('no such bundle: ' + str(path))
        return None
    return UnityPy.load(str(path))


def textures(env):
    """{name: (width, height, object)} for every Texture2D the bundle carries."""
    out = {}
    for obj in env.objects:
        if obj.type.name != 'Texture2D':
            continue
        try:
            tree = obj.read_typetree()
        except Exception:
            continue
        name = tree.get('m_Name') or ''
        out[name] = (tree.get('m_Width') or 0, tree.get('m_Height') or 0, obj)
    return out


def cmd_list(stem, game_root):
    env = load_bundle(game_root, stem)
    if env is None:
        return 1
    drawn = atlas_pages(stem.replace('#', '_'))
    rows = textures(env)
    log('{0}: {1} Texture2D.  "drawn" means the atlas already paints it - never make that a plate.'.format(
        stem, len(rows)))
    log('  {0:<42}{1:>11}  {2:<18}{3}'.format('name', 'size', 'numbers', 'atlas'))
    for name, (w, h, obj) in sorted(rows.items(), key=lambda kv: -(kv[1][0] * kv[1][1])):
        if w * h < MIN_AREA:
            continue
        try:
            stat = measure(obj.read().image)
        except Exception as error:
            log('  {0:<42}{1:>11}  undecodable: {2}'.format(name[:42], '{0}x{1}'.format(w, h), error))
            continue
        if stat is None:
            continue
        tag = 'DRAWN' if is_drawn(name, drawn) else 'free'
        if stat['lum'] >= 200 or stat['white'] >= 5:
            tag += '  <-- near-white: would fail the guard'
        log('  {0:<42}{1:>11}  lum={2:<6}white={3:<6}{4}'.format(
            name[:42], '{0}x{1}'.format(w, h), stat['lum'], stat['white'], tag))
    return 0


def cmd_write(stem, texture, out_name, game_root, dry_run):
    env = load_bundle(game_root, stem)
    if env is None:
        return 1
    rows = textures(env)
    if texture not in rows:
        log('no Texture2D named {0} in {1}'.format(texture, stem))
        near = [n for n in rows if texture.lower() in n.lower()][:8]
        if near:
            log('  did you mean: ' + ', '.join(near))
        return 1
    if is_drawn(texture, atlas_pages(stem.replace('#', '_'))):
        log('{0} is drawn by the atlas - a plate would paint it a second time'.format(texture))
        return 1
    img = rows[texture][2].read().image.convert('RGBA')
    stat = measure(img)
    log('{0} {1}  {2}'.format(texture, img.size, stat))
    if stat['lum'] >= 200 or stat['white'] >= 5:
        log('  WARNING: near-white - a light effect promoted to a plate renders as a white block.')
        log('  The guard rejects lum >= 200 or white >= 5; look at the file before wiring it.')
    target = OUT_DIR / (out_name + '.webp')
    if dry_run:
        log('  would write ' + str(target))
        return 0
    target.parent.mkdir(parents=True, exist_ok=True)
    img.save(target, 'WEBP', quality=WEBP_QUALITY, method=WEBP_METHOD)
    log('  wrote {0}  {1} B'.format(target, target.stat().st_size))
    log('  now: node tools/backdrop-baseline.mjs   (the plate has to be in the baseline)')
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split(chr(10))[0])
    ap.add_argument('bundle', help="client dynchars stem, e.g. 'char_1035_wisdel_sale#14'")
    ap.add_argument('texture', nargs='?', help='Texture2D name inside the bundle')
    ap.add_argument('out', nargs='?', help='plate file stem under public/assets/local/assistant/backdrop')
    ap.add_argument('--list', action='store_true', help='list the bundle textures with their numbers')
    ap.add_argument('--game', help='install directory or AssetBundle root (default: locate the client)')
    ap.add_argument('--dry-run', action='store_true', help='print what would be written')
    args = ap.parse_args()
    client = EX.locate_client(args.game)
    if not client:
        log('no local client found; pass --game <path to .../AB/Windows>')
        return 1
    log('client: ' + str(client))
    if args.list:
        return cmd_list(args.bundle, client)
    if not args.texture or not args.out:
        log('need <texture> and <out>, or --list')
        return 1
    return cmd_write(args.bundle, args.texture, args.out, client, args.dry_run)


if __name__ == '__main__':
    sys.exit(main())
