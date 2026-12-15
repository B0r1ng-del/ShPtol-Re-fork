// 2026-12-15 需求：隐藏干员一侧（受击者 side === 'ally'）的伤害飘字；干员造成的普通伤害飘字橙黄、暴击红。
// 这里钉三层的配色与过滤边界：样式常量（Pixi 烘焙字体源）→ FxNumbers/simfx 调用 → DOM 回退 fallbackFloat。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi, fakeViewCtx } from '../render/fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { DMG_PALETTE, DMG_STYLE, OFFICIAL_DMG_STYLE, HIT_TINT } from '../../public/js/render/style.js';
import { fallbackFloat } from '../../public/js/ui/fallbackField.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let fake, FX;
before(async () => {
  fake = installFakePixi();
  FX = await import('../../public/js/render/fx.js');
});
after(() => fake?.restore());

const cam = presetCamera('normal', { width: 1600, height: 900 });
const unit = (id, side) => ({ id, x: 4, y: 9, z: 0, hover: 0, _headTiles: 1.2, alive: true, destroyed: false, maxHp: 3000, info: { defId: 'x', side }, onHit() {} });
const makeFx = (views, settings) => new FX.FxSystem({
  ...fakeViewCtx(fake.P), settings, cam: () => cam, heightAt: () => 0, timeScale: () => 2,
  loadLevel: () => 0, subProfOf: () => null, view: (id) => views.find((v) => v.id === id) || null,
  screenSize: () => ({ width: 1600, height: 900 }), fieldTop: () => 120,
});

test('palette: normal damage is orange-yellow #ffb020, crit is red #ff2020, heal/miss untouched', () => {
  assert.deepEqual({ ...DMG_PALETTE }, { normal: '#ffb020', crit: '#ff2020' });
  for (const k of ['phys', 'arts', 'true', 'elem']) {
    assert.equal(OFFICIAL_DMG_STYLE[k].fill, DMG_PALETTE.normal, `official ${k} is orange-yellow`);
    assert.equal(DMG_STYLE[k].fill.at(-1), DMG_PALETTE.normal, `web ${k} gradient ends in orange-yellow`);
    assert.equal(DMG_STYLE[k].font, `sp-dmg-${k}`, 'font name unchanged (font pool untouched)');
    assert.equal(OFFICIAL_DMG_STYLE[k].font, `sp-off-dmg-${k}`, 'official font name unchanged');
  }
  assert.equal(OFFICIAL_DMG_STYLE.crit.fill, '#ff2020');
  assert.equal(DMG_STYLE.crit.fill.at(-1), '#ff2020');
  assert.equal(OFFICIAL_DMG_STYLE.heal.fill, '#00ff95');
  assert.equal(OFFICIAL_DMG_STYLE.miss.fill, '#ffa500');
  assert.deepEqual(DMG_STYLE.heal.fill, ['#eafff0', '#62f08a']);
  assert.deepEqual(DMG_STYLE.miss.fill, ['#ffe0a8', '#ff9000']);
  // 受击闪粒/斩击是另一套颜色，本轮不改
  assert.deepEqual({ ...HIT_TINT }, { phys: 0xffd9a0, arts: 0xc77dff, true: 0xffffff, heal: 0x62f08a, elem: 0xff7b3a });
});

test('fonts.js bakes fills from the style tables and numbers.js draws with the style key, not a hard-coded colour', () => {
  const fonts = read('public/js/render/fx/fonts.js');
  assert.match(fonts, /OFFICIAL_DMG_STYLE/);
  assert.match(fonts, /DMG_STYLE/);
  assert.match(fonts, /fill:\s*st\.fill|fill:\s*[a-zA-Z]+\.fill|fill\b/, 'font builder reads fill from the table');
  // 无私有硬编码颜色：两张样式表之外不应再有渲染飘字用的 #ff3a00/#ffd7a8 等
  for (const stale of ['#ff3a00', '#ffd7a8', '#d59cff', '#ff7b3a', '#ffb35c']) {
    assert.ok(!fonts.includes(stale), `fonts.js no stale colour ${stale}`);
  }
  const nums = read('public/js/render/fx/numbers.js');
  assert.match(nums, /view\.info\?\.side === 'ally'\) return;/, 'damage() short-circuits ally-side digits');
  assert.ok(nums.indexOf("side === 'ally') return;") > nums.indexOf('view.onHit?.()'), 'sparks + onHit happen before the ally-side return');
  assert.ok(nums.indexOf("side === 'ally') return;") < nums.indexOf('officialDamageNumbers'), 'the ally gate precedes every number path (web/official/off-by-crit)');
});

