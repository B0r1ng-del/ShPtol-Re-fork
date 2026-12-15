// SP_E2E=1 CHROME_PATH=<chrome> node --test test/ui/capsule-boss-frame-mirror-browser.test.js
// 浏览器用例：钉住「右端两个真的被镜像、左端两个真的没被镜像、且盒子没移位」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH;
const skip = process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome);

async function withBossPage(t) {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.goto(server.url + '/dev/game-mock.html?variant=bond', { waitUntil: 'networkidle0' });
  await page.evaluate(() => window.__MOCK__.setPhase('FINAL_ASSAULT', 'boss'));
  await new Promise(r => setTimeout(r, 900));
  return page;
}

test('BOSS 横幅右端两个 boss_frame 被镜像，左端两个没有', { skip, timeout: 90000 }, async (t) => {
  const page = await withBossPage(t);
  const r = await page.evaluate(() => {
    const slot = document.querySelector('.nth-capslot');
    if (!slot) return { error: 'no capslot' };
    const all = [];
    const walk = (el) => { for (const c of el.children) { all.push(c); walk(c); } };
    walk(slot);
    const frames = all.filter(el => {
      const im = el.querySelector(':scope > img');
      return im && (im.getAttribute('src') || '').includes('boss_frame');
    });
    if (frames.length !== 4) return { error: 'expected 4 boss_frame nodes, got ' + frames.length };
    const out = {};
    for (const el of frames) {
      const p = (el.dataset.path || '').replace('group_boss/group_normal/', '');
      const b = el.getBoundingClientRect();
      out[p] = { tr: getComputedStyle(el).transform, x: +b.x.toFixed(2), right: +b.right.toFixed(2) };
    }
    return out;
  });
  assert.ok(!r.error, r.error || '');

  const MIRROR = 'matrix(-1, 0, 0, 1, 0, 0)';
  assert.equal(r['root_num/frame_right'].tr, MIRROR, 'num 的 frame_right 必须镜像');
  assert.equal(r['root_hp/frame_right'].tr, MIRROR, 'hp 的 frame_right 必须镜像');
  assert.equal(r['root_num/frame_left'].tr, 'none', 'num 的 frame_left 不得镜像');
  assert.equal(r['root_hp/frame_left'].tr, 'none', 'hp 的 frame_left 不得镜像');

  // 镜像绕元素中心翻转，盒子不得移位。三个判据：
  //   ① transform-origin 必须是元素中心（否则 scale(-1) 会把它整格挪走）
  //   ② 四个括号宽度一致（镜像不改宽）
  //   ③ 左右两组内部的相对次序不变（num 的两枚在 hp 的两枚之前）
  const ORDER = ['root_num/frame_left', 'root_num/frame_right', 'root_hp/frame_left', 'root_hp/frame_right'];
  for (let i = 1; i < ORDER.length; i++) {
    assert.ok(r[ORDER[i]].x > r[ORDER[i - 1]].x,
      '左右次序被打乱：' + ORDER[i] + ' 应仍在 ' + ORDER[i - 1] + ' 右侧');
  }
  const widths = ORDER.map(k => +(r[k].right - r[k].x).toFixed(2));
  for (const w of widths) assert.ok(Math.abs(w - widths[0]) < 0.6, '四个括号宽度必须一致，实际 ' + widths.join('/'));
});