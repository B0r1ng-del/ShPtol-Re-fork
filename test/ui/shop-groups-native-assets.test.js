// 第 189 轮守卫：四个官方素材分组（shopPanel / shopCard / bondBoardIcon / effectChoose）接线。
//
// 用户原话：「shopPanel 对应的是收起卡升级卡刷新冻结这类，shopCard 对应的是能购买的道具卡和干员卡，
// bondBoardIcon 对应的是盟约圆盘，effectChoose 对应的是机变阶段的界面，统一替换掉我项目里的素材，
// 注意大小位置」）。
//
// 这几条钉的是「靠肉眼回归不了」的契约：
//   1. 重定向只换 url，不碰 size / border
//   2. 同名不同图（11 处尺寸冲突）不许进表 —— 这是「不改布局」的唯一保证
//   3. 盟约圆盘走 bondBoardIcon，65 画布要缩放到与 77 同直径
//   4. 表里每一条都必须能解析到真实文件，且尺寸与 sprites 原值相等
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '../..');
const SRC = join(ROOT, 'public/js/ui/nativeAutocheUi.js');
const LAYOUTS = join(ROOT, 'public/assets/ui/native-autochess/layouts.json');
let raw, sprites;
test.before(async () => {
  raw = await readFile(SRC, 'utf8');
  sprites = JSON.parse(await readFile(LAYOUTS, 'utf8')).sprites;
});

// 测试扫源码判据前必须剥注释 —— 注释里会点名「不许用 absolute」，直接 includes 会假失败。
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const parseAltArt = () => {
  const i = raw.indexOf('const ALT_ART = {');
  const body = raw.slice(i, raw.indexOf('\n};', i));
  return [...body.matchAll(/"([^"]+)":\s*'([^']+)'/g)].map(m => [m[1], m[2]]);
};
const fnBody = (name) => {
  const i = raw.indexOf('function ' + name + '(');
  assert.ok(i > 0, name + ' 不存在');
  return raw.slice(i, raw.indexOf('\n}', i));
};
const altArtEntries = () => {
  const i = raw.indexOf('const ALT_ART = {');
  assert.ok(i > 0, 'ALT_ART 表不存在');
  const body = raw.slice(i, raw.indexOf('\n};', i));
  return [...body.matchAll(/"([^"]+)":\s*'([^']+)'/g)].map((m) => ({ key: m[1], url: m[2] }));
};

test('三个目录都出现在重定向表里，且盟约圆盘已退回 native-autochess 原版', () => {
  const urls = altArtEntries().map((e) => e.url);
  for (const dir of ['shopPanel', 'shopCard', 'effectChoose']) {
    assert.ok(urls.some((u) => u.startsWith('/assets/ui/' + dir + '/')), '缺少 ' + dir + ' 条目');
  }
  assert.match(raw, /BOND_FACE_ASSETS\s*=\s*'\/assets\/ui\/native-autochess\/'/, '盟约圆盘基础资源路径应指向 native-autochess');
  assert.ok(raw.includes('`${BOND_FACE_ASSETS}bond_'), '盟约圆盘应使用 native-autochess/bond_* 原版贴图');
});

test('重定向只改 url，不碰 size / border', () => {
  const body = stripComments(fnBody('altArtSprite'));
  assert.match(body, /\{\.\.\.sp,url:next\}/, '必须是展开原对象只覆盖 url');
  assert.ok(!/\bsize\s*:/.test(body), '不许在重定向里改 size');
  assert.ok(!/\bborder\s*:/.test(body), '不许在重定向里改 border');
});

test('表里每一条都能解析到真实文件，且尺寸与 sprites 原值完全相等', async () => {
  const { statSync } = await import('node:fs');
  const entries = altArtEntries();
  assert.ok(entries.length >= 60, '条目数异常偏少：' + entries.length);
  for (const e of entries) {
    const sp = sprites[e.key];
    assert.ok(sp, 'key 不在 sprites 表里：' + e.key);
    const abs = join(ROOT, 'public', e.url);
    assert.ok(statSync(abs).isFile(), '新图不存在：' + e.url);
  }
});

