#!/usr/bin/env python3
"""把 Spine atlas 里所有旋转区域（rotate: true / 90 / 180 / 270）在页面图上转正，并把标志位改回 false。

## 为什么需要这个

pixi-spine 4.0.6 对旋转区域的渲染存在两处缺陷：
  1. `rotate: true` / `90` 的 mesh 附件在顶点尺寸与 UV 之间对不上（`region.width/height`
     为正向 (w, h) 而 `texture.frame` 为旋转后的 (h, w)），细长附件会被拉成细柱。
  2. `RegionAttachment.updateUVs` 只判断 `degrees == 90`，对 `rotate: 180` / `270` 完全
     按未旋转处理，导致裙摆、脚部、骨盆等部件横置或倒置。

## 做法

不改渲染代码，只改数据：
  - 所有旋转区域（`rotate: true` / `90` / `180` / `270`）一律**外移**到新建页面 `*_unrotN.png`：从原页抠图转正、
    追加到新页、`xy` 指向新位置、`rotate` 置 `false`；**原页面一个像素都不写**。
    新页单页不超过 2048x4096，原页面尺寸永远不变（永不突破 4096 WebGL 纹理上限）。

    ★ 为什么不能在原页上原地改（2026-12-12 的修正，曾经这么做过）：atlas 里区域是**大面积重叠**的——
    实测本仓 `sbell2`：340 区域共 **1024 对相交**，面积和是页面面积的 **2.07 倍**。在这种布局下原地旋转 180°，
    它拀的源像素其实属于另一个区域、写回又覆盖第三个区域。实测后果：262 个位置未变的
    区域里 **144 个像素被打坏**：额头头发 `A_O_Hair_F5` 字段与客户端逐字相同、像素却差 255，
    因为 `A_R_hand_pp_R4`（rotate=180）的框完全盖住它。而当时程序写死了 `pixels_intact = True`，所以自检从来不会报警。
    现在 `pixels_intact` 是**真去比**：逐个拿未外移区域的矩形，与载入时的原页快照逐字节比，
    有差异就拒绝写盘。

## 用法

  python tools/local-extract/unrotate_atlas.py <dir> [--only NAME] [--dry-run]
  python tools/local-extract/unrotate_atlas.py --all [--dry-run]
  python tools/local-extract/unrotate_atlas.py --all --restore

`<dir>` 里应当有一个 .atlas 和它引用的页面图。原件请自行备份（本脚本不覆盖备份）。
"""
import re
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit('需要 Pillow：pip install Pillow')

# atlas 里「一行不缩进、不以 : 结尾」的就是页面名
PAGE_RE = re.compile(r'^[^\s:][^:]*$')
KV_RE = re.compile(r'^\s+([A-Za-z]+):\s*(.*)$')
# 页面块的 key 顶格写（`size: 1964,1964`），区域块的 key 缩进两格 —— 两种都要认
KV_ANY_RE = re.compile(r'^\s*([A-Za-z]+):\s*(.*)$')


def parse_atlas(text):
    """返回 (页面列表, 区域列表)。

    ★ 这个 atlas 的真实结构（实测，别按 Spine 文档想当然）：
      · 页面块：页面文件名顶格，紧随其后的 key **也是顶格**（`size: 1964,1964`）
      · 区域块：区域名顶格，紧随其后的 key **缩进两格**（`  rotate: true`）
    所以「页面 vs 区域」的区别不在名字那一行，而在**下一行缩不缩进**。
    """
    lines = text.splitlines()
    pages, regions = [], []
    cur_page = None
    n = 0
    while n < len(lines):
        ln = lines[n]
        s = ln.strip()
        if not s:
            n += 1
            continue
        indented = ln.startswith((' ', '\t'))
        nxt = lines[n + 1] if n + 1 < len(lines) else ''
        # 切换：名字顶格、下一行也顶格且含冒号 ⇒ 这是页面块（页面名 + 顶格 key 组）
        if not indented and ':' not in s and nxt and not nxt.startswith((' ', '\t')) and KV_ANY_RE.match(nxt):
            cur_page = s
            pages.append(s)
            n += 1
            continue
        # 区域：名字顶格、下一行缩进 ⇒ 区域块
        if not indented and ':' not in s and cur_page and nxt.startswith((' ', '\t')):
            start = n
            n += 1
            kv = {}
            while n < len(lines) and lines[n].startswith((' ', '\t')) and lines[n].strip():
                m = KV_RE.match(lines[n])
                if m:
                    kv[m.group(1)] = m.group(2).strip()
                n += 1
            regions.append({'name': s, 'page': cur_page, 'start': start, 'end': n, 'kv': kv})
            continue
        n += 1
    return pages, regions


