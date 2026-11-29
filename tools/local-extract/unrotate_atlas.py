#!/usr/bin/env python3
"""把 Spine atlas 里 `rotate: true` 的区域在页面图上重排成正向，并把标志位改回 false。

## 为什么需要这个

atlas 的 `rotate: true` 表示该区域在页面 PNG 里被旋转了 90°（顺时针存、逆时针取，Spine 约定）。
pixi-spine 4.0.6 对**旋转区域的 mesh 附件**在顶点尺寸与 UV 分之间对不上：
  region.width/height 是正向 (w, h)，而 texture.frame 是旋转后的 (h, w)。
接近正方形的附件交换后差异很小、看不出来；**细长附件才露馅** ——
char_1041_angel2 的左腿 `Angel_L_Leg` (202x478) / `Angel_L_Calf` (125x419) 就是这样被拉成细柱的。

## 做法

不改渲染代码，只改数据：把每个 rotate 区域从页面里按旋转矩形抠出来、逆时针转回去，
写到页面的新位置，`xy` 更新为新位置，`size` 保持正向值，`rotate` 置 false。
这样 pixi 走的就是它一直正常处理的「非旋转」分支。

## 用法

  python tools/local-extract/unrotate_atlas.py <dir> [--only NAME] [--dry-run]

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


def restore_dir(root):
    """从 _backup_unrotate/ 还原 .atlas 与页面图。返回还原的文件数。"""
    import shutil
    b = root / '_backup_unrotate'
    if not b.is_dir():
        return 0
    n = 0
    for f in b.iterdir():
        if f.is_file():
            shutil.copy2(f, root / f.name)
            n += 1
    return n


def process_dir(root, only=None, dry=False, verify=False):
    """处理单个助理目录。返回 dict（供批量模式汇总）。"""
    atlas_path = next(iter(sorted(root.glob('*.atlas'))), None)
    if not atlas_path:
        return {'dir': root.name, 'skip': 'no .atlas'}
    text = atlas_path.read_text(encoding='utf-8')
    lines = text.splitlines()
    pages, regions = parse_atlas(text)
    rot = [r for r in regions if r['kv'].get('rotate') == 'true']
    res = {'dir': root.name, 'pages': len(pages), 'regions': len(regions), 'rot': len(rot)}

    if only:
        rot = [r for r in rot if r['name'] == only]
        res['only'] = only
        if not rot:
            res['skip'] = 'no such region'
            return res
    if not rot:
        res['skip'] = 'already clean'
        return res

    # 载入页面
    images = {}
    for r in rot:
        page = r['page']
        if page not in images:
            p = root / page
            if not p.exists():
                res['skip'] = f'missing page {page}'
                return res
            images[page] = Image.open(p).convert('RGBA')

    # 抠图转正
    patches = []
    for r in rot:
        kv = r['kv']
        x, y = [int(v) for v in kv['xy'].split(',')]
        w, h = [int(v) for v in kv['size'].split(',')]
        img = images[r['page']]
        box = (x, y, x + h, y + w)          # 旋转后页内占的是 (h, w)
        if box[2] > img.width or box[3] > img.height:
            res.setdefault('skipped', []).append(f'{r["name"]}: 越界')
            continue
        crop = img.crop(box)
        upright = crop.rotate(-90, expand=True)   # 逆时针转回正向 ⇒ (w, h)
        if upright.size != (w, h):
            res.setdefault('skipped', []).append(f'{r["name"]}: 转正 {upright.size} != {(w, h)}')
            continue
        patches.append({'r': r, 'upright': upright, 'w': w, 'h': h, 'oldBox': box})
    res['patched'] = len(patches)
    if dry or not patches:
        return res

    # ── 排布：页面加高，原图整体保留，转正区域追加到下方 ──
    # （不能原地复用：atlas 紧密打包，碎片放不下大块；不能新建空白：会丢未处理区域的像素）
    patches.sort(key=lambda p: -(p['w'] * p['h']))
    page_w = images[patches[0]['r']['page']].width
    page_h = images[patches[0]['r']['page']].height
    cx, need_h, shelf_h = 2, 0, 0
    for pt in patches:
        if cx + pt['w'] + 2 > page_w:
            cx = 2
            need_h += shelf_h + 2
            shelf_h = 0
        pt['newX'], pt['newY'] = cx, page_h + need_h
        cx += pt['w'] + 2
        shelf_h = max(shelf_h, pt['h'])
    total_h = page_h + need_h + shelf_h + 2

    canvas = Image.new('RGBA', (page_w, total_h), (0, 0, 0, 0))
    canvas.paste(images[patches[0]['r']['page']], (0, 0))   # ★ 原图原样保留
    for pt in patches:
        canvas.paste(pt['upright'], (pt['newX'], pt['newY']))
    res['page'] = f'{page_w}x{page_h} -> {page_w}x{total_h}'

    # 重写 atlas
    new_lines = list(lines)
    for pt in patches:
        r = pt['r']
        blk = new_lines[r['start']:r['end']]
        out = [blk[0]]
        for ln in blk[1:]:
            m = KV_RE.match(ln)
            if not m:
                out.append(ln)
                continue
            k = m.group(1)
            if k == 'rotate':
                out.append('  rotate: false')
            elif k == 'xy':
                out.append(f'  xy: {pt["newX"]}, {pt["newY"]}')
            else:
                out.append(ln)
        new_lines[r['start']:r['end']] = out
    # 页面的 size 行也要改（顶格那个）
    for n2, ln2 in enumerate(new_lines):
        m2 = KV_ANY_RE.match(ln2)
        if m2 and m2.group(1) == 'size' and not ln2.startswith((' ', '\t')):
            new_lines[n2] = f'size: {canvas.width}, {canvas.height}'
            break

    # ── 自检（--verify 时强制，默认也做轻量检查）──
    import numpy as np
    orig = np.array(images[patches[0]['r']['page']])
    top = np.array(canvas)[:page_h, :page_w, :]
    identical = bool((top == orig).all())
    res['pixels_intact'] = identical
    if not identical:
        res['skip'] = 'FATAL 原图上半部分不一致，未写盘'
        return res

    # 写盘（先备份）
    bak = ensure_backup(root, atlas_path, list(images.keys()))
    # ★ CRLF 陷阱（踩过两次，写清楚）：`splitlines()` 已经把行尾的 \r 吃掉了。
    #   ① 若用 `'\r\n'.join(...)` 拼 —— 会得到 `\r\r\n`（双回车），
    #      pixi 的 atlas 解析器认不出页面行 ⇒ "Something went terribly wrong loading
    #      a spine .atlas file"，整个立绘加载失败。
    #   ② 若用 `'\n'.join(...)` 拼 —— 行尾变纯 LF，多数解析器能吃，但与原件风格不一致。
    #   正确做法：按原件是否 CRLF 决定，这里统一输出 CRLF（原件就是 CRLF）。
    text_out = '\r\n'.join(new_lines) + '\r\n'
    with open(atlas_path, 'w', encoding='utf-8', newline='') as fh:
        fh.write(text_out)
    for page, img in images.items():
        canvas.save(root / page)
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

    ALIST = Path(__file__).resolve().parents[2] / 'public/assets/local/assistant'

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
            if r.get('written'):
                ok += 1
                print(f"  OK   {r['dir']:38s} rot={r['rot']:3d}  {r.get('page','')}  pixels_intact={r.get('pixels_intact')}")
            elif r.get('skip') in ('already clean',):
                skip += 1
                print(f"  --   {r['dir']:38s} 已干净")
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
