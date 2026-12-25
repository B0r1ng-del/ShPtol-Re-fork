import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { OFFICIAL_HUD, BATTLE_HUD_SPRITES, getBattleHudTextures, createNineSlice, createRadial360Ring, updateRadial360Ring, RADIAL_SEGMENTS } from '../../public/js/render/battleHudAssets.js';
import { UnitView, DeviceView } from '../../public/js/render/units.js';
import { FxSystem } from '../../public/js/render/fx.js';
import { DEFAULT_SETTINGS, BATTLE_HUD_STYLES, sanitizeSettings } from '../../public/js/ui/gameLogic/settings.js';
import { buildDiagnostics } from '../../public/js/diag.js';
import { fallbackFloat } from '../../public/js/ui/fallbackField.js';
import { UF } from '../../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HUD_DIR = path.join(ROOT, 'public/assets/ui/battleHud');

function makeCam(tilePx = 157.2) {
  return {
    version: 1,
    tilt: 30,
    project(x, y, z, out = {}) {
      out.x = 500 + x * tilePx;
      out.y = 400 + y * tilePx * 0.8 - z * tilePx * 0.5;
      out.s = tilePx;
      out.depth = y;
      return out;
    },
    depthOf(_x, y) { return y; },
    scaleAt() { return tilePx; },
  };
}

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path.basename(filePath)} must be valid PNG`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

test('battleHudStyle defaults to official, sanitizes cleanly, and has 4-language i18n translations', () => {
  assert.deepEqual(BATTLE_HUD_STYLES, ['web', 'official']);
  assert.equal(DEFAULT_SETTINGS.battleHudStyle, 'official');
  assert.equal(sanitizeSettings({}).battleHudStyle, 'official');
  assert.equal(sanitizeSettings({ battleHudStyle: 'web' }).battleHudStyle, 'web');
  assert.equal(sanitizeSettings({ battleHudStyle: 'invalid' }).battleHudStyle, 'official');

  const diagOff = buildDiagnostics({ settings: { quality: 'high', damageNumbers: true, battleHudStyle: 'official' } });
  assert.ok(!diagOff.includes('battle hud web'));
  const diagWeb = buildDiagnostics({ settings: { quality: 'high', damageNumbers: true, battleHudStyle: 'web' } });
  assert.ok(diagWeb.includes('battle hud web'));

  const keys = [
    '战斗 HUD 样式',
    '网页版样式',
    '原版样式',
    '切换战斗中血条、技能条、损伤圆环与伤害数字的显示风格；默认使用原版样式，可随时切换并立即生效。',
  ];
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, `public/i18n/${lang}.json`), 'utf8'));
    for (const k of keys) {
      assert.ok(typeof json[k] === 'string' && json[k].length > 0, `${lang}.json missing translation for ${k}`);
    }
  }
});

test('all 19 battle HUD sprites are extracted and slider_ep_color_enemy is restored to 51x51', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(HUD_DIR, 'manifest.json'), 'utf8'));
  assert.equal(manifest.count, 19);
  for (const name of BATTLE_HUD_SPRITES) {
    const p = path.join(HUD_DIR, `${name}.png`);
    assert.ok(fs.existsSync(p), `Missing extracted PNG: ${name}.png`);
    const sz = readPngSize(p);
    assert.deepEqual(sz, { w: manifest.sprites[name].width, h: manifest.sprites[name].height }, `${name}.png size mismatch`);
  }
  assert.deepEqual(readPngSize(path.join(HUD_DIR, 'slider_ep_color_enemy.png')), { w: 51, h: 51 });
  assert.deepEqual(readPngSize(path.join(HUD_DIR, 'sprite_bg.png')), { w: 157, h: 22 });
});

test('Radial360 is a preallocated subdivided ring band that sweeps clockwise from 12 oclock', () => {
  const { P, restore } = installFakePixi();
  try {
    const assets = getBattleHudTextures(P);
    for (const name of BATTLE_HUD_SPRITES) assert.ok(assets.tex[name], `Missing fallback tex ${name}`);

    const slice = createNineSlice(P, assets.tex.sprite_bg, 4, 5, 4, 5);
    assert.equal(slice.leftWidth, 4);
    assert.equal(slice.anchor, undefined);

    const ring = createRadial360Ring(P, assets.tex.slider_ep_fill, 28);
    assert.ok(ring._radial && ring._radial.vertices.length === (RADIAL_SEGMENTS + 1) * 4);
    const vBuf = ring.geometry.getBuffer('aVertexPosition').data;
    const uBuf = ring.geometry.getBuffer('aTextureCoord').data;
    const iBuf = ring.geometry.getIndex().data;
    assert.equal(iBuf.length, RADIAL_SEGMENTS * 6);
    const vRef = vBuf, iRef = iBuf;

    // station 0 sits at 12 o'clock: inner vertex first, outer vertex second (ring thick ~0.6R by default)
    const station = (i) => ({ ix: vBuf[i * 4], iy: vBuf[i * 4 + 1], ox: vBuf[i * 4 + 2], oy: vBuf[i * 4 + 3] });
    let s0 = station(0);
    assert.ok(Math.abs(s0.ix) < 1e-6 && Math.abs(s0.iy + 14 * 0.6) < 1e-4, 'inner vertex starts at the top of the inner radius');
    assert.ok(Math.abs(s0.ox) < 1e-6 && Math.abs(s0.oy + 14) < 1e-4, 'outer vertex starts at the top');

    // zero fraction hides the band and zeroes every index
    updateRadial360Ring(ring, 0, 28);
    assert.equal(ring.visible, false);
    assert.ok(iBuf.every((v) => v === 0));

    // a quarter circle sweeps clockwise to 3 o'clock: angle grows, y goes +half at the last station
    updateRadial360Ring(ring, 0.25, 28);
    assert.equal(ring.visible, true);
    const last = station(RADIAL_SEGMENTS);
    assert.ok(Math.abs(last.ox - 14) < 1e-4 && Math.abs(last.oy) < 1e-4, 'last station lands at 3 oclock');
    assert.ok(Math.abs(last.ix - 14 * 0.6) < 1e-4 && Math.abs(last.iy) < 1e-4, 'inner vertex follows the same angle');
    const q = station(Math.round(RADIAL_SEGMENTS / 4));
    assert.ok(q.ox > 0 && q.oy > -14, 'an intermediate station is on the top-right quadrant');
    const qa = Math.round(RADIAL_SEGMENTS / 4) * 2 * Math.PI / RADIAL_SEGMENTS;
    assert.ok(Math.abs(q.ox - Math.sin(qa) * 14) < 1e-4 && Math.abs(q.oy + Math.cos(qa) * 14) < 1e-4, 'station lies on the unit circle at its own angle');
    // only the segments inside the quarter are drawn (non-degenerate); the rest are zeroed
    let drawn = 0;
    for (let s = 0; s < RADIAL_SEGMENTS; s++) { if (iBuf[s * 6] !== 0 || iBuf[s * 6 + 1] !== 0) drawn++; }
    assert.equal(drawn, Math.round(RADIAL_SEGMENTS / 4));
    assert.deepEqual(Array.from(iBuf.slice(0, 6)), [0, 1, 2, 1, 3, 2]);

    // full circle: every segment drawn, geometry order stable, buffers reused in place
    updateRadial360Ring(ring, 1, 28);
    for (let s = 0; s < RADIAL_SEGMENTS; s++) assert.ok(iBuf[s * 6] === s * 2 && iBuf[s * 6 + 2] === s * 2 + 2, `segment ${s} drawn clockwise`);
    const fin = station(RADIAL_SEGMENTS);
    assert.ok(Math.abs(fin.ox) < 1e-4 && Math.abs(fin.oy + 14) < 1e-4, 'full circle returns to 12 oclock');
    assert.equal(ring.geometry.getBuffer('aVertexPosition').data, vRef);
    assert.equal(ring.geometry.getIndex().data, iRef);

    // a partial final segment is still drawn (0.30 -> 17 of 56 segments, last one clamped)
    updateRadial360Ring(ring, 0.3, 28);
    let drawn30 = 0;
    for (let s = 0; s < RADIAL_SEGMENTS; s++) { if (iBuf[s * 6] !== 0 || iBuf[s * 6 + 1] !== 0) drawn30++; }
    assert.equal(drawn30, Math.ceil(0.3 * RADIAL_SEGMENTS));
    const end30 = station(drawn30);
    assert.ok(Math.abs(Math.atan2(end30.ox, -end30.oy) - 0.3 * Math.PI * 2) < 1e-4, 'last drawn station is clamped to the fractional angle');

    // innerRatio 0 (solid pie) collapses all inner vertices to the centre
    updateRadial360Ring(ring, 0.5, 28, undefined, 0);
    const solid = station(3);
    assert.ok(Math.abs(solid.ix) < 1e-9 && Math.abs(solid.iy) < 1e-9);
    assert.ok(Math.abs(uBuf[3 * 4] - 0.5) < 1e-9 && Math.abs(uBuf[3 * 4 + 1] - 0.5) < 1e-9, 'inner uv at texture centre');
    assert.ok(Math.abs(solid.ox - Math.sin(3 * 2 * Math.PI / RADIAL_SEGMENTS) * 14) < 1e-4, 'outer edge unaffected');
    // inner ratio participates in the cache key: switching back to 0.6 rebuilds inner vertices
    updateRadial360Ring(ring, 0.5, 28, undefined, 0.6);
    assert.ok(Math.abs(station(3).ix) > 1 || Math.abs(station(3).iy) > 1);

    // shrinking fraction (recovery) immediately hides segments past the new end
    updateRadial360Ring(ring, 1, 28);
    updateRadial360Ring(ring, 0.1, 28);
    let drawn10 = 0;
    for (let s = 0; s < RADIAL_SEGMENTS; s++) { if (iBuf[s * 6] !== 0 || iBuf[s * 6 + 1] !== 0) drawn10++; }
    assert.equal(drawn10, Math.ceil(0.1 * RADIAL_SEGMENTS));
  } finally {
    restore();
  }
});

test('UnitView official HUD lays out bars below feet, trails damage, renders EP rings, and live-switches to web', () => {
  const { P, restore } = installFakePixi();
  try {
    const cam = makeCam(157.2);
    const ctx = fakeViewCtx(P, {
      settings: { damageNumbers: true, officialDamageNumbers: false, battleHudStyle: 'official', ammoEnergyCount: false, quality: 'high' },
    });
    const assets = { ui: () => null, unitPicture: () => null };
    ctx.assets = assets;

    // 1. Operator with HP damage + shield + SP/ammo + EP gauge + status icon + tier chip
    const op = new UnitView(ctx, {
      id: 1, name: 'Exusiai', defId: 'char_103_angel', side: 'ally', x: 0, y: 0, maxHp: 1000, spMax: 30, tier: 4,
    });
    op.prep = false;
    op.sync({ x: 0, y: 0, hp: 1000, maxHp: 1000, sp: 10, spMax: 30, flags: UF.SHIELD, neg: 0.2, el: 'burn', elFill: 0.4, ammo: [4, 6] });
    op.onStatus('atk', true);
    op.update(0.016, cam, 1);

    const h = op._offHud;
    assert.ok(h && h.root.visible, 'official HUD container should be active');
    assert.equal(op.hpBg.visible, false);
    assert.equal(op.hpFill.visible, false);
    assert.equal(op._elBar?.root?.visible ?? false, false);
    assert.equal(h.hpTrack.visible, false, 'official HUD hides extra dark hpTrack');
    assert.equal(h.spTrack.visible, true, 'spTrack only shows for ammo magazines');

    // Bars sit below feet (`feetY + 54.5`), EP ring sits above HP (`feetY + 25.9`), SP sits directly below HP (0 gap)
    assert.ok(h.hpFill.y > op.screen.y, 'HP bar should sit below unit feet');
    assert.ok(Math.abs(h.hpFill.y - (op.screen.y + OFFICIAL_HUD.char.yOffset)) < 1);
    assert.ok(Math.abs((h.spFill.y - h.hpFill.y) - (h.hpFill.height + h.spFill.height) / 2) < 1e-4);
    assert.equal(h.bgShadow.tint, 0x000000);
    assert.equal(h.bgShadow.x + h.bgShadow.leftWidth, h.hpFill.x);
    assert.equal(h.bgShadow.width - h.bgShadow.leftWidth - h.bgShadow.rightWidth, h.hpFill.width);
    assert.equal(h.hpGhost.visible, true, 'full-width white slider_back underlays full-HP char bar');
    assert.equal(h.hpGhost.x, h.hpFill.x);
    assert.ok(Math.abs(h.hpGhost.width - OFFICIAL_HUD.char.width) < 1e-4);
    assert.equal(h.shieldFill.visible, true);
    assert.equal(h.negFill.visible, true);
    assert.equal(h.spFill.tint, OFFICIAL_HUD.bullet.fillColor);
    assert.equal(h.bulletCuts.filter((c) => c.visible).length, 5);
    assert.ok(op.chip.x < h.hpFill.x, 'tier chip should dock left of bars in official battle HUD');

    // Verify hpFill/negFill/shieldFill stay pure white texture while hpGhost/spFill sync sprite_white_slider_fill
    const prevWhiteTex = assets.tex ? null : getBattleHudTextures(P).tex.sprite_white_slider_fill;
    const hudTexEntry = getBattleHudTextures(P);
    const sentinelTex = new P.Texture(new P.BaseTexture({ width: 149, height: 7 }));
    const oldFillTex = hudTexEntry.tex.sprite_white_slider_fill;
    hudTexEntry.tex.sprite_white_slider_fill = sentinelTex;
    hudTexEntry.ver += 1;

    // Damage creates trailing ghost bar [0..g] while non-ammo SP hides spTrack
    op.sync({ x: 0, y: 0, hp: 600, maxHp: 1000, sp: 10, spMax: 30, el: 'burn', elFill: 0.65 });
    op.update(0.05, cam, 1.05);
    assert.equal(h.spTrack.visible, false, 'non-ammo SP hides dark spTrack');
    assert.equal(h.hpGhost.visible, true);
    assert.equal(h.hpGhost.x, h.hpFill.x);
    assert.ok(h.hpGhost.width > h.hpFill.width, 'char ghost bar covers full [0..g] behind [0..k] fill');
    assert.ok(Math.abs(h.hpFill.width - OFFICIAL_HUD.char.width * 0.6) < 1e-4);
    assert.equal(h.bgShadow.width - h.bgShadow.leftWidth - h.bgShadow.rightWidth, OFFICIAL_HUD.char.width);
    assert.notEqual(h.hpFill.texture, sentinelTex, 'hpFill keeps pure white texture');
    assert.notEqual(h.negFill.texture, sentinelTex, 'negFill keeps pure white texture');
    assert.notEqual(h.shieldFill.texture, sentinelTex, 'shieldFill keeps pure white texture');
    assert.equal(h.hpGhost.texture, sentinelTex, 'hpGhost uses sprite_white_slider_fill');
    assert.equal(h.spFill.texture, sentinelTex, 'spFill uses sprite_white_slider_fill');
    hudTexEntry.tex.sprite_white_slider_fill = oldFillTex;
    hudTexEntry.ver += 1;
    void prevWhiteTex;

    assert.equal(h.ep.root.visible, true);
    assert.equal(h.ep.ally.root.visible, true);
    assert.equal(h.ep.ally.hitSpread.visible, true);
    assert.equal(h.ep.ally.aura.visible, false, 'element-coloured outer halo is hidden (user request: no pale ring)');
    assert.equal(h.ep.ally.backRing.visible, false, 'ally element-tinted trailing band is hidden');
    assert.equal(h.ep.ally.mainRing.visible, true, 'warm-white main arc stays');
    assert.equal(h.ep.ally.epIcon.visible, true, 'element icon stays');
    assert.ok(h.ep.ally.root.parent.y < h.hpFill.y, 'EP ring stays between feet and HP bar');

    // Live switch to 'web' and back to 'official'
    ctx.settings.battleHudStyle = 'web';
    op.update(0.016, cam, 1.1);
    assert.equal(h.root.visible, false);
    assert.equal(op.hpBg.visible, true);
    assert.equal(op.hpFill.visible, true);
    assert.equal(op._elBar.root.visible, true);

    ctx.settings.battleHudStyle = 'official';
    op.update(0.016, cam, 1.2);
    assert.equal(h.root.visible, true);
    assert.equal(op.hpBg.visible, false);

    // 2. Boss enemy with trailing ghost (appendBackToEnd) & boss badge
    const boss = new UnitView(ctx, {
      id: 2, name: 'Boss', defId: 'enemy_1504_cqbw', side: 'enemy', boss: true, x: 2, y: 0, maxHp: 10000,
    });
    boss.prep = false;
    // Observe the boss in an accumulating gauge first: a gauge that is ALREADY cooling on its very first
    // observed frame is a baseline (join mid-recovery), never a fresh burst edge. Only false→true cooling bursts.
    boss.sync({ x: 2, y: 0, hp: 10000, maxHp: 10000, el: 'necrosis', elFill: 1, elUntil: 0, elDur: 2 });
    boss.gameT = 4;
    boss.update(0.016, cam, 1);
    assert.equal(boss._offHud.hpGhost.visible, false, 'full-HP boss keeps appendBackToEnd ghost hidden');
    assert.equal(boss._offHud.ep.enemy.breakSpread.visible, false, 'no burst before cooling starts');
    boss.sync({ x: 2, y: 0, hp: 7000, maxHp: 10000, el: 'necrosis', elFill: 1, elUntil: 5, elDur: 2 });
    boss.update(0.05, cam, 1.05);
    assert.equal(boss._offHud.bossIcon.visible, true);
    assert.equal(boss._offHud.hpFill.tint, OFFICIAL_HUD.boss.hpColor);
    assert.equal(boss._offHud.hpGhost.visible, true);
    assert.ok(boss._offHud.hpGhost.x > boss._offHud.hpFill.x, 'boss ghost trails at end [k..g]');
    assert.equal(boss._offHud.ep.enemy.root.visible, true);
    assert.equal(boss._offHud.ep.enemy.breakSpread.visible, true, 'cooling start triggers break rings');
    assert.equal(boss._offHud.ep.enemy.aura.visible, false, 'enemy element-coloured outer halo is hidden');
    assert.equal(boss._offHud.ep.enemy.backRing.visible, true, 'enemy dark underlay stays visible');
    // recovery fades the burst ink toward the dark warm grey; at coolK=0.5 it is no longer the pure burst colour
    assert.notEqual(boss._offHud.ep.enemy.centerColor.tint, OFFICIAL_HUD.ep.enemyColors.necrosisBurst);
    assert.ok(boss._offHud.ep.enemy.centerColor.alpha < 1, 'cooling dims and desaturates the centre disc');

    // 3. Regular enemy hides HP bar at full HP and uses full-width ghost underlay [0..g] when damaged
    const mob = new UnitView(ctx, {
      id: 4, name: 'Mob', defId: 'enemy_1007_slime', side: 'enemy', x: 3, y: 0, maxHp: 1000,
    });
    mob.prep = false;
    mob.sync({ x: 3, y: 0, hp: 1000, maxHp: 1000 });
    mob.update(0.016, cam, 1);
    assert.equal(mob._offHud.hpFill.visible, false);
    assert.equal(mob._offHud.hpGhost.visible, false);

    mob.sync({ x: 3, y: 0, hp: 600, maxHp: 1000 });
    mob.update(0.05, cam, 1.05);
    assert.equal(mob._offHud.hpTrack.visible, false);
    assert.equal(mob._offHud.hpGhost.visible, true);
    assert.equal(mob._offHud.hpGhost.x, mob._offHud.hpFill.x);
    assert.ok(Math.abs(mob._offHud.hpFill.width - OFFICIAL_HUD.enemy.width * 0.6) < 1e-4);
    assert.ok(mob._offHud.hpGhost.width > mob._offHud.hpFill.width, 'damaged enemy ghost bar covers [0..g] under fill');

    // Changing element or entering recovery must never turn the gauge into
    // a sector over the glyph. Check actual geometry, not just visibility.
    for (const unit of [op, mob, boss]) {
      for (const el of ['neural', 'erosion', 'burn', 'necrosis', 'apoptosis', 'anger']) {
        for (const cooling of [false, true]) {
          unit.sync({ x: 2, y: 0, hp: 600, maxHp: 1000, el, elFill: 0.5, elUntil: cooling ? 5 : 0, elDur: 2 });
          unit.gameT = 4;
          unit.update(0.016, cam, 2);
          const g = unit._offHud.ep[unit.isEnemy ? 'enemy' : 'ally'];
          assert.ok(g.root.visible && g.epIcon.visible && g.mainRing.visible, el);
          const arc = g.mainRing._radial;
          assert.ok(arc.size * arc.inner > g.epIcon.width, el + ' arc must clear the icon');
          assert.equal(arc.frac, 0.5);
          if (unit.isEnemy) {
            assert.equal(g.backRing._radial.inner, arc.inner);
            assert.equal(g.backRing._radial.size, arc.size);
            assert.equal(g.backRing._radial.frac, 1);
          }
        }
      }
    }

    // 4. DeviceView official bar uses white hpBack instead of dark hpTrack
    const crate = new DeviceView(ctx, { id: 3, defId: 'trap_001_crate', x: 1, y: 1, maxHp: 500 });
    crate.sync({ x: 1, y: 1, hp: 300, maxHp: 500 });
    crate.update(0.016, cam, 1);
    assert.equal(crate._offHud.root.visible, true);
    assert.ok(crate._offHud.hpBack && crate._offHud.hpBack.tint === 0xffffff);
    assert.equal(crate._offHud.hpTrack, undefined);
    assert.equal(crate.hpFill.visible, false);

    op.destroy();
    boss.destroy();
    mob.destroy();
    crate.destroy();
    assert.equal(op.destroyed, true);
  } finally {
    restore();
  }
});

test('FxSystem Plan A & DOM fallbackFloat follow official Novecento Wide crit/heal/miss rules', () => {
  const { P, restore } = installFakePixi();
  try {
    const cam = makeCam(157.2);
    const v = { id: 9, x: 0, y: 0, z: 0, hover: 0, _headTiles: 1.1, maxHp: 1000, destroyed: false };
    const ctx = fakeViewCtx(P, {
      cam: () => cam,
      view: (id) => (id === v.id ? v : null),
      groundZ: () => 0,
      screenSize: () => ({ width: 1280, height: 720 }),
      settings: { damageNumbers: true, officialDamageNumbers: false, battleHudStyle: 'official' },
    });
    const fx = new FxSystem(ctx);

    fx.damage(v, 180, 'phys', null, null);
    fx.damage(v, 21, 'burn', null, null);
    fx.damage(v, 520, 'phys', null, 'r');
    fx.heal(v, 240);
    fx.simFx('dodge', 0, 0, { id: v.id, num: 'm' });

    const fonts = fx.nums.map((n) => n.font);
    assert.ok(!fonts.includes('sp-off-dmg-phys'), 'official HUD suppresses ordinary damage numbers');
    assert.ok(!fonts.includes('sp-off-dmg-elem'), 'official HUD suppresses element gauge fill numbers');
    assert.ok(fonts.includes('sp-off-dmg-crit'));
    assert.ok(fonts.includes('sp-off-dmg-heal'));
    assert.ok(fonts.includes('sp-off-dmg-miss'));
    assert.equal(fx.nums.every((n) => n.end === 0.5 && n.officialHud === true), true);

    // Crit peaks upward via OutExpo at 0.25s (scale 1.0 -> 1.5), then returns via InExpo at 0.50s (scale 1.5 -> 0.0)
    const critItem = fx.nums.find((n) => n.style === 'crit');
    const y0 = critItem._y;
    const sc0 = critItem._sc;
    fx.update(0.25, cam);
    const yPeak = critItem._y;
    assert.ok(yPeak < y0, 'crit bounces upward');
    assert.ok(critItem._sc > sc0 * 1.45, 'crit scales up toward 1.5x at 0.25s');
    assert.equal(critItem.text.alpha, 1, 'crit stays opaque and scales out');
    fx.update(0.20, cam);
    assert.ok(critItem._y > yPeak, 'crit descends during second half');
    fx.update(0.10, cam);
    assert.equal(fx.nums.length, 0, 'all official popups finish by 0.50s');

    // Toggle officialDamageNumbers: true -> only crit and MISS appear
    ctx.settings.officialDamageNumbers = true;
    fx.damage(v, 180, 'phys', null, null);
    fx.heal(v, 240);
    fx.damage(v, 520, 'phys', null, 'r');
    fx.simFx('dodge', 0, 0, { id: v.id, num: 'm' });
    assert.deepEqual(fx.nums.map((n) => n.style), ['crit', 'miss']);

    // DOM fallbackFloat
    assert.deepEqual(fallbackFloat(['fx', 'dodge', 1, 2, { id: 7, num: 'm' }], { damageNumbers: true, battleHudStyle: 'official' }), { id: 7, text: 'MISS', type: 'miss' });
    assert.deepEqual(fallbackFloat(['dmg', 5, 300, 'phys', 'r'], { damageNumbers: true, battleHudStyle: 'official' }), { id: 5, text: '300', type: 'crit' });
    assert.equal(fallbackFloat(['dmg', 5, 88, 'arts'], { damageNumbers: true, battleHudStyle: 'official' }), null);
    assert.equal(fallbackFloat(['dmg', 5, 25, 'burn'], { damageNumbers: true, battleHudStyle: 'official' }), null);
    assert.deepEqual(fallbackFloat(['heal', 5, 42], { damageNumbers: true, battleHudStyle: 'official' }), { id: 5, text: '+42', type: 'heal' });

    fx.destroy();
  } finally {
    restore();
  }
});

test('shield bar sits under the HP fill and only its right remainder is exposed in both HUD styles', () => {
  const { P, restore } = installFakePixi();
  try {
    const cam = makeCam(157.2);
    const ctx = fakeViewCtx(P, {
      settings: { damageNumbers: true, officialDamageNumbers: false, battleHudStyle: 'official', ammoEnergyCount: false, quality: 'high' },
    });
    ctx.assets = { ui: () => null, unitPicture: () => null };
    const mkOp = (flags) => {
      const v = new UnitView(ctx, { id: 2, name: 'Exusiai', defId: 'char_103_angel', side: 'ally', x: 0, y: 0, maxHp: 1000, spMax: 30, tier: 4 });
      v.prep = false;
      v.sync({ x: 0, y: 0, hp: 600, maxHp: 1000, sp: 10, spMax: 30, flags });
      v.update(0.016, cam, 1);
      return v;
    };

    // Official HUD: shieldFill + shieldLine are mounted BEFORE hpFill so the HP fill draws over them.
    const op = mkOp(UF.SHIELD);
    const h = op._offHud;
    assert.ok(h && h.root.visible);
    const idx = (c) => h.root.children.indexOf(c);
    assert.ok(idx(h.shieldFill) >= 0 && idx(h.hpFill) >= 0);
    assert.ok(idx(h.shieldFill) < idx(h.hpFill), 'official shieldFill must be under hpFill');
    assert.ok(idx(h.shieldLine) < idx(h.hpFill), 'official shieldLine must be under hpFill');
    assert.equal(h.shieldFill.visible, true);
    const bw = OFFICIAL_HUD.char.width;
    const x0 = h.hpFill.x;
    const sw = Math.max(bw * 0.18, bw * 0.4);
    assert.ok(Math.abs(h.shieldFill.x - (x0 + bw - sw)) < 1e-4, 'shield right-aligned');
    assert.ok(Math.abs(h.shieldFill.width - sw) < 1e-4);
    assert.ok(Math.abs(h.shieldFill.height - h.hpFill.height) < 1e-4);
    assert.equal(h.shieldFill.y, h.hpFill.y);
    const exposed = (x0 + bw) - Math.max(h.shieldFill.x, h.hpFill.x + h.hpFill.width);
    assert.ok(Math.abs(exposed - (bw - h.hpFill.width)) < 1e-4, 'exposed blue width equals damaged (empty) HP span');
    assert.ok(Math.abs(h.shieldFill.x - Math.max(x0 + bw * 0.4, x0 + bw - sw)) < 1e-4, 'shield starts no earlier than the HP fill edge');
    assert.ok(h.shieldLine.width <= sw + 1e-4, 'shieldLine must not span the whole bar');
    assert.ok(Math.abs(h.shieldLine.x - h.shieldFill.x) < 1e-4);

    // Full HP: shield is entirely covered by the HP fill.
    op.sync({ x: 0, y: 0, hp: 1000, maxHp: 1000, sp: 10, spMax: 30, flags: UF.SHIELD });
    op.update(0.016, cam, 1.1);
    assert.ok(Math.abs(h.hpFill.width - bw) < 1e-4);
    assert.ok(h.shieldFill.x >= h.hpFill.x && h.shieldFill.x + h.shieldFill.width <= h.hpFill.x + h.hpFill.width + 1e-4);

    // No shield flag: both layers hidden.
    const bare = mkOp(0);
    assert.equal(bare._offHud.shieldFill.visible, false);
    assert.equal(bare._offHud.shieldLine.visible, false);

    // Web HUD: shieldBar under hpFill, same row, no floating full-width top strip.
    ctx.settings.battleHudStyle = 'web';
    op.update(0.016, cam, 1.2);
    op.sync({ x: 0, y: 0, hp: 600, maxHp: 1000, sp: 10, spMax: 30, flags: UF.SHIELD });
    op.update(0.016, cam, 1.25);
    assert.ok(op.hud.children.indexOf(op.shieldBar) < op.hud.children.indexOf(op.hpFill), 'web shieldBar under hpFill');
    assert.equal(op.shieldBar.y, op.hpFill.y);
    assert.ok(op.shieldBar.width > 0 && op.shieldBar.width < op.hpFill.width, 'web shield narrower than bar');
    assert.ok(op.shieldBar.x >= op.hpFill.x + op.hpFill.width - 1e-4, 'web shield only shows to the right of HP');
    assert.ok(Math.abs(op.shieldBar.x + op.shieldBar.width - (op.hpFill.x + 96)) < 1e-3 || Math.abs(op.shieldBar.x + op.shieldBar.width - (op.hpFill.x + 80)) < 1e-3, 'web shield right-aligned');
    assert.ok(Math.abs(op.shieldBar.height - op.hpFill.height) < 1e-4, 'web shield same height as HP fill');
  } finally {
    restore();
  }
});