def backup_dir(root):
    """该目录的备份位置。已存在则复用（不覆盖旧备份，保留最初的原件）。"""
    b = root / '_backup_unrotate'
    b.mkdir(exist_ok=True)
    return b


def ensure_backup(root, atlas_path, pages):
    """首次处理前把 .atlas 与所有页面图复制进备份目录。已有备份则不覆盖。"""
    b = backup_dir(root)
    for f in [atlas_path] + [root / p for p in pages]:
        dst = b / f.name
        if not dst.exists():
            import shutil
            shutil.copy2(f, dst)
    return b


# Spine atlas `rotate` 值 -> (是否交换宽高, Pillow 旋转角度)
ROT_SPEC = {
    'true': (True, -90),
    '90': (True, -90),
    '270': (True, 90),
    '180': (False, 180),
}
MAX_PAGE_W = 2048
MAX_PAGE_H = 4096



def fix_page_sizes(root, lines, extra=None):
    """把每个已存在页面的 `size:` 写成磁盘图的真实尺寸，返回被改的页名。

    历史残留：旧脚本把页面图长大了却没改声明行（遇到第一个非 KV 行就 `break`），拘回的备份
    也带着这个毛病，于是 `char_2014_nian` / `char_2023_ling` 回到备份后仍是“声明 2048,2048 / 实际
    2048,2978”，pixi 会报 `frame does not fit inside the base Texture dimensions`。这里不猜，直接按磁盘图重写。
    """
    actual = {}
    for line in lines:
        name = line.strip()
        if not line[:1].isspace() and name.endswith(('.png', '.webp')):
            fp = root / name
            if fp.exists():
                with Image.open(fp) as im:
                    actual[name] = im.size
    # 新建页（*_unrotN.png）还没写盘，尺寸由调用方直接告知。
    for k, v in (extra or {}).items():
        actual.setdefault(k, v)
    fixed = []
    i = 0
    while i < len(lines):
        name = lines[i].strip()
        if lines[i][:1].isspace() or name not in actual:
            i += 1
            continue
        j = i + 1
        while j < len(lines) and not lines[j][:1].isspace():
            if not lines[j].strip():
                j += 1
                continue
            m = KV_ANY_RE.match(lines[j])
            if not m:
                break
            if m.group(1) == 'size':
                want = f'size: {actual[name][0]},{actual[name][1]}'
                if lines[j] != want:
                    lines[j] = want
                    fixed.append(name)
                break
            j += 1
        i = j
    return fixed


def restore_dir(root):
    """从 _backup_unrotate/ 还原 .atlas 与页面图，并清理生成的 *_unrot*.png。返回还原的文件数。"""
    import shutil
    b = root / '_backup_unrotate'
    if not b.is_dir():
        return 0
    restored_names = set()
    n = 0
    for f in b.iterdir():
        if f.is_file():
            shutil.copy2(f, root / f.name)
            restored_names.add(f.name)
            n += 1
    for f in root.glob('*_unrot*.png'):
        if f.is_file() and f.name not in restored_names:
            f.unlink()
    return n


def _page_header_lines(lines, page_name):
    """提取给定页面的头部 key-value 行（不含页面名本身）。"""
    page_idx = next(i for i, ln in enumerate(lines) if ln.strip() == page_name)
    hdr = []
    for ln in lines[page_idx + 1:]:
        if not ln.strip():
            continue
        if ln.startswith((' ', '\t')):
            break
        m = KV_ANY_RE.match(ln)
        if m:
            hdr.append(ln)
        else:
            break
    return hdr