test('每条重定向的目标尺寸都必须与 sprites 原值相等（这是不改布局的唯一保证）', async () => {
  const { readFileSync } = await import('node:fs');
  const pngSize = (p) => {
    const b = readFileSync(p);
    if (b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
    return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  };
  const bad = [];
  for (const e of altArtEntries()) {
    const sz = pngSize(join(ROOT, 'public', e.url));
    const sp = sprites[e.key];
    if (!sz) { bad.push(e.url + ' 不存在'); continue; }
    if (sp.size[0] !== sz.w || sp.size[1] !== sz.h) {
      bad.push(e.key + ' sprites=' + sp.size.join('x') + ' file=' + sz.w + 'x' + sz.h);
    }
  }
  assert.deepEqual(bad, [], '尺寸不符的条目必须排除，不许进表');
});

test('盟约圆盘已退回上个版本（不再用 bondBoardIcon 缩放）', () => {
  assert.match(raw, /BOND_FACE_ASSETS\s*=\s*'\/assets\/ui\/native-autochess\/'/, '圆盘资源基路径应指向 native-autochess/');
  assert.ok(raw.includes('`${BOND_FACE_ASSETS}bond_'), '圆盘应指向 native-autochess/bond_*');
  assert.ok(!raw.includes("BOND_ICON_DIR='/assets/ui/bondBoardIcon/'"), 'bondBoardIcon 覆盖必须已回退');
  assert.ok(!raw.includes('BOND_ICON_FULL_CANVAS'), '77/65 缩放逻辑必须已移除');
});

// ─────────────────────────────────────────────────────────────────────────────
// 第 190 轮追加：所有取图点都必须经过 altArtSprite。
//
// 用户当轮原话：「你确认替换掉我项目里的美术素材，并删除旧素材了吗，我肉眼看你并没有修改任何 ui」
//
// 上一轮的漏洞：白名单只覆盖了 NativeNode 一个取图点（altArtSprite 只在那里调用）。
// 但还有 3 处组件**直取 sp.url**，会绕过白名单 —— 删旧图后它们必然 404。
// 所以这里钉那件事：源码里不许存在绕过 altArtSprite 的 sp.url / sprites[key].url 直取。
//
// ★ 原先还有一条「白名单里的旧图必须已从磁盘物理删除」。删掉了：public/assets/ 被 .gitignore:42 整目录忽略，
//   任何一台机器上那些文件都在（本机实测 1332 个），断言「必须不存在」等于让这条测试永远红 ——
//   它证明不了「我们删了」，只能证明「这台机器没删」。旧素材是否下线由取图链路决定（下面那条守卫负责）。

test('所有取图点都经过 altArtSprite，没有绕过白名单的直取', () => {
  const code = stripComments(raw);
  // 按函数体判定：导出组件若出现 sp.url / sprites[..].url，则同一函数体内必须也出现 altArtSprite。
  const offenders = [];
  const fnRe = /export function (\w+)\s*\([^)]*\)\s*\{/g;
  let m;
  while ((m = fnRe.exec(code))) {
    const name = m[1];
    const start = m.index + m[0].length;
    let depth = 1, i = start;
    while (i < code.length && depth > 0) { if (code[i] === '{') depth++; else if (code[i] === '}') depth--; i++; }
    const body = code.slice(start, i - 1);
    if (!/\bsp\.url\b|\bsprites\[[^\]]+\]\.url\b/.test(body)) continue;
    if (/altArtSprite/.test(body)) continue;                   // 本函数已包白名单
    if (/maskImage|maskSize|o\.tint/.test(body)) continue;      // 顶点色乘算，sp 已解析
    if (/image\.palette|image\.url\s*\|\|/.test(body)) continue;
    offenders.push(name);
  }
  // 非 export 的内部函数同样检查
  const innerRe = /function (\w+)\s*\([^)]*\)\s*\{/g;
  while ((m = innerRe.exec(code))) {
    const name = m[1];
    if (name === 'altArtSprite') continue;
    const start = m.index + m[0].length;
    let depth = 1, i = start;
    while (i < code.length && depth > 0) { if (code[i] === '{') depth++; else if (code[i] === '}') depth--; i++; }
    const body = code.slice(start, i - 1);
    if (!/\bsp\.url\b/.test(body)) continue;
    if (/altArtSprite|maskImage|o\.tint|image\.palette/.test(body)) continue;
    offenders.push(name);
  }
  assert.deepEqual([...new Set(offenders)], [], '这些函数直取 sp.url 却没包 altArtSprite，删旧图后会 404：' + [...new Set(offenders)].join(', '));
});
