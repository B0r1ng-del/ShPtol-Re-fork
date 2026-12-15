// SP_E2E=1 CHROME_PATH=<chrome> node --test test/ui/settings-hud-style-line-browser.test.js
// 设置 →「战斗 HUD 样式」：网页版样式 / 原版样式 两个分段按钮的文字必须各占一行（中文 4 字，宽体英文亦然），
// 且按钮自身不溢出、不越过设置面板右边界。旧规则 min-width:92px + flex:1 把四个字挤成 48px + 折到第二行。
// 判据全落在真 Chrome 的 Range.getClientRects：多行时每个字是一个独立 rect（不同 top），单行只有一个 top。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH;
const skip = process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome);

async function openSettings(t, lang, width, height) {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument((l) => { localStorage.setItem('sp.pref.lang', JSON.stringify(l)); }, lang);
  await page.goto(server.url + '/', { waitUntil: 'domcontentloaded' });
  await new Promise((r) => setTimeout(r, 2500));
  // 开场「点击进入」是一层整屏遮罩：先点掉它，标题页的齿轮才可点。
  await page.mouse.click(Math.round(width / 2), Math.round(height * 0.58));
  await page.waitForSelector('button[aria-label="设置"], button[title="设置"], button[aria-label="Settings"], button[title="Settings"]', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 1200));
  const opened = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^(设置|Settings)$/.test((x.getAttribute('aria-label') || x.title || '').trim())); if (!b) return false; b.click(); return true; });
  assert.equal(opened, true, 'settings gear must be clickable');
  await page.waitForSelector('.settings-modal [data-testid="battle-hud-style"]', { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 500));
  return page;
}

const MEASURE = `(() => {
  const modal = document.querySelector('.settings-modal');
  const group = modal.querySelector('[data-testid="battle-hud-style"]');
  const m = modal.getBoundingClientRect();
  const g = group.getBoundingClientRect();
  const buttons = [...group.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect();
    const cs = getComputedStyle(b);
    const range = document.createRange(); range.selectNodeContents(b);
    const rects = [...range.getClientRects()].filter((x) => x.width > 0.5);
    const tops = [...new Set(rects.map((x) => Math.round(x.top)))];
    return { text: b.textContent.trim(), font: cs.fontSize, x: r.x, y: r.y, w: r.width, h: r.height, right: r.right,
      lines: tops.length, rectCount: rects.length, overflow: b.scrollWidth > b.clientWidth + 1, whiteSpace: cs.whiteSpace };
  });
  return { modal: { x: m.x, right: m.right, y: m.y, bottom: m.bottom }, group: { x: g.x, right: g.right, w: g.width }, buttons };
})()`;

test('battle HUD style buttons stay on ONE line in Chinese and English at desktop and small viewports', { skip, timeout: 90000 }, async (t) => {
  const cases = [
    { lang: 'zh', width: 1264, height: 771, expect: ['网页版样式', '原版样式'] },
    { lang: 'zh', width: 1440, height: 900, expect: ['网页版样式', '原版样式'] },
    { lang: 'zh', width: 1024, height: 700, expect: ['网页版样式', '原版样式'] },
    { lang: 'en', width: 1264, height: 771, expect: ['Web Style', 'Official Style'] },
  ];
  for (const c of cases) {
    const page = await openSettings(t, c.lang, c.width, c.height);
    const m = await page.evaluate(MEASURE);
    assert.deepEqual(m.buttons.map((b) => b.text), c.expect, `${c.lang} ${c.width}: labels`);
    for (const b of m.buttons) {
      assert.equal(b.whiteSpace, 'nowrap', `${c.lang} ${c.width}: ${b.text} must keep nowrap`);
      assert.equal(b.lines, 1, `${c.lang} ${c.width}: ${b.text} must occupy exactly one text line (saw ${b.lines})`);
      assert.ok(b.w >= 24 && b.h >= 9, `${c.lang} ${c.width}: ${b.text} keeps a readable box, got ${b.w}x${b.h}`);
      assert.equal(b.overflow, false, `${c.lang} ${c.width}: ${b.text} text must not overflow its button`);
      assert.ok(b.right <= m.modal.right + 0.5, `${c.lang} ${c.width}: ${b.text} must stay inside the settings dialog`);
      assert.ok(b.x >= m.modal.x - 0.5, `${c.lang} ${c.width}: ${b.text} must not stick out on the left`);
    }
    // 两个按钮并排而不是上下堆叠：同一行、前者在后者左边。
    assert.ok(Math.abs(m.buttons[0].y - m.buttons[1].y) < 1, `${c.lang} ${c.width}: the two options share a row`);
    assert.ok(m.buttons[0].right <= m.buttons[1].x + 0.5, `${c.lang} ${c.width}: no horizontal overlap between options`);
    assert.ok(m.group.right <= m.modal.right + 0.5, `${c.lang} ${c.width}: the radio group fits inside the dialog`);
    await page.close();
  }
});