test('official HUD gives orange-yellow for normal hits and pure red for crits, both rendered via the baked fonts', () => {
  const enemy = unit(31, 'enemy');
  const settings = { quality: 'high', damageNumbers: true, officialDamageNumbers: false, battleHudStyle: 'official' };
  const fx = makeFx([enemy], settings);
  fx.damage(enemy, 88, 'phys');
  fx.damage(enemy, 31, 'arts');
  fx.damage(enemy, 21, 'burn');
  fx.damage(enemy, 500, 'phys', null, 'r');
  assert.deepEqual(fx.nums.map((n) => n.style), ['phys', 'arts', 'elem', 'crit']);
  assert.deepEqual(fx.nums.map((n) => n.text.text), ['88', '31', '21', '500']);
  assert.ok(fx.nums.every((n) => n.official === true));
});

test('ally-side views never produce digits in any HUD mode while enemy-side views do; MISS follows the same side rule', () => {
  const ally = unit(41, 'ally');
  const enemy = unit(42, 'enemy');
  for (const mode of [{ damageNumbers: true }, { damageNumbers: true, battleHudStyle: 'official' }, { damageNumbers: true, officialDamageNumbers: true }]) {
    const settings = { quality: 'high', ...mode };
    const fx = makeFx([ally, enemy], settings);
    fx.damage(ally, 100, 'phys');
    fx.damage(ally, 0, 'phys', null, 'r');
    fx.simFx('dodge', ally.x, ally.y, { id: ally.id, num: 'm' });
    assert.equal(fx.nums.length, 0, `${JSON.stringify(mode)}: no ally-side numbers or MISS`);
    fx.heal(ally, 30);
    if (!settings.officialDamageNumbers) assert.ok(fx.nums.some((n) => n.style === 'heal'), 'ally-side heal stays visible');
    for (const n of fx.nums.splice(0)) fx._releaseNum(n);
    fx.damage(enemy, 100, 'phys');
    fx.damage(enemy, 200, 'phys', null, 'r');
    fx.simFx('dodge', enemy.x, enemy.y, { id: enemy.id, num: 'm' });
    const styles = fx.nums.map((n) => n.style);
    if (settings.officialDamageNumbers) {
      // crit-only 模式：官方暴击 + 黄色 MISS 仍显示（既有规则），普通伤害不显示；干员侧 MISS 已被上面拦掉。
      assert.deepEqual(styles, ['crit', 'miss'], 'crit-only mode: enemy crit + MISS show, normal does not');
    } else if (settings.battleHudStyle === 'official') {
      assert.deepEqual(styles, ['phys', 'crit', 'miss'], 'official Plan A: enemy normal/crit/MISS all render');
    } else {
      // 网页 HUD 原本不区分暴击：damage() 只传伤害类型，同类型命中合并累计（100+200=300），暴击标记不产生 crit 样式。
      assert.deepEqual(styles, ['phys'], 'web mode: enemy hits merge per damage type (crit mark is not a separate style there)');
      assert.equal(fx.nums[0].value, 300);
    }
  }
});

test('fallbackFloat keeps its old two-argument behaviour and adds ally-side hiding via sideOf', () => {
  const ally = (id) => (id === 1 ? 'ally' : id === 2 ? 'enemy' : undefined);
  const off = { damageNumbers: true };
  // 不传 sideOf：与历史行为逐字一致
  assert.deepEqual(fallbackFloat(['dmg', 1, 40, 'phys'], off), { id: 1, text: '40', type: 'phys' });
  // 传 sideOf：ally 的伤害与 MISS 都返回 null，heal 保留
  assert.equal(fallbackFloat(['dmg', 1, 40, 'phys'], off, ally), null);
  assert.equal(fallbackFloat(['heal', 1, 12], off, ally)?.type, 'heal', 'ally heal stays');
  assert.deepEqual(fallbackFloat(['dmg', 2, 40, 'phys'], off, ally), { id: 2, text: '40', type: 'phys' }, 'enemy damage stays');
  // side 未知（undefined）时不隐藏，避免误伤旧数据/未 spawn 单位
  assert.deepEqual(fallbackFloat(['dmg', 3, 40, 'phys'], off, ally), { id: 3, text: '40', type: 'phys' });
  // 官方 HUD 两分支
  const official = { damageNumbers: true, battleHudStyle: 'official' };
  assert.equal(fallbackFloat(['dmg', 1, 40, 'phys', 'r'], official, ally), null, 'official: ally crit hidden');
  assert.equal(fallbackFloat(['dmg', 1, 88, 'arts'], official, ally), null, 'official: ally normal hidden');
  assert.deepEqual(fallbackFloat(['dmg', 2, 40, 'phys', 'r'], official, ally), { id: 2, text: '40', type: 'crit' }, 'official: enemy crit kept');
  // 纯暴击模式
  const critOnly = { damageNumbers: true, officialDamageNumbers: true };
  assert.equal(fallbackFloat(['dmg', 1, 40, 'phys', 'r'], critOnly, ally), null);
  assert.deepEqual(fallbackFloat(['dmg', 2, 40, 'phys', 'r'], critOnly, ally), { id: 2, text: '40', type: 'crit' });
  // MISS 两个模式分支
  for (const s of [official, critOnly]) {
    assert.equal(fallbackFloat(['fx', 'dodge', 1, 2, { id: 1, num: 'm' }], s, ally), null, `${JSON.stringify(s)} ally MISS hidden`);
    assert.equal(fallbackFloat(['fx', 'dodge', 1, 2, { id: 2, num: 'm' }], s, ally)?.type, 'miss', 'enemy MISS kept');
  }
  // 关掉数字时本来就返回 null
  assert.equal(fallbackFloat(['dmg', 2, 40, 'phys'], { damageNumbers: false }, ally), null);
});

