// Browser E2E for 干员皮肤 (docs/SKINS.md) in the real DeckView drawer & DiyPresetEditor.
//
//   SP_E2E=1 node --test test/ui/skins.e2e.test.js
//
// Covers the modern DeckView (`干员调配` → card → 个性化 tab → SkinSection), the global rule
// (an operator with 0 alternative skins still shows `0 套外观` + `默认` once any operator in
// data/assets.json has a wearable skin), enlarged SkinPreview modal, and BUG-4 regression check
// in 自选编队 (`DiyPresetEditor` → `分支+` tab renders a single SkinSection bound to `charId`).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Client, ROOT, hasChrome, problemsOf, startRealServer } from '../e2e/client.mjs';

const ENABLED = process.env.SP_E2E === '1' && hasChrome();

const wearableSkin = (skin) => Boolean(skin && typeof skin === 'object'
  && ((skin.spine && skin.spine.front && typeof skin.spine.front.skel === 'string' && skin.spine.front.skel)
    || ['avatar', 'avatarE2', 'portrait', 'portraitE2', 'illust'].some((k) => typeof skin[k] === 'string' && skin[k])));

const previewableSkin = (skin, charRec) => Boolean(
  (skin && (skin.illust || skin.portrait || skin.avatar))
  || (charRec && (charRec.illust || charRec.portrait || charRec.avatar)),
);

function findFixtures() {
  const chess = JSON.parse(readFileSync(path.join(ROOT, 'data/chess.json'), 'utf8'));
  const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
  const chars = assets.chars || {};
  let skinOp = null;
  let plainOp = null;

  for (const [chessId, rec] of Object.entries(chess)) {
    if (!rec || rec.packId || rec.isGolden || rec.visible === false || rec.isHidden || rec.isDiy) continue;
    if (rec.baseId && rec.baseId !== chessId) continue;
    const charRec = chars[rec.charId];
    if (!charRec) continue;
    const skins = Object.entries(charRec.skins || {}).filter(([id, s]) => id && wearableSkin(s));
    if (skins.length > 0 && !skinOp) {
      const pick = skins.find(([, s]) => previewableSkin(s, charRec)) || skins[0];
      skinOp = {
        chessId,
        charId: rec.charId,
        skinId: pick[0],
        skinCount: skins.length,
        hasPreviewArt: previewableSkin(pick[1], charRec),
      };
    } else if (skins.length === 0 && !plainOp) {
      plainOp = { chessId, charId: rec.charId };
    }
    if (skinOp && plainOp) break;
  }

  return { skinOp, plainOp, chars };
}

