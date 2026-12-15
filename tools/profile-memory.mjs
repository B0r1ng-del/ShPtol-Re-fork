#!/usr/bin/env node
// Full-lifecycle Chrome memory & resource profiler (lobby, 6× assistant switch, match prep/combat ×2,
// return to lobby, hidden tab background reclaim, second match cycle).
// Runs against an isolated ephemeral server (`port: 0`) and never touches any running :3000 server.
//
// Usage:
//   node tools/profile-memory.mjs [--tier low|balanced|high] [--out .cache/memory-baseline.json]

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startServer } from '../server/index.js';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const mb = (bytes) => round1((Number(bytes) || 0) / 1048576);

function parseArgs(argv) {
  let tier = null;
  let out = null;
  let chrome = DEFAULT_CHROME;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tier' && argv[i + 1]) tier = argv[++i];
    else if (a === '--out' && argv[i + 1]) out = argv[++i];
    else if (a === '--chrome' && argv[i + 1]) chrome = argv[++i];
  }
  return { tier, out, chrome };
}

async function measureProcessTree(rootPid) {
  if (!Number.isInteger(rootPid) || process.platform !== 'win32') return null;
  try {
    const ps = `Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'chrome*' } | Select-Object ProcessId,ParentProcessId,WorkingSetSize,PrivatePageCount,CommandLine | ConvertTo-Json -Compress`;
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
    const raw = stdout.trim();
    if (!raw) return null;
    const rows = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [JSON.parse(raw)];
    const byPid = new Map(rows.map((r) => [Number(r.ProcessId), r]));
    const children = new Map();
    for (const r of rows) {
      const ppid = Number(r.ParentProcessId);
      if (!children.has(ppid)) children.set(ppid, []);
      children.get(ppid).push(Number(r.ProcessId));
    }
    const tree = new Set();
    const q = [rootPid];
    while (q.length) {
      const id = q.shift();
      if (tree.has(id)) continue;
      if (byPid.has(id)) tree.add(id);
      for (const ch of children.get(id) || []) q.push(ch);
    }
    const groups = { browser: { ws: 0, priv: 0, count: 0 }, renderer: { ws: 0, priv: 0, count: 0 }, gpu: { ws: 0, priv: 0, count: 0 }, other: { ws: 0, priv: 0, count: 0 } };
    let totalWs = 0;
    let totalPriv = 0;
    for (const pid of tree) {
      const r = byPid.get(pid);
      const ws = Number(r.WorkingSetSize) || 0;
      const priv = Number(r.PrivatePageCount) || 0;
      totalWs += ws;
      totalPriv += priv;
      const cmd = String(r.CommandLine || '');
      const m = cmd.match(/--type=([^\s"]+)/);
      const kind = !m ? 'browser' : m[1] === 'renderer' ? 'renderer' : m[1] === 'gpu-process' ? 'gpu' : 'other';
      groups[kind].ws += ws;
      groups[kind].priv += priv;
      groups[kind].count += 1;
    }
    return {
      procs: tree.size,
      totalWorkingSetMB: mb(totalWs),
      totalPrivateMB: mb(totalPriv),
      browserPrivMB: mb(groups.browser.priv),
      rendererPrivMB: mb(groups.renderer.priv),
      gpuPrivMB: mb(groups.gpu.priv),
      otherPrivMB: mb(groups.other.priv),
    };
  } catch {
    return null;
  }
}

async function sample(name, page, cdp, browserPid) {
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  await sleep(120);
  await cdp.send('HeapProfiler.collectGarbage').catch(() => {});
  const heap = await cdp.send('Runtime.getHeapUsage').catch(() => ({ usedSize: 0, totalSize: 0 }));
  const inPage = await page.evaluate(async () => {
    const domNodes = globalThis.document.getElementsByTagName('*').length;
    const P = globalThis.window.PIXI;
    const loaderKeys = Object.keys(P?.Assets?.loader?.promiseCache || {});
    const assistantPageKeys = loaderKeys.filter((k) => k.includes('/assistant/') && /\.(png|webp)(\?|$)/i.test(k));
    let assistantBytes = 0;
    for (const k of assistantPageKeys) {
      try {
        const tex = await Promise.resolve(P.Assets.loader.promiseCache[k]?.promise);
        const bt = tex?.baseTexture || tex;
        const w = bt?.realWidth || bt?.width || 0;
        const h = bt?.realHeight || bt?.height || 0;
        if (w > 0 && h > 0) assistantBytes += w * h * 4;
      } catch { /* ignore */ }
    }
    const stageEl = globalThis.document.querySelector('.lobby-dynamic-assistant');
    const ren = stageEl?._renderer;
    let rendererRes = null;
    if (ren?.app?.renderer) rendererRes = ren.app.renderer.resolution;
    const memSnap = globalThis.__SP_MEM__?.snapshot ? globalThis.__SP_MEM__.snapshot() : null;
    if (memSnap?.modules?.['assistant-skeletons']?.estimatedBytes) {
      assistantBytes = Math.max(assistantBytes, memSnap.modules['assistant-skeletons'].estimatedBytes);
    }
    const viewStats = (() => { try { return globalThis.__SP_VIEW__?.raw?.stats?.() ?? null; } catch { return null; } })();
    const perfUsed = performance.memory ? performance.memory.usedJSHeapSize : null;
    const s = globalThis.__SP__?.store?.get?.();
    return {
      route: s ? (s.match?.public?.phase || (s.room ? 'ROOM' : 'LOBBY')) : 'UNKNOWN',
      domNodes,
      pixiLoaderEntries: loaderKeys.length,
      assistantPageCount: assistantPageKeys.length,
      assistantBytesMB: Math.round((assistantBytes / 1048576) * 10) / 10,
      assistantRendererRes: rendererRes,
      perfHeapMB: perfUsed != null ? Math.round((perfUsed / 1048576) * 10) / 10 : null,
      viewStats,
      mem: memSnap ? {
        tier: memSnap.tier,
        assets: memSnap.modules?.assets || null,
        assistant: memSnap.modules?.['assistant-skeletons'] || null,
        textures: memSnap.modules?.textures || null,
        audio: memSnap.modules?.audio || null,
        boardLoad: memSnap.modules?.['board3d-load'] || null,
        worker: memSnap.modules?.['rehearsal-worker'] || memSnap.modules?.['runner-worker'] || null,
      } : null,
    };
  });
  const os = await measureProcessTree(browserPid);
  const rec = {
    checkpoint: name,
    jsHeapUsedMB: mb(heap.usedSize),
    jsHeapTotalMB: mb(heap.totalSize),
    ...inPage,
    os,
  };
  console.log(`[${name}] heap=${rec.jsHeapUsedMB}/${rec.jsHeapTotalMB}MiB totalPriv=${os?.totalPrivateMB ?? '?'}MiB (rend=${os?.rendererPrivMB ?? '?'} gpu=${os?.gpuPrivMB ?? '?'}) asst=${rec.assistantBytesMB}MiB dom=${rec.domNodes}`);
  return rec;
}

const req = (page, type, body = {}) => page.evaluate((t, b) => globalThis.__SP__.net.request(t, b), type, body);

async function waitPhase(page, pred, label, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const info = await page.evaluate(() => {
      const s = globalThis.__SP__?.store?.get();
      const pub = s?.match?.public;
      return {
        phase: pub?.phase ?? null,
        round: pub?.round ?? 0,
        room: !!s?.room?.code,
        result: !!s?.match?.result,
        fieldLive: !!(pub?.fields || []).some((f) => f && f.live),
      };
    }).catch(() => ({}));
    if (pred(info)) return info;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function enterMatchAndPlayPrep(page) {
  await req(page, 'room.create', { mode: 'solo', difficulty: 'NORMAL', test: true, version: 'act2autochess', soloUnlimited: true });
  await page.waitForSelector('.rs-go:not(:disabled)', { timeout: 20000 });
  return null;
}

async function startMatchToPrep(page) {
  await req(page, 'room.start');
  await waitPhase(page, (s) => s.phase === 'INFO_CHECK', 'INFO_CHECK');
  await req(page, 'g.infoReady');
  await waitPhase(page, (s) => s.phase === 'BAND_DRAFT', 'BAND_DRAFT');
  await page.waitForSelector('[data-band]', { timeout: 15000 });
  const bandId = await page.evaluate(() => globalThis.document.querySelector('[data-band]')?.dataset.band);
  await req(page, 'g.band', { bandId });
  const next = await waitPhase(page, (s) => s.phase === 'PREP' || s.phase === 'CUSTOM_CHECK', 'CUSTOM_CHECK/PREP');
  if (next.phase === 'CUSTOM_CHECK') await req(page, 'g.diyBring', { slots: [] });
  await waitPhase(page, (s) => s.phase === 'PREP', 'PREP');
  await page.waitForSelector('.shopbar__item', { timeout: 20000 });
  await sleep(600);
}

async function deployChessAndFight(page, targetRound) {
  await req(page, 'g.test', { cmd: 'funds', args: { amount: 200 } });
  const chessId = await page.evaluate(() => {
    const { store, data } = globalThis.__SP__;
    const pub = store.get().match.public;
    const banned = new Set([...(pub?.disabledBonds || []), ...(pub?.bannedBonds || []), ...(pub?.soloUnselectedCore || [])]);
    return data.list('chess').find((x) => !x.isGolden && !x.isDiy && !x.isHidden && x.tier === 1 && !(x.bonds || []).some((b) => banned.has(b)))?.chessId;
  });
  if (chessId) {
    await req(page, 'g.test', { cmd: 'chess', args: { id: chessId } });
    const deploySpec = await page.evaluate((id) => {
      const { store, data } = globalThis.__SP__;
      const priv = store.get().match.private;
      const st = data.lookup('stages', store.get().match.public.stageId);
      const pc = [...(priv.hand || []), ...(priv.temp || [])].find((x) => x?.id === id);
      const used = new Set((priv.board || []).map((b) => `${b.row},${b.col}`));
      const rec = data.lookup('chess', id);
      const dt = st?.deployTiles?.normal;
      const pool = rec?.position === 'MELEE' ? (dt?.melee || []) : [...(dt?.rangedOnly || []), ...(dt?.melee || [])];
      const spot = pool.find(([r, c]) => !used.has(`${r},${c}`));
      return pc && spot ? { uid: pc.uid, row: spot[0], col: spot[1] } : null;
    }, chessId);
    if (deploySpec) {
      await req(page, 'g.move', { uid: deploySpec.uid, to: { area: 'board', row: deploySpec.row, col: deploySpec.col }, dir: 'RIGHT' });
    }
  }
  await req(page, 'g.ready', { ready: true });
  await waitPhase(page, (s) => s.phase === 'COMBAT' || s.round > targetRound || s.phase === 'PREP' && s.round >= targetRound + 1, 'COMBAT', 25000);
  await sleep(1200);
}

async function advanceBackToPrep(page, minRound) {
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const st = await page.evaluate(() => {
      const s = globalThis.__SP__.store.get();
      const pub = s.match.public;
      return { phase: pub?.phase, round: pub?.round || 0, choice: pub?.sp?.choice?.id || s.match.private?.choice?.id || null };
    });
    if (st.phase === 'PREP' && st.round >= minRound) return;
    if (st.phase === 'SP_DRAFT') {
      const picked = await page.evaluate(() => {
        const btn = globalThis.document.querySelector('.spov__card button, .choice-card button, .spov button');
        if (btn) { btn.click(); return true; }
        return false;
      });
      if (!picked) await sleep(200);
    }
    await sleep(200);
  }
}

async function finishMatchToLobby(page) {
  await req(page, 'g.test', { cmd: 'lp', args: { value: 0 } });
  await req(page, 'g.test', { cmd: 'round', args: { round: 2 } });
  await waitPhase(page, (s) => s.result, 'settlement', 30000);
  await page.click('.settle__next').catch(async () => {
    await page.click('[data-testid="settle-intro"]').catch(() => {});
    await page.waitForSelector('.settle__next', { timeout: 10000 });
    await page.click('.settle__next');
  });
  await page.waitForSelector('.settle__back', { timeout: 10000 });
  await page.click('.settle__back');
  await page.waitForSelector('.rs-exit', { timeout: 15000 });
  await page.click('.rs-exit');
  await page.waitForSelector('.lobby-dynamic-assistant[data-loaded]', { timeout: 20000 });
  await sleep(1200);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.chrome)) throw new Error(`Chrome not found at ${args.chrome}`);
  const saved = process.env.SP_TEST_MODE;
  process.env.SP_TEST_MODE = '1';
  const srv = await startServer({
    host: '127.0.0.1', port: 0, quiet: true, assetIndex: false,
    matchHost: { matchOptions: { botRehearsal: 0 } },
  });
  const browser = await puppeteer.launch({
    executablePath: args.chrome,
    headless: true,
    args: ['--no-sandbox', '--no-first-run', '--mute-audio', '--enable-unsafe-swiftshader', '--disable-backgrounding-occluded-windows'],
  });
  const results = {
    at: new Date().toISOString(),
    requestedTier: args.tier || 'default',
    checkpoints: [],
  };
  try {
    const pid = browser.process()?.pid ?? null;
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    const cdp = await page.createCDPSession();
    await page.evaluateOnNewDocument((tier) => {
      localStorage.setItem('sp.name', 'MemProfile');
      sessionStorage.setItem('sp.entered', '1');
      const cur = { lobbyIntro: false, ...(tier ? { memoryTier: tier } : {}) };
      localStorage.setItem('sp.pref.settings', JSON.stringify(cur));
    }, args.tier);

    // 1. lobby_cold
    await page.goto(srv.url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lobby-dynamic-assistant[data-loaded]', { timeout: 25000 });
    await sleep(1200);
    results.checkpoints.push(await sample('lobby_cold', page, cdp, pid));

    // 2. lobby_switch_6
    await page.click('button.home-tool[title="背景替换"]');
    await page.waitForSelector('.is-base-dyn[data-assistant-id]', { timeout: 10000 });
    const ids = await page.$$eval('.is-base-dyn[data-assistant-id]', (nodes) => nodes.map((n) => n.dataset.assistantId).slice(0, 6));
    for (const id of ids) {
      await page.click(`button[data-assistant-id="${id}"]`);
      await page.waitForFunction((v) => globalThis.document.querySelector('.lobby-dynamic-assistant')?.dataset.loaded === v, { timeout: 15000 }, id);
    }
    await page.keyboard.press('Escape');
    await sleep(1200);
    results.checkpoints.push(await sample('lobby_switch_6', page, cdp, pid));

    // 3. room_enter
    await enterMatchAndPlayPrep(page);
    await sleep(600);
    results.checkpoints.push(await sample('room_enter', page, cdp, pid));

    // 4. match_prep_1
    await startMatchToPrep(page);
    results.checkpoints.push(await sample('match_prep_1', page, cdp, pid));

    // 5. match_battle_1
    await deployChessAndFight(page, 1);
    results.checkpoints.push(await sample('match_battle_1', page, cdp, pid));

    // 6. match_battle_2
    await advanceBackToPrep(page, 2);
    await deployChessAndFight(page, 2);
    results.checkpoints.push(await sample('match_battle_2', page, cdp, pid));

    // 7. return_lobby_1
    await advanceBackToPrep(page, 3);
    await finishMatchToLobby(page);
    results.checkpoints.push(await sample('return_lobby_1', page, cdp, pid));

    // 8. tab_hidden (open real foreground tab to put `page` in true background visibility state)
    const bgTab = await browser.newPage();
    await bgTab.bringToFront();
    await sleep(2300);
    results.checkpoints.push(await sample('tab_hidden', page, cdp, pid));
    await bgTab.close();
    await page.bringToFront();
    await sleep(500);

    // 9. match_cycle_2
    await enterMatchAndPlayPrep(page);
    await startMatchToPrep(page);
    await deployChessAndFight(page, 1);
    results.checkpoints.push(await sample('match_cycle_2', page, cdp, pid));

    // 10. return_lobby_2
    await advanceBackToPrep(page, 2);
    await finishMatchToLobby(page);
    results.checkpoints.push(await sample('return_lobby_2', page, cdp, pid));

    if (args.out) {
      const outPath = path.isAbsolute(args.out) ? args.out : path.join(ROOT, args.out);
      mkdirSync(path.dirname(outPath), { recursive: true });
      writeFileSync(outPath, JSON.stringify(results, null, 2));
      console.log(`Saved profile to ${outPath}`);
    }
  } finally {
    await browser.close().catch(() => {});
    await srv.close().catch(() => {});
    if (saved === undefined) delete process.env.SP_TEST_MODE;
    else process.env.SP_TEST_MODE = saved;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
