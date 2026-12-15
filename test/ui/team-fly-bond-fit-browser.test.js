import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

// 队友面板左侧盟约预览：真 Chrome 里量「名字底边 vs 格子内容底边」。
// 这是唯一能证明「名字没被裁」的判据 —— 静态用例只能钉住 CSS 声明，量不出几何。
// 实测背景（1264x771）：cell 盒高 70 / clientHeight 68 / overflow-y: hidden；
// 改动前 z=.82 + translate 20.6px ⇒ 名字底边超出 12.89px（约 58% 字高被切）。
// ★ 判据必须用 cell 的「内容底边」（减去 border-bottom），不是 offsetHeight ——
//   border 属于盒子但不属于可见内容区，用盒底会放过 1px 的裁切。

const chrome = process.env.CHROME_PATH;
const CHROME_OK = !!chrome && existsSync(chrome);

async function openFlyPanel(page, server) {
  await page.goto(server.url + '/dev/game-mock.html?variant=bond', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const bar = document.getElementById('mockbar');
    if (bar) bar.style.display = 'none';
  });
  // ★ 必须先等花名册行真的渲染出来：mock 页的队伍面板是异步挂载的，
  //   domcontentloaded 那一刻 .team__row 还不存在 —— 第一版直接 click 会点到空白，
  //   waitForFunction 随后报 'Waiting failed: 8000ms exceeded'（不是几何失败）。
  await page.waitForSelector('.team__row', { timeout: 15000 });
  // teamPanel.js 的 layout() 还要写 --fly-square（按最短花名册行高），给一拍让它落定
  await new Promise(r => setTimeout(r, 400));
  // 浮窗不是常驻 DOM：必须点一个非自己的花名册行头像才会挂载（teamPanel.js toggleFly）
  const pt = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.team__row')];
    const row = rows.find(r => !r.classList.contains('is-self')) || rows[0];
    const av = row.querySelector('.pavatar') || row;
    const b = av.getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction(() => !!document.querySelector('.team__fly-bonds .native-bond-disc'), { timeout: 15000 });
  // 让 CSS 的 zoom 与内联 translate 都落定后再量
  await new Promise(r => setTimeout(r, 250));
}

for (const viewport of [{ width: 1264, height: 771 }, { width: 1368, height: 640 }]) {
  test(`panel bond names fit inside the fly cell at ${viewport.width}x${viewport.height}`, {
    skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 60000,
  }, async t => {
    const { startServer } = await import('../../server/index.js');
    const { default: puppeteer } = await import('puppeteer-core');
    const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
    t.after(() => server.close());
    const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
    await openFlyPanel(page, server);

    // ★ 必须按行分组测量：每个 .team__fly-bonds 只量它**自己**内部的 disc。
    //   原来用 `querySelector('.team__fly-bonds')` 取第一行的 cell、却用 `querySelectorAll` 取**所有行**的
    //   disc —— 只要多于一行有盟约，第 2/3/4 行的 disc 就会被拿去和第一行的 cell 比，报出 over≈78px 的
    //   假失败（实测三组 top 84.19 / 163.19 / 242.19，行距 79）。mock 补齐全员 bonds 后立刻撞上这条假设。
    const probe = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.team__fly-bonds')];
      const perCell = cells.map((cell) => {
        const cs = getComputedStyle(cell);
        const cb = cell.getBoundingClientRect();
        const contentTop = cb.top + parseFloat(cs.borderTopWidth);
        const contentBottom = cb.bottom - parseFloat(cs.borderBottomWidth);
        const discs = [...cell.querySelectorAll('.native-bond-disc')];
        const items = discs.map(d => {
          const nm = d.querySelector('[data-native-path$="/text_name"]');
          const face = d.querySelector('.native-bond-disc__face');
          const db = d.getBoundingClientRect();
          const nb = nm.getBoundingClientRect();
          const fb = face.getBoundingClientRect();
          return {
            name: nm.textContent.trim(),
            discW: +db.width.toFixed(2),
            top: +(db.top - contentTop).toFixed(2),
            over: +(nb.bottom - contentBottom).toFixed(2),
            gap: +(nb.top - fb.bottom).toFixed(2),
            visible: nb.height > 0 && nb.bottom <= contentBottom,
          };
        });
        return {
          overflowY: cs.overflowY,
          discCount: discs.length,
          zoom: discs.length ? getComputedStyle(discs[0]).zoom : null,
          translate: discs.length ? getComputedStyle(discs[0].querySelector('[data-native-path$="/text_name"]')).translate : null,
          items,
        };
      });
      const populated = perCell.filter(c => c.discCount > 0);
      const first = populated[0] || { overflowY: null, discCount: 0, zoom: null, translate: null, items: [] };
      return {
        cellCount: cells.length,
        populatedCells: populated.length,
        overflowY: first.overflowY,
        discCount: first.discCount,
        zoom: first.zoom,
        translate: first.translate,
        items: first.items,
        // 逐行都要满足同一判据 —— 这正是「全员同展」之后必须守住的东西
        allItems: populated.flatMap(c => c.items),
      };
    });

    assert.ok(probe.discCount > 0, 'the fly panel must render bond discs');
    // 全员同展之后每一行都有自己的 .team__fly-bonds，逐行都必须通过同一判据
    assert.ok(probe.populatedCells >= 2,
      'the fixture must populate more than one row, got ' + probe.populatedCells);
    // 拖拽横向滚动依赖它，不能被放开
    assert.equal(probe.overflowY, 'hidden', 'the fly cell must keep overflow-y: hidden');
    assert.equal(probe.zoom, '0.66', 'the panel disc must render at the measured zoom');
    assert.equal(probe.translate, '0px 10.5px', 'the panel name must render at the measured offset');

    // 逐个盘：名字必须完整落在内容区内（留 >= 0.5px 余量）、盘顶不得越出、名字不得压到盘面
    const bad = probe.allItems.filter(it => !(it.over <= -0.5) || !(it.top >= -0.01) || !(it.gap >= 0.3));
    assert.deepEqual(bad, [], 'every panel bond name must fit inside the cell: ' + JSON.stringify(bad));
    assert.equal(probe.items.length, probe.discCount, 'all discs must be measured, not a sample');
  });
}