test('CSS: ready button sits +20px right, shopbar tools shift -10px, fallback float colours match the palette', () => {
  const game = read('public/css/screens/game.css');
  const ready = game.match(/\.readybtn \{([^}]*)\}/);
  assert.ok(ready, '.readybtn rule exists');
  assert.match(ready[1], /translate:\s*65px 0;/, 'ready button moves from 45px to 65px (+20px)');
  assert.match(ready[1], /width:\s*3\.27rem;\s*height:\s*1\.13rem;/, 'size box untouched (NativePrepReady gauge)');
  assert.doesNotMatch(game, /\.readybtn[^}]*translate:\s*45px/, 'no stale 45px override');

  const shop = read('public/css/screens/game-shop.css');
  // 用 transform 而不是 translate：battle-shop.css 的 `.gm .shopbar .shopbar__tools{translate:0 0}`（展开过渡）与
  // reduced-motion 分支的 `translate:none!important` 会压掉 translate 写法；tools 上没有别的 transform 规则。
  assert.match(shop, /\.gm \.shopbar \.shopbar__tools \{ transform: translateY\(-10px\); \}/, 'shopbar tools move up 10px as a group');
  // 不插包装层、不改 pointer-events 不变量
  assert.ok(!shop.includes('shopbar__tools-hit'), 'no wrapper layer (would collapse battle-shop grid)');
  assert.doesNotMatch(shop.match(/\.shopbar__tools \{[^}]*\}/)[0], /pointer-events:\s*auto/, 'tools keep pointer-events none from base rule');

  // fallback DOM float colours: normal damage orange-yellow, crit red, heal/miss unchanged
  for (const sel of ['.ff-float--phys', '.ff-float--arts', '.ff-float--true']) {
    const m = game.match(new RegExp('\\n' + sel.replace('.', '\\.') + ' \\{ color: (#[0-9a-fA-F]+); \\}'));
    assert.ok(m, `${sel} base rule exists`);
    assert.equal(m[1].toLowerCase(), '#ffb020', `${sel} is orange-yellow`);
    const off = game.match(new RegExp('\\.ff\\.is-official-hud ' + sel.replace('.', '\\.') + ' \\{ color: (#[0-9a-fA-F]+); \\}'));
    assert.ok(off, `${sel} official rule exists`);
    assert.equal(off[1].toLowerCase(), '#ffb020', `${sel} official is orange-yellow`);
  }
  assert.equal(game.match(/\n\.ff-float--crit \{ color: (#[0-9a-fA-F]+); \}/)[1].toLowerCase(), '#ff2020');
  assert.equal(game.match(/\n\.ff\.is-official-hud \.ff-float--crit \{ color: (#[0-9a-fA-F]+);/)[1].toLowerCase(), '#ff2020');
  assert.match(game, /\n\.ff-float--heal \{ color: #6dff9c; \}/, 'heal base untouched');
  assert.match(game, /\n\.ff-float--miss \{ color: #ff9000; \}/, 'miss base untouched');
  assert.match(game, /\.ff\.is-official-hud \.ff-float--heal \{ color: #00ff95; \}/, 'official heal untouched');
  assert.match(game, /\.ff\.is-official-hud \.ff-float--miss \{ color: #ffa500; \}/, 'official miss untouched');
});