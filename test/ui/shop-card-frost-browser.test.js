import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH;
const skip = process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome);

async function withShopPage(t) {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.goto(server.url + '/dev/game-mock.html?variant=shop', { waitUntil: 'networkidle0' });
  return page;
}

test('a frozen operator card paints frost above its text layers', { skip, timeout: 60000 }, async (t) => {
  // 静态用例已钉住 CSS 文本；这条防的是「规则写对了但没命中元素」。
  // ::after 不参与 elementFromPoint，所以只能读计算样式。
  const page = await withShopPage(t);
  const r = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.shopbar .scard:not(.scard--sold)')];
    if (!cards.length) return { error: 'no shop cards rendered' };
    const card = cards[0];
    card.classList.add('is-frozen');
    const after = getComputedStyle(card, '::after');
    const body = card.querySelector('.scard__body');
    const top = card.querySelector('.scard__top');
    const name = card.querySelector('.scard__name');
    const ns = getComputedStyle(name);
    return {
      frostZ: Number(after.zIndex),
      bodyZ: Number(getComputedStyle(body).zIndex),
      topZ: top ? Number(getComputedStyle(top).zIndex) : 0,
      maskGradient: after.maskImage.includes('linear-gradient'),
      iceBands: (after.backgroundImage.match(/ice_matte/g) || []).length,
      nameStroke: ns.webkitTextStrokeWidth,
      nameShadow: ns.textShadow,
    };
  });
  assert.ok(!r.error, r.error || '');
  assert.ok(r.frostZ > r.bodyZ, 'frost must sit above .scard__body (' + r.bodyZ + '), got ' + r.frostZ);
  assert.ok(r.frostZ > r.topZ, 'frost must sit above .scard__top (' + r.topZ + '), got ' + r.frostZ);
  assert.ok(r.maskGradient, 'the coverage mask must reach the element');
  assert.ok(r.iceBands >= 1, 'the ice layer must apply, got ' + r.iceBands);
  assert.notEqual(r.nameStroke, '0px', 'the name must keep an outline under the frost');
  assert.ok(r.nameShadow && r.nameShadow !== 'none', 'the name must keep its glow under the frost');
});

test('the snowflake badge stays visible above the frost', { skip, timeout: 60000 }, async (t) => {
  // 第 78 轮回归：霜提到 7 后，同层的角标被伪元素盖掉（::after 在所有同级子元素之后绘制）。
  // mock 的卡没有 frozen 数据，所以手动注入节点让 CSS 真正命中 —— 这就是本轮实测的做法。
  const page = await withShopPage(t);
  const r = await page.evaluate(() => {
    const card = document.querySelector('.shopbar .scard:not(.scard--sold)');
    if (!card) return { error: 'no card' };
    card.classList.add('is-frozen');
    const ice = document.createElement('span');
    ice.className = 'scard__ice';
    ice.innerHTML = '<span class="icon"></span>';
    card.appendChild(ice);
    const conf = document.createElement('span');
    conf.className = 'scard__confirm';
    conf.innerHTML = '<b>确认购买</b><small>再次点击</small>';
    card.appendChild(conf);
    const after = getComputedStyle(card, '::after');
    const iceS = getComputedStyle(ice);
    const box = ice.getBoundingClientRect();
    return {
      frostZ: Number(after.zIndex),
      iceZ: Number(iceS.zIndex),
      iceOpacity: iceS.opacity,
      iceDisplay: iceS.display,
      iceW: Math.round(box.width),
      confZ: Number(getComputedStyle(conf).zIndex),
    };
  });
  assert.ok(!r.error, r.error || '');
  assert.ok(r.iceZ > r.frostZ, 'the badge must paint above the frost, got ' + r.iceZ + ' vs ' + r.frostZ);
  assert.equal(r.iceOpacity, '1', 'the badge must not be faded out');
  assert.equal(r.iceDisplay, 'grid', 'the badge must actually render');
  assert.ok(r.iceW > 1, 'the badge must have real size, got ' + r.iceW);
  assert.ok(r.confZ > r.iceZ, 'the confirm strip must stay on top, got ' + r.confZ + ' vs ' + r.iceZ);
});

test('an unfrozen card is untouched by the frost rules', { skip, timeout: 60000 }, async (t) => {
  const page = await withShopPage(t);
  const r = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.shopbar .scard:not(.scard--sold)')];
    if (!cards.length) return { error: 'no shop cards rendered' };
    const card = cards[1] || cards[0];
    card.classList.remove('is-frozen');
    return {
      frozen: card.classList.contains('is-frozen'),
      nameStroke: getComputedStyle(card.querySelector('.scard__name')).webkitTextStrokeWidth,
    };
  });
  assert.ok(!r.error, r.error || '');
  assert.equal(r.frozen, false);
  assert.equal(r.nameStroke, '0px', 'the outline belongs to frozen cards only');
});