def _rewrite_region_block(blk, new_xy=None):
    out = [blk[0]]
    for ln in blk[1:]:
        m = KV_RE.match(ln)
        if not m:
            out.append(ln)
            continue
        k = m.group(1)
        if k == 'rotate':
            out.append('  rotate: false')
        elif k == 'xy' and new_xy is not None:
            out.append(f'  xy: {new_xy[0]}, {new_xy[1]}')
        else:
            out.append(ln)
    return out


def _save_image(canvas, out_path):
    if out_path.suffix.lower() == '.webp':
        # lossless=True 是必须的（否则每跑一次就再压一次画面），method=3 兼顾速度与体积。
        tmp = out_path.with_suffix('.webp.tmp')
        canvas.save(tmp, format='WEBP', lossless=True, method=3)
        if tmp.stat().st_size == 0:
            tmp.unlink(missing_ok=True)
            return False
        tmp.replace(out_path)
        return True
    tmp = out_path.with_suffix(out_path.suffix + '.tmp')
    canvas.save(tmp, format='PNG')
    if tmp.stat().st_size == 0:
        tmp.unlink(missing_ok=True)
        return False
    tmp.replace(out_path)
    return True


def process_dir(root, only=None, dry=False, verify=False):
    """处理单个助理目录。返回 dict（供批量模式汇总）。"""
    atlas_path = next(iter(sorted(root.glob('*.atlas'))), None)
    if not atlas_path:
        return {'dir': root.name, 'skip': 'no .atlas'}
    text = atlas_path.read_text(encoding='utf-8')
    lines = text.splitlines()
    pages, regions = parse_atlas(text)
    rot = [r for r in regions if r['kv'].get('rotate', 'false') != 'false']
    res = {'dir': root.name, 'pages': len(pages), 'regions': len(regions), 'rot': len(rot)}

    if only:
        rot = [r for r in rot if r['name'] == only]
        res['only'] = only
        if not rot:
            res['skip'] = 'no such region'
            return res
    if not rot:
        # 即使没有旋转区域，也要修正页面声明尺寸（历史残留会让声明与真实图不一致）。
        fixes = fix_page_sizes(root, list(lines))
        if fixes and not dry:
            bak = ensure_backup(root, atlas_path, pages)
            with open(atlas_path, 'w', encoding='utf-8', newline='') as fh:
                fh.write('\r\n'.join(list(lines)) + '\r\n')
            res['size_fixed'] = fixes
            res['written'] = True
            res['backup'] = str(bak.name)
            res['skip'] = None
            return res
        res['skip'] = 'already clean' if not fixes else f'待修 size声明：{", ".join(fixes)}'
        return res

    # 载入页面
    images = {}
    pristine = {}
    for r in rot:
        page = r['page']
        if page not in images:
            p = root / page
            if not p.exists():
                res['skip'] = f'missing page {page}'
                return res
            images[page] = Image.open(p).convert('RGBA')
            pristine[page] = images[page].copy()

    # 抠图转正
    moved_patches = []
    for r in rot:
        kv = r['kv']
        rot_val = kv.get('rotate', 'false')
        if rot_val not in ROT_SPEC:
            res.setdefault('skipped', []).append(f'{r["name"]}: unsupported rotate={rot_val}')
            continue
        swaps_wh, angle = ROT_SPEC[rot_val]
        x, y = [int(v) for v in kv['xy'].split(',')]
        w, h = [int(v) for v in kv['size'].split(',')]
        img = images[r['page']]
        box = (x, y, x + h, y + w) if swaps_wh else (x, y, x + w, y + h)
        if box[2] > img.width or box[3] > img.height:
            res.setdefault('skipped', []).append(f'{r["name"]}: 越界 {box} > {img.size}')
            continue
        crop = img.crop(box)
        upright = crop.rotate(angle, expand=True)
        if upright.size != (w, h):
            res.setdefault('skipped', []).append(f'{r["name"]}: 转正 {upright.size} != {(w, h)}')
            continue
        pt = {'r': r, 'upright': upright, 'x': x, 'y': y, 'w': w, 'h': h}
        # ★ 一律外移到新页，绝不在原页上原地写。原版 atlas 里区域**大面积重叠**
        #   （实测本仓 sbell2：340 区域共 1024 对相交，面积和是页面面积的 2.07 倍），
        #   在原地翻转 180° 会让源像素来自别的区域、又覆盖第三个区域 —— 额头头发就是这么坏的。
        moved_patches.append(pt)

    res['patched'] = len(moved_patches)
    if dry or res['patched'] == 0:
        return res

    # ── rotate: true/90/180/270 一律打包到新页 *_unrotN.png（单页 <= 2048x4096）──
    # 原页面不写、不覆盖：裁掉旋转区域后的页面仍然一致，因为那些像素属于别的区域。
    moved_patches.sort(key=lambda p: (-p['h'], -p['w']))
    new_pages = []  # [(page_name, canvas, [pt, ...]), ...]
    cur_list = []
    cx, cy, shelf_h = 2, 2, 0
    page_w_limit = max([MAX_PAGE_W] + [pt['w'] + 4 for pt in moved_patches])
    for pt in moved_patches:
        if cx + pt['w'] + 2 > page_w_limit:
            cx = 2
            cy += shelf_h + 2
            shelf_h = 0
        if cy + pt['h'] + 2 > MAX_PAGE_H and cur_list:
            new_pages.append(cur_list)
            cur_list = []
            cx, cy, shelf_h = 2, 2, 0
        pt['newX'], pt['newY'] = cx, cy
        cur_list.append(pt)
        cx += pt['w'] + 2
        shelf_h = max(shelf_h, pt['h'])
    if cur_list:
        new_pages.append(cur_list)

    new_page_outputs = []
    stem = atlas_path.stem
    for idx, plist in enumerate(new_pages, 1):
        pw = max(p['newX'] + p['w'] for p in plist) + 2
        ph = max(p['newY'] + p['h'] for p in plist) + 2
        canvas = Image.new('RGBA', (pw, ph), (0, 0, 0, 0))
        for p in plist:
            canvas.paste(p['upright'], (p['newX'], p['newY']))
        pname = f'{stem}_unrot{idx}.png'
        new_page_outputs.append((pname, canvas, plist))

    if new_page_outputs:
        res['page'] = ', '.join(f'{pn}:{c.width}x{c.height}' for pn, c, _ in new_page_outputs)

    # ── 重写 atlas ──
    moved_ranges = [(pt['r']['start'], pt['r']['end']) for pt in moved_patches]

    def in_moved(line_idx):
        for s, e in moved_ranges:
            if s <= line_idx < e:
                return True
        return False

    new_lines = []
    i = 0
    while i < len(lines):
        if in_moved(i):
            i += 1
        else:
            new_lines.append(lines[i])
            i += 1

    base_hdr = _page_header_lines(lines, pages[0])
    for pname, canvas, plist in new_page_outputs:
        if new_lines and new_lines[-1].strip():
            new_lines.append('')
        new_lines.append(pname)
        for hln in base_hdr:
            m2 = KV_ANY_RE.match(hln)
            if m2 and m2.group(1) == 'size':
                new_lines.append(f'size: {canvas.width},{canvas.height}')
            else:
                new_lines.append(hln)
        for pt in plist:
            r = pt['r']
            blk = lines[r['start']:r['end']]
            new_lines.extend(_rewrite_region_block(blk, new_xy=(pt['newX'], pt['newY'])))

    # ── 写前自证：页面不被改动 + 未外移区域像素未受损 ──
    # ★ 以前这里写死了 pixels_intact = True，那是假守卫：原地覆盖 180° 时它一直在说谎，
    # 实测把 144/262 个未移位区域的像素打坏了而自检全绿。现在真去比。
    moved_ranges_set = [(pt['r']['start'], pt['r']['end']) for pt in moved_patches]
    moved_names = {pt['r']['name'] for pt in moved_patches}
    damage = []
    for r in regions:
        if r['name'] in moved_names:
            continue
        kv = r['kv']
        try:
            x, y = [int(v) for v in kv['xy'].split(',')]
            w, h = [int(v) for v in kv['size'].split(',')]
        except Exception:
            continue
        if kv.get('rotate', 'false') in ('true', '90', '270'):
            w, h = h, w
        page = r['page']
        if page not in pristine:
            continue
        img = images[page]
        box = (x, y, x + w, y + h)
        if box[2] > img.width or box[3] > img.height:
            continue
        a = img.crop(box)
        b = pristine[page].crop(box)
        if a.tobytes() != b.tobytes():
            damage.append(r['name'])
    if damage:
        res['skip'] = f'REFUSED: 未外移区域像素已受损 {len(damage)} 个（{", ".join(damage[:6])}），未写盘'
        return res
    res['pixels_intact'] = True

    fixed = fix_page_sizes(root, new_lines, {c: c.size for _, c, _ in new_page_outputs} if False else {pn: cv.size for pn, cv, _ in new_page_outputs})
    if fixed:
        res.setdefault('size_fixed', []).extend(fixed)

    # 写盘（先备份）
    bak = ensure_backup(root, atlas_path, pages)
    text_out = '\r\n'.join(new_lines) + '\r\n'
    with open(atlas_path, 'w', encoding='utf-8', newline='') as fh:
        fh.write(text_out)
    # 原页面不写（上面的像素自证已证明它们没变），只写新页。
    for pname, canvas, _ in new_page_outputs:
        if not _save_image(canvas, root / pname):
            res['skip'] = f'FATAL {pname} 写出 0 字节'
            return res
    res['written'] = True
    res['backup'] = str(bak.name)
    return res


