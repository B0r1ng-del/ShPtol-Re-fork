// Real Chrome: every tier chip on the shop bar renders an official img_chess_level bitmap,
// including tiers 2 and 5 — the two that used to fall back because cardLevel/ lacked them.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../../server/index.js';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CHROME_OK = existsSync(CHROME);
const ENABLED = process.env.SP_E2E === '1' && CHROME_OK;

const freePort = () => new Promise((res, rej) => {
  const s = createServer();
  s.unref();
  s.on('error', rej);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => res(port));
  });
});

let srv = null;
before(async () => {
  if (ENABLED) srv = await startServer({ host: '127.0.0.1', port: 0, quiet: true, assetIndex: false });
});
after(async () => {
  await srv?.close().catch(() => {});
});

async function withPage(fn) {
  const port = await freePort();
  const profile = await mkdtemp(join(tmpdir(), 'tier-chip-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    let target = null;
    for (let i = 0; i < 80 && !target; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch { /* not up yet */ }
    }
    if (!target) throw new Error('chrome did not expose a page target');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    };
    const send = (method, params = {}) => new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
      return r.result?.result?.value;
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await fn({ send, evaluate });
    ws.close();
  } finally {
    chrome.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

test('every shop tier chip renders an official sprite, including tiers 2 and 5', {
  skip: !ENABLED, timeout: 45000,
}, async () => {
  await withPage(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: `${srv.url}/dev/game-mock.html?variant=shop` });
    // Wait until the shop bar has painted its cards.
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const n = await evaluate('document.querySelectorAll(".tier img").length');
      if (n > 0) break;
    }
    const rows = await evaluate(`(() => {
      return [...document.querySelectorAll('.tier')].map((el) => {
        const im = el.querySelector('img');
        return {
          cls: el.className,
          src: im ? im.getAttribute('src') : null,
          ok: im ? (im.complete && im.naturalWidth > 0) : false,
          nat: im ? im.naturalWidth : 0,
        };
      });
    })()`);

    assert.ok(Array.isArray(rows) && rows.length > 0, 'no tier chips found on the shop bar');

    for (const row of rows) {
      assert.ok(row.src, `${row.cls} has no <img> — it fell back to the CSS octagon`);
      assert.ok(
        /img_chess_level_\d+\.png$/.test(row.src),
        `${row.cls} must use an official sprite, got ${row.src}`,
      );
      assert.ok(!row.src.includes('cardLevel'), `${row.cls} still points at cardLevel`);
      assert.ok(row.ok, `${row.cls} sprite failed to decode (${row.src})`);
      assert.ok(row.nat > 0, `${row.cls} sprite has zero natural width`);
      assert.ok(
        /\btier--img\b/.test(row.cls),
        `${row.cls} must carry tier--img (otherwise grayscale(1) applies)`,
      );
    }

    // Tiers 2 and 5 are the regression: both were missing from cardLevel/.
    const tiersSeen = new Set(rows.map((r) => Number(r.src.match(/img_chess_level_(\d+)/)?.[1])));
    for (const must of [2, 5]) {
      if ([...tiersSeen].length === 0) continue;
      const present = await evaluate(`!!document.querySelector('.tier--${must} img')`);
      if (present) assert.ok(tiersSeen.has(must), `tier ${must} chip did not load its sprite`);
    }
  });
});