describe('skin picker in DeckView & DIY (browser)', { skip: !ENABLED && 'set SP_E2E=1 (and have Chrome)' }, () => {
  test('selects, previews, clears skins in 干员调配 and checks global rule + DiyPresetEditor single SkinSection', {
    timeout: 3 * 60 * 1000,
  }, async () => {
    const { skinOp, plainOp, chars } = findFixtures();
    assert.ok(skinOp, 'data/assets.json must have at least one roster operator with a wearable skin');

    const srv = await startRealServer();
    const P = (await import('puppeteer-core')).default;
    const c = new Client(P, srv.base, 'skins', { prefix: 'skins', w: 1600, h: 900 });

    const scrollPickCard = async (chessId) => {
      await c.page.waitForSelector(`.lo-op[data-chess="${chessId}"] .lo-op__pick`, { timeout: 20000 });
      await c.page.$eval(`.lo-op[data-chess="${chessId}"]`, (el) => {
        el.scrollIntoView({ block: 'center', inline: 'center' });
      });
      await c.click(`.lo-op[data-chess="${chessId}"] .lo-op__pick`);
    };

    try {
      await c.open();
      await c.page.evaluate(() => { localStorage.setItem('sp.pref.lobbyIntro', 'false'); });
      await c.enter('皮肤验收');
      await c.click('[data-testid="loadout-open"]');
      await c.page.waitForSelector('.lo-deckwrap .lo-op[data-chess]', { timeout: 20000 });
      await c.page.waitForFunction(() => !!globalThis.__SP__?.data?.get?.('assets'), { timeout: 20000 });

      // 1. 干员调配：打开有皮肤干员 → 切「个性化」→ 选择皮肤 → 放大预览 → 切回「默认」
      await scrollPickCard(skinOp.chessId);
      await c.page.waitForSelector('[data-testid="loadout-drawer"] .lo-ddtab[data-tab="custom"]', { timeout: 10000 });
      await c.click('[data-testid="loadout-drawer"] .lo-ddtab[data-tab="custom"]');
      await c.page.waitForSelector(`[data-testid="skin-section"] .lo-skin[data-skin="${skinOp.skinId}"]`, { timeout: 10000 });

      const noteText = await c.page.$eval('[data-testid="skin-section"] .lo-sec__note', (el) => el.textContent.trim());
      assert.equal(noteText, `${skinOp.skinCount} 套外观`);
      assert.equal(await c.page.$eval('[data-testid="skin-section"] .lo-skin[data-skin=""]', (el) => el.getAttribute('aria-checked')), 'true');
      assert.equal(await c.page.$eval(`[data-testid="skin-section"] .lo-skin[data-skin="${skinOp.skinId}"]`, (el) => el.getAttribute('aria-checked')), 'false');

      await c.click(`[data-testid="skin-section"] .lo-skin[data-skin="${skinOp.skinId}"]`);
      await c.page.waitForFunction((sid) => (
        document.querySelector(`[data-testid="skin-section"] .lo-skin[data-skin="${sid}"]`)?.getAttribute('aria-checked') === 'true'
      ), { timeout: 5000 }, skinOp.skinId);
      const storedAfterPick = await c.page.evaluate(() => JSON.parse(localStorage.getItem('sp.pref.skins') || '{}'));
      assert.equal(storedAfterPick[skinOp.charId], skinOp.skinId);

      if (skinOp.hasPreviewArt) {
        await c.click(`[data-testid="skin-section"] .lo-skin[data-skin="${skinOp.skinId}"]`);
        await c.page.waitForSelector('.lo-skin-preview img', { timeout: 10000 });
        const imgSrc = await c.page.$eval('.lo-skin-preview img', (el) => el.getAttribute('src') || '');
        assert.ok(imgSrc.length > 0, 'skin preview modal shows artwork URL');
        await c.page.keyboard.press('Escape');
        await c.page.waitForSelector('.lo-skin-preview', { hidden: true, timeout: 10000 });
      }

      await c.click('[data-testid="skin-section"] .lo-skin[data-skin=""]');
      await c.page.waitForFunction(() => (
        document.querySelector('[data-testid="skin-section"] .lo-skin[data-skin=""]')?.getAttribute('aria-checked') === 'true'
      ), { timeout: 5000 });
      const storedAfterClear = await c.page.evaluate(() => JSON.parse(localStorage.getItem('sp.pref.skins') || '{}'));
      assert.equal(storedAfterClear[skinOp.charId], undefined);

      // 收起抽屉，避免遮挡后续卡片或顶栏入口
      await scrollPickCard(skinOp.chessId);
      await c.page.waitForSelector('[data-testid="loadout-drawer"]', { hidden: true, timeout: 10000 });

      // 2. 全局规则：无时装干员在「个性化」中仍显示皮肤区块（「0 套外观」+ 默认）
      if (plainOp) {
        await scrollPickCard(plainOp.chessId);
        await c.page.waitForSelector('[data-testid="loadout-drawer"] .lo-ddtab[data-tab="custom"]', { timeout: 10000 });
        await c.click('[data-testid="loadout-drawer"] .lo-ddtab[data-tab="custom"]');
        await c.page.waitForSelector('[data-testid="skin-section"] .lo-skin[data-skin=""]', { timeout: 10000 });
        const plainNote = await c.page.$eval('[data-testid="skin-section"] .lo-sec__note', (el) => el.textContent.trim());
        assert.equal(plainNote, '0 套外观');
        assert.equal(await c.page.$$eval('[data-testid="skin-section"] .lo-skin', (els) => els.length), 1);
        await scrollPickCard(plainOp.chessId);
        await c.page.waitForSelector('[data-testid="loadout-drawer"]', { hidden: true, timeout: 10000 });
      }

      // 3. 自选编队（DiyPresetEditor）：BUG-4 修复验证 —— 仅渲染 1 个 SkinSection 且按 charId 选择与清除
      await c.click('.dispatch-entry--diy');
      await c.page.waitForSelector('main[data-testid="diy"]', { timeout: 10000 });
      await c.click('.diy-native-presets__row[data-tier="5"] .diy-native-presets__add');
      await c.page.waitForSelector('section[data-testid="diy-picker"][data-tier="5"] .diy-native-card[data-char]', { timeout: 15000 });

      const diyChars = await c.page.$$eval('section[data-testid="diy-picker"] .diy-native-card[data-char]', (els) => (
        els.map((el) => el.getAttribute('data-char')).filter(Boolean)
      ));
      const diyTarget = (() => {
        for (const charId of diyChars) {
          const skins = Object.entries(chars[charId]?.skins || {}).filter(([id, s]) => id && wearableSkin(s));
          if (skins.length > 0) return { charId, skinId: skins[0][0] };
        }
        return null;
      })();
      assert.ok(diyTarget, 'tier-5 DIY picker must contain at least one operator with a wearable skin');

      await c.page.$eval(`.diy-native-card[data-char="${diyTarget.charId}"]`, (el) => {
        el.scrollIntoView({ block: 'center', inline: 'center' });
      });
      await c.click(`.diy-native-card[data-char="${diyTarget.charId}"] .diy-native-card__inspect`);
      await c.page.waitForSelector('.diy-native-editor__tabs button', { timeout: 10000 });
      await c.click('.diy-native-editor__tabs button', '分支');
      await c.page.waitForSelector(`[data-testid="diy-picker"] [data-testid="skin-section"] .lo-skin[data-skin="${diyTarget.skinId}"]`, { timeout: 10000 });

      assert.equal(await c.page.$$eval('[data-testid="diy-picker"] [data-testid="skin-section"]', (els) => els.length), 1, 'BUG-4: single SkinSection only');

      await c.click(`[data-testid="diy-picker"] [data-testid="skin-section"] .lo-skin[data-skin="${diyTarget.skinId}"]`);
      await c.page.waitForFunction((sid) => (
        document.querySelector(`[data-testid="diy-picker"] [data-testid="skin-section"] .lo-skin[data-skin="${sid}"]`)?.getAttribute('aria-checked') === 'true'
      ), { timeout: 5000 }, diyTarget.skinId);
      const storedAfterDiy = await c.page.evaluate(() => JSON.parse(localStorage.getItem('sp.pref.skins') || '{}'));
      assert.equal(storedAfterDiy[diyTarget.charId], diyTarget.skinId);

      await c.click('[data-testid="diy-picker"] [data-testid="skin-section"] .lo-skin[data-skin=""]');
      await c.page.waitForFunction(() => (
        document.querySelector('[data-testid="diy-picker"] [data-testid="skin-section"] .lo-skin[data-skin=""]')?.getAttribute('aria-checked') === 'true'
      ), { timeout: 5000 });
      const storedAfterDiyClear = await c.page.evaluate(() => JSON.parse(localStorage.getItem('sp.pref.skins') || '{}'));
      assert.equal(storedAfterDiyClear[diyTarget.charId], undefined);

      assert.deepEqual(problemsOf([c]).filter((p) => !/\/(assets\/ui\/loadout-thumbs\/index|data\/skins)\.json\b/.test(p)), []);
    } finally {
      await c.close();
      await srv.stop();
    }
  });
});