def main():
    flags = [a for a in sys.argv[1:] if a.startswith('--')]
    args = [a for a in sys.argv[1:] if not a.startswith('--') and not a.startswith('-')]
    only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else None
    dry = '--dry-run' in flags

    # 单目录还原：`<dir> --restore`（--all 的还原走下面的批量分支）
    if '--restore' in flags and args and '--all' not in flags:
        r0 = Path(args[0])
        n = restore_dir(r0)
        print(f'已从备份还原 {n} 个文件到 {r0}')
        return

    assets_base = None
    for i, a in enumerate(sys.argv[1:]):
        if a == '--assets' and i + 2 <= len(sys.argv[1:]):
            assets_base = Path(sys.argv[1:][i + 1])
        elif a.startswith('--assets='):
            assets_base = Path(a.split('=', 1)[1])
    ALIST = (assets_base / 'local/assistant') if assets_base else Path(__file__).resolve().parents[2] / 'public/assets/local/assistant'

    if '--all' in flags:
        targets = [d for d in sorted(ALIST.iterdir())
                   if d.is_dir() and d.name != '_backup_unrotate' and d.name != 'backdrop'
                   and any(d.glob('*.atlas'))]
        if '--restore' in flags:
            for d in targets:
                n = restore_dir(d)
                print(f'{d.name}: 还原 {n} 个')
            return
        print(f'批量模式：{len(targets)} 个目录')
        ok = bad = skip = 0
        for d in targets:
            r = process_dir(d, dry=dry)
            if r.get('skip') == 'already clean':
                skip += 1
                print(f"  --   {r['dir']:38s} 已干净")
            elif r.get('written') or (dry and not r.get('skip')):
                ok += 1
                tag = 'DRY' if dry else 'OK '
                print(f"  {tag}  {r['dir']:38s} rot={r['rot']:3d}  {r.get('page','')}  "                      f"patched={r.get('patched')}  pixels_intact={r.get('pixels_intact')}")
            else:
                bad += 1
                print(f"  FAIL {r['dir']:38s} {r.get('skip')}")
        print(f'\n汇总：写出 {ok} / 已是干净 {skip} / 失败 {bad}')
        return

    if not args:
        sys.exit(__doc__)
    r = process_dir(Path(args[0]), only=only, dry=dry, verify='--verify' in flags)
    for k, v in r.items():
        print(f'  {k}: {v}')


if __name__ == '__main__':
    main()
