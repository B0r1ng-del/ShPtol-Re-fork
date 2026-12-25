import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESOURCE_GROUPS,
  MIRROR_CANDIDATES,
  UPSTREAM_REPOS,
  probeAllMirrors,
  resolveMirrorSelection,
  buildDownloadCommands,
} from '../tools/launcher-catalog.mjs';
import { createLauncherServer, inspectStatus, parseProgressLine } from '../tools/launcher-server.mjs';
import { parseArgs as parseFetchArgs } from '../tools/fetch-assets.mjs';
import { parseArgs as parseLaunchArgs } from '../scripts/launch.mjs';
import { quickVerifyAssets } from '../tools/quick-verify-assets.mjs';
import { planCoverage } from '../tools/assets/download-coverage.mjs';
import {
  buildDistribution,
  candidateShardUrls,
  generateDistributionPlan,
  installDistribution,
  updateDistributionSources,
  validateIndex,
} from '../tools/assets/distribution.mjs';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('version packs: resume, failover, incremental repair and atomic validation', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sp-distribution-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'release'), client = join(dir, 'client');
  const data = randomBytes(400000);
  mkdirSync(join(dir, 'public/assets'), { recursive: true });
  const write = (name, value) => writeFileSync(join(dir, 'public/assets', name), value);
  write('a.bin', data);
  write('b.json', '1234');
  write('c.mp3', 'voice');
  let mode = 'interrupt';
  const calls = [];
  const http = createServer((req, res) => {
    const bytes = readFileSync(join(out, req.url.split('/').at(-1)));
    calls.push([req.url, req.headers.range]);
    if (req.url.startsWith('/bad/')) return res.writeHead(503).end();
    if (mode === 'interrupt') return res.end(bytes.subarray(0, 23000));
    if (mode === 'broken') return res.end(Buffer.alloc(bytes.length));
    if (req.headers.range && mode !== 'ignore-range') {
      const pos = Number(req.headers.range.slice(6, -1));
      res.writeHead(206, { 'Content-Range': 'bytes ' + pos + '-' + (bytes.length - 1) + '/' + bytes.length });
      return res.end(bytes.subarray(pos));
    }
    res.end(bytes);
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => http.close());
  const base = 'http://127.0.0.1:' + http.address().port;
  const plan = { version: 'one', sources: [base + '/bad/', base + '/ok/'], files: [
    {group:'ui',path:'assets/a.bin'}, {group:'ui',path:'assets/b.json'}, {group:'voice_cn',path:'assets/c.mp3'},
  ] };
  const doc = await buildDistribution(dir, plan, out);
  const install = (index, selected = ['ui']) => installDistribution(client, index, { selected, log() {} });
  const file = name => join(client, 'public/assets', name);
  await assert.rejects(install(doc), /Incomplete response/);
  assert.equal(existsSync(file('a.bin')), false);
  mode = 'normal';
  assert.deepEqual(await install(doc), { parts: 1, installed: 2 });
  assert.equal(calls.at(-1)[1], 'bytes=23000-');
  assert.deepEqual(readFileSync(file('a.bin')), data);
  assert.equal(existsSync(file('c.mp3')), false);
  calls.length = 0;
  assert.equal((await install(doc)).parts, 0);
  assert.equal(calls.length, 0);
  writeFileSync(file('b.json'), '4321');
  assert.equal((await install(doc)).installed, 1);
  write('b.json', 'v2');
  const next = await buildDistribution(dir, { ...plan, version: 'two' }, out);
  assert.equal(doc.parts[1].sha256, next.parts[1].sha256);
  mode = 'broken';
  await assert.rejects(install(next), /Checksum mismatch/);
  assert.equal(readFileSync(file('b.json'), 'utf8'), '1234');
  mode = 'interrupt';
  await assert.rejects(install(next), /Incomplete response/);
  mode = 'ignore-range';
  assert.equal((await install(next)).installed, 1);
  assert.equal(readFileSync(file('b.json'), 'utf8'), 'v2');
  write('d.mp3', 'voice');
  const shared = await buildDistribution(dir, { ...plan, files: [
    ...plan.files, {group:'voice_jp',path:'assets/d.mp3'},
  ] }, out);
  calls.length = 0;
  assert.deepEqual(await install(shared, ['voice_cn', 'voice_jp']), { parts: 1, installed: 2 });
  assert.equal(calls.length, 2, 'one unavailable mirror and one download for both groups');
  const fresh = join(dir, 'fresh');
  let active = 0, peak = 0;
  const result = await installDistribution(fresh, shared, { concurrency: 2, log() {}, fetcher: async (url, opts) => {
    peak = Math.max(peak, ++active);
    try { return await fetch(url, opts); } finally { active--; }
  } });
  assert.equal(peak, 2);
  assert.deepEqual(result, { parts: 2, installed: 4 });
  assert.deepEqual(readFileSync(join(fresh,'public/assets/a.bin')), data);
  // Run the real CLI as a launcher child with a synthetic, isolated project.
  const appRoot = join(dir, 'launcher');
  for (const sub of ['data','tools/assets','distribution']) mkdirSync(join(appRoot, sub), { recursive:true });
  copyFileSync(new URL('../tools/assets/distribution.mjs', import.meta.url), join(appRoot, 'tools/assets/distribution.mjs'));
  writeFileSync(join(appRoot, 'distribution/index.json'), JSON.stringify(shared));
  writeFileSync(join(appRoot, 'data/assets.json'), JSON.stringify({ stats:{files:2}, ui:['/assets/a.bin','/assets/b.json'] }));
  const app = createLauncherServer({ root: appRoot });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch('http://127.0.0.1:' + app.server.address().port + '/api/download/start', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({selected:['ui'],extractLocal:false}),
    });
    assert.equal(res.status, 202);
    const until = Date.now() + 15000;
    while (app.inspectStatus().task.running && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 60));
    const state = app.inspectStatus();
    assert.equal(state.task.exitCode, 0, 'complete index skips the unavailable legacy downloader');
    assert.equal(state.assets.missing, 0);
    assert.deepEqual(readFileSync(join(appRoot,'public/assets/a.bin')), data);
    assert.equal(existsSync(join(appRoot,'public/assets/c.mp3')), false);
  } finally { await app.close(); }
  const invalid = structuredClone(doc);
  invalid.parts[0].files[0].path = 'assets/../index.html';
  assert.throws(() => validateIndex(invalid), /Invalid asset path/);
  for (const badDataPath of ['data/assets.json', 'data/other.json', 'data/../package.json']) {
    const bad = structuredClone(doc);
    bad.parts[0].files[0].path = badDataPath;
    assert.throws(() => validateIndex(bad), /Invalid asset path/);
  }
  assert.deepEqual(buildDownloadCommands({ selected:['ui'], distribution:true, extractLocal:false }).commands.map(c=>c.id),
    ['distribution','verify']);
  assert.deepEqual(buildDownloadCommands({ selected:['ui'], sourceMode:'modelscope', distribution:true, extractLocal:true, hasClient:true }).commands.map(c=>c.id),
    ['distribution','verify']);
  assert.deepEqual(buildDownloadCommands({ selected:['maps','ui'], sourceMode:'local_github', distribution:true, extractLocal:true, hasClient:true }).commands.map(c=>c.id),
    ['fetch-assets','extract-local','verify']);
  assert.deepEqual(buildDownloadCommands({ selected:['maps','skins'], sourceMode:'local_github', distribution:true, extractLocal:true, hasClient:true }).commands.map(c=>c.id),
    ['distribution','fetch-assets','extract-local','verify']);
  calls.length = 0;
  const freshVoice = join(dir, 'fresh-voice');
  const voiceResult = await installDistribution(freshVoice, shared, { selected: ['voice_all'], log() {} });
  assert.deepEqual(voiceResult, { parts: 1, installed: 2 });
  assert.equal(readFileSync(join(freshVoice, 'public/assets/c.mp3'), 'utf8'), 'voice');
  assert.equal(readFileSync(join(freshVoice, 'public/assets/d.mp3'), 'utf8'), 'voice');
});

test('distribution proxy routing and plan generation enforce scope, allowlist and deduplication', async t => {
  const ghUrl = 'https://github.com/B0r1ng-del/ShPtol-Re-fork/releases/download/assets-v1/';
  assert.deepEqual(
    candidateShardUrls([ghUrl, 'https://assets.example.org/pack/', 'http://127.0.0.1:8080/p/'], 'abc.gz', 'https://gh-proxy.com'),
    [
      'https://gh-proxy.com/' + ghUrl + 'abc.gz',
      ghUrl + 'abc.gz',
      'https://assets.example.org/pack/abc.gz',
      'http://127.0.0.1:8080/p/abc.gz',
    ],
  );
  assert.throws(() => candidateShardUrls([ghUrl], 'abc.gz', 'http://insecure.example.com/'));

  const distWithLocal = buildDownloadCommands({
    selected: ['maps', 'ui', 'skins'],
    sourceMode: 'local_github',
    distribution: true,
    hasClient: true,
    extractLocal: true,
    useMirror: true,
    mirrorId: 'gh_proxy',
  });
  const distStep = distWithLocal.commands.find((c) => c.id === 'distribution');
  const localStep = distWithLocal.commands.find((c) => c.id === 'extract-local');
  assert.equal(distStep.args[2], 'skins');
  assert.ok(distStep.args.includes('--proxy-prefix=https://gh-proxy.com/'));
  assert.equal(distStep.env.SP_ASSET_SOURCE, 'mirror');
  assert.ok(localStep.args.includes('--skip-public-fetch'));

  const msPlan = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'sfx_bgm', 'voice_cn', 'local_fx_lobby'],
    sourceMode: 'modelscope',
    distribution: true,
    hasClient: true,
    extractLocal: true,
    useMirror: true,
    mirrorId: 'gh_proxy',
  });
  assert.equal(msPlan.sourceMode, 'modelscope');
  assert.deepEqual(msPlan.commands.map((c) => c.id), ['distribution', 'verify']);
  assert.ok(msPlan.commands[0].args.includes('--proxy-prefix=https://gh-proxy.com/'));

  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-plan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (rel, content) => {
    const full = join(dir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  };
  put('data/assets.json', JSON.stringify({
    ui: ['/assets/ui/menu.png', '/assets/ui/MENU.png', '/assets/ui/statistics/title-mask.svg', '/assets/ui/statistics/fonts.css', '/assets/ui/missing.png'],
    audio: ['/assets/audio/voice/cn/a.ogg', '/assets/audio/voice/jp/a.ogg', '/assets/audio/sfx/hit.ogg'],
    extra: ['/assets/enemy/e.png', '/assets/misc/unknown.png'],
  }));
  put('data/local-assets.json', JSON.stringify({ scene: ['/assets/local/scene/m01/scene.bin'] }));
  put('data/local-fx.json', JSON.stringify({ fx: ['/assets/local/fx/hit.png'] }));
  put('public/assets/ui/menu.png', 'png');
  put('public/assets/ui/statistics/title-mask.svg', '<svg/>');
  put('public/assets/ui/statistics/fonts.css', '@font-face{}');
  put('public/assets/audio/voice/cn/a.ogg', 'cn');
  put('public/assets/audio/voice/jp/a.ogg', 'jp');
  put('public/assets/audio/sfx/hit.ogg', 'sfx');
  put('public/assets/enemy/e.png', 'enemy');
  put('public/assets/misc/unknown.png', 'misc');
  put('public/fonts/ui.woff2', 'font');
  put('public/assets/local/scene/m01/scene.bin', 'scene');
  put('public/assets/local/scene/m01/lm0.png', 'lightmap');
  put('public/assets/local/fx/hit.png', 'fx');
  put('public/assets/ui/native-autochess/layout.json', '{}');
  put('public/assets/lobby/catalog.json', '{}');
  put('public/assets/regulation-ui-20261110/battle-themes/ac_n_initial.json', '{}');
  put('public/assets/prof/class/guard.png', 'png');
  put('public/assets/briefing/bg.png', 'png');
  put('public/css/battle-shop-ui/20261030-r1/resources/assets/shop.webp', 'webp');
  put('public/css/battle-shop-ui/20261030-r1/resources/assets/evil.css', 'css');
  put('public/startup/login-rebuild-20261102/bg.png', 'png');
  put('public/startup/login-rebuild-20261102/evil.js', 'js');
  put('public/assets/audio/bgm/faction_a.ogg', 'bgm');
  put('public/assets/char/a.webp', 'char');
  put('public/assets/spine/a.skel', 'skel');
  put('public/assets/skins/skip.png', 'skin');

  const pub = await generateDistributionPlan(dir, { version: 'v1', sources: [ghUrl], scope: 'public' });
  assert.equal(pub.summary.scope, 'public');
  assert.equal(pub.summary.totalFiles, 6);
  assert.equal(pub.summary.estimatedParts, 5);
  assert.deepEqual(pub.summary.skipped, [
    { path: 'assets/ui/statistics/title-mask.svg', reason: 'disallowed' },
    { path: 'assets/ui/statistics/fonts.css', reason: 'disallowed' },
    { path: 'assets/misc/unknown.png', reason: 'unmapped' },
  ]);
  assert.deepEqual(pub.summary.missing, [{ path: 'assets/ui/missing.png', reason: 'missing' }]);
  assert.equal(pub.plan.files.some((f) => f.path.includes('local/') || f.path.includes('skins/') || f.path.startsWith('data/')), false);

  const full = await generateDistributionPlan(dir, { version: 'v1', sources: [ghUrl], scope: 'full' });
  assert.equal(full.summary.scope, 'full');
  assert.equal(full.summary.totalFiles, 22);
  assert.equal(full.summary.estimatedParts, 8);
  assert.ok(full.plan.files.some((f) => f.group === 'maps' && f.path === 'data/local-assets.json'));
  assert.ok(full.plan.files.some((f) => f.group === 'local_fx_lobby' && f.path === 'data/local-fx.json'));
  assert.ok(full.plan.files.some((f) => f.group === 'skins' && f.path === 'assets/skins/skip.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'maps' && f.path === 'assets/local/scene/m01/scene.bin'));
  assert.ok(full.plan.files.some((f) => f.group === 'maps' && f.path === 'assets/local/scene/m01/lm0.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'local_fx_lobby' && f.path === 'assets/local/fx/hit.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'local_fx_lobby' && f.path === 'assets/lobby/catalog.json'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'assets/ui/native-autochess/layout.json'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'assets/regulation-ui-20261110/battle-themes/ac_n_initial.json'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'assets/prof/class/guard.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'assets/briefing/bg.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'css/battle-shop-ui/20261030-r1/resources/assets/shop.webp'));
  assert.ok(full.plan.files.some((f) => f.group === 'ui' && f.path === 'startup/login-rebuild-20261102/bg.png'));
  assert.ok(full.plan.files.some((f) => f.group === 'sfx_bgm' && f.path === 'assets/audio/bgm/faction_a.ogg'));
  assert.ok(full.plan.files.some((f) => f.group === 'chibis' && f.path === 'assets/char/a.webp'));
  assert.ok(full.plan.files.some((f) => f.group === 'chibis' && f.path === 'assets/spine/a.skel'));
  assert.equal(full.plan.files.some((f) => f.path.includes('evil.')), false);
});

test('distribution builds and installs root local manifests and skins group end-to-end', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-rootdata-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const src = join(dir, 'src'), out = join(dir, 'release'), client = join(dir, 'client');
  mkdirSync(join(src, 'data'), { recursive: true });
  mkdirSync(join(src, 'public/assets/skins/char_a'), { recursive: true });
  mkdirSync(join(src, 'public/assets/audio/voice/jp'), { recursive: true });
  writeFileSync(join(src, 'data/local-assets.json'), JSON.stringify({ groups: { g1: ['/assets/a.png'] } }));
  writeFileSync(join(src, 'data/local-fx.json'), JSON.stringify({ count: 1, effects: { e1: {} } }));
  writeFileSync(join(src, 'public/assets/skins/char_a/i.png'), 'skin-bytes');
  writeFileSync(join(src, 'public/assets/audio/voice/jp/v.ogg'), 'jp-bytes');
  const http = createServer((req, res) => {
    const file = join(out, req.url.split('/').at(-1));
    if (!existsSync(file)) return res.writeHead(404).end();
    res.end(readFileSync(file));
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => http.close());
  const base = 'http://127.0.0.1:' + http.address().port;
  const doc = await buildDistribution(src, {
    version: 'v-rootdata',
    sources: [base + '/'],
    files: [
      { group: 'maps', path: 'data/local-assets.json' },
      { group: 'local_fx_lobby', path: 'data/local-fx.json' },
      { group: 'skins', path: 'assets/skins/char_a/i.png' },
      { group: 'voice_jp', path: 'assets/audio/voice/jp/v.ogg' },
    ],
  }, out);
  const res = await installDistribution(client, doc, { selected: ['maps', 'local_fx_lobby', 'skins'], log() {} });
  assert.deepEqual(res, { parts: 3, installed: 3 });
  assert.deepEqual(JSON.parse(readFileSync(join(client, 'data/local-assets.json'), 'utf8')), { groups: { g1: ['/assets/a.png'] } });
  assert.deepEqual(JSON.parse(readFileSync(join(client, 'data/local-fx.json'), 'utf8')), { count: 1, effects: { e1: {} } });
  assert.equal(readFileSync(join(client, 'public/assets/skins/char_a/i.png'), 'utf8'), 'skin-bytes');
  assert.equal(existsSync(join(client, 'public/assets/audio/voice/jp/v.ogg')), false);

  // Verify launcher marks modelscope mode complete when selected 6 groups are ready even if voice_jp is unselected.
  for (const sub of ['data', 'tools/assets', 'distribution']) mkdirSync(join(client, sub), { recursive: true });
  copyFileSync(new URL('../tools/assets/distribution.mjs', import.meta.url), join(client, 'tools/assets/distribution.mjs'));
  writeFileSync(join(client, 'distribution/index.json'), JSON.stringify(doc));
  writeFileSync(join(client, 'data/assets.json'), JSON.stringify({
    stats: { files: 1 },
    audio: ['/assets/audio/voice/jp/v.ogg'],
  }));
  const app = createLauncherServer({ root: client });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const startRes = await fetch('http://127.0.0.1:' + app.server.address().port + '/api/download/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceMode: 'modelscope', selected: ['maps', 'local_fx_lobby', 'skins'] }),
    });
    assert.equal(startRes.status, 202);
    const startBody = await startRes.json();
    assert.equal(startBody.plan.sourceMode, 'modelscope');
    assert.equal(startBody.plan.commands.length, 2);
    const until = Date.now() + 15000;
    while (app.inspectStatus().task.running && Date.now() < until) await new Promise(r => setTimeout(r, 50));
    const st = app.inspectStatus();
    assert.equal(st.task.exitCode, 0);
    assert.equal(st.task.partial, false);
    assert.equal(st.groupStatus.skins, 'ready');
    assert.equal(st.assets.missing, 1);
  } finally {
    await app.close();
  }
});

test('missing report distinguishes planned, locally routed and absent jobs', () => {
  const paths = ['/assets/a.png', '/assets/b.skel', '/assets/c.png', '/assets/d%20e.png', '/assets/a.png'];
  const leaves = [{ leaf: { alts: [{rel:'a.png'}, {rel:'d e.png'}] } }];
  const models = new Map([['b', { skel:{rel:'b.skel'}, atlas:{rel:'b.atlas'}, pngs:[] }]]);
  assert.deepEqual(planCoverage(paths, leaves, models, () => true), {
    planned: [paths[0], paths[3]], localOnly: [paths[1]], outsidePlan: [paths[2]],
  });
});

test('launcher catalog marks maps, chibis and ui as critical and defaults to 6 groups plus optional skins', () => {
  const criticalIds = RESOURCE_GROUPS.filter((g) => g.importance === 'critical').map((g) => g.id).sort();
  assert.deepEqual(criticalIds, ['chibis', 'maps', 'ui']);
  const defaultIds = RESOURCE_GROUPS.filter((g) => g.defaultSelected).map((g) => g.id).sort();
  assert.deepEqual(defaultIds, ['chibis', 'local_fx_lobby', 'maps', 'sfx_bgm', 'ui', 'voice_cn']);
  assert.ok(RESOURCE_GROUPS.some((g) => g.id === 'skins' && g.defaultSelected === false));
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'direct'));
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'gh_proxy'));
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'custom' && m.requiresInput));
});

test('probeAllMirrors ranks reachable mirrors by latency and recommends fastest', async () => {
  const delays = new Map([
    ['raw.githubusercontent.com', 90],
    ['cdn.jsdelivr.net', 45],
    ['gh-proxy.com', 20],
    ['ghfast.top', 0],
  ]);
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    if (host === 'ghfast.top') throw new Error('ECONNREFUSED');
    const ms = delays.get(host) ?? 30;
    await new Promise((r) => setTimeout(r, ms));
    return { ok: true, status: 200 };
  };
  const result = await probeAllMirrors({ fetchImpl, timeoutMs: 2000 });
  assert.equal(result.recommendedId, 'gh_proxy');
  assert.equal(result.mirrors[0].id, 'gh_proxy');
  assert.equal(result.mirrors[0].recommended, true);
  const failed = result.mirrors.find((m) => m.id === 'ghfast');
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'fail');
});

test('resolveMirrorSelection validates custom HTTPS prefix', () => {
  assert.throws(() => resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: '' }));
  assert.throws(() => resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: 'http://insecure.example.com/' }));
  const ok = resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: 'https://mirror.example.com' });
  assert.equal(ok.source, 'mirror');
  assert.equal(ok.proxyPrefix, 'https://mirror.example.com/');
});

test('buildDownloadCommands generates transparent commands from selections', () => {
  assert.throws(() => buildDownloadCommands({ selected: [] }));
  const plan = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'voice_jp', 'voice_all'],
    useMirror: true,
    mirrorId: 'gh_proxy',
    hasClient: true,
  });
  assert.equal(plan.commands[0].id, 'fetch-assets');
  assert.match(plan.commands[0].displayCmd, /--add-only/);
  assert.match(plan.commands[0].displayCmd, /--asset-source=mirror/);
  assert.match(plan.commands[0].displayCmd, /--proxy-prefix=https:\/\/gh-proxy\.com\//);
  assert.match(plan.commands[0].displayCmd, /--voice-lang=jp/);
  assert.match(plan.commands[0].displayCmd, /--voice-all/);
  assert.equal(plan.commands[1].id, 'extract-local');
  assert.ok(plan.commands[1].args.includes('--skip-public-fetch'));
  assert.equal(plan.commands[2].id, 'verify');

  const skipped = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'sfx_bgm'],
    hasClient: false,
    skipNetwork: true,
  });
  assert.ok(!skipped.commands.some((c) => c.id === 'fetch-assets'));
  assert.equal(skipped.commands[0].id, 'verify');

  const onlineOnly = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'sfx_bgm'],
    hasClient: true,
    extractLocal: false,
  });
  assert.equal(onlineOnly.commands[0].id, 'fetch-assets');
  assert.ok(!onlineOnly.commands.some((c) => c.id === 'extract-local'));
  assert.equal(onlineOnly.commands[1].id, 'verify');
});

test('UPSTREAM_REPOS lists the four unpacked GitHub repositories and parseProgressLine tracks sub-steps', () => {
  const names = UPSTREAM_REPOS.map((r) => r.name);
  assert.deepEqual(names, ['ArknightsGameResource', 'ArknightsResource', 'Ark-Models', 'ArknightsAssets2']);

  assert.deepEqual(parseProgressLine('[1/8] core: python extract.py --game ...'), {
    subIndex: 1,
    subTotal: 8,
    subStep: 'core',
    subDetail: '[1/8] core: python extract.py --game ...',
  });
  assert.deepEqual(parseProgressLine('[8/8] extras: python extract-ui-extras.py'), {
    subIndex: 8,
    subTotal: 8,
    subStep: 'extras',
    subDetail: '[8/8] extras: python extract-ui-extras.py',
  });
  assert.equal(parseProgressLine('plain output line'), null);
});

test('quickVerifyAssets reports present and missing manifest entries fast', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-qv-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'public', 'assets', 'ui'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'public', 'assets', 'ui', 'a.png'), 'x');
    fs.writeFileSync(path.join(tmp, 'data', 'assets.json'), JSON.stringify({
      stats: { files: 2, bytes: 10 },
      ui: { a: '/assets/ui/a.png', b: '/assets/ui/b.png' },
    }));
    const res = quickVerifyAssets(tmp);
    assert.equal(res.hasAssetsManifest, true);
    assert.equal(res.total, 2);
    assert.equal(res.present, 1);
    assert.equal(res.missing, 1);
    assert.equal(res.allPublicPresent, false);
    assert.equal(res.groupStatus.ui, 'partial');
    assert.deepEqual(res.sampleMissing, ['/assets/ui/b.png']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('launcher permits play with 1400 missing files, including during a download, and exports the complete list', async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-partial-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, data) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
  };
  for (const name of ['server/index.js', 'public/index.html', 'public/js/main.js']) put(name, 'test');
  assert.equal(inspectStatus(root).readyToPlay, true);
  const paths = Array.from({ length: 1400 }, (_, i) => '/assets/ui/' + i + '.png');
  put('public/assets/ui/0.png', '');
  put('public/assets/ui/1.png/nested', 'not an image');
  put('public/fonts/test font.ttf', 'fixture');
  put('data/assets.json', JSON.stringify({ stats: { files: 1401 }, ui: paths, font: '/fonts/test%20font.ttf' }));
  const s = inspectStatus(root, { taskState: { running: true } });
  assert.equal(s.readyToPlay, true);
  assert.equal(s.assets.missing, 1400);
  assert.equal(s.assets.present, 1);
  assert.equal(s.assets.allPresent, false);
  assert.equal(s.assets.sampleMissing.length, 10);
  const app = createLauncherServer({ root });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const report = await fetch('http://127.0.0.1:' + app.server.address().port + '/api/assets/missing').then(r => r.json());
    assert.deepEqual(report.paths, paths);
    assert.deepEqual(report.coverage.unclassified, paths);
    assert.equal(report.buckets.ui.missing, 1400);
  } finally { await app.close(); }
});

test('fetch-assets and launch parseArgs accept launcher flags', () => {
  const f = parseFetchArgs(['--asset-source=mirror', '--proxy-prefix=https://ghfast.top/']);
  assert.equal(f.source, 'mirror');
  assert.equal(f.proxyPrefix, 'https://ghfast.top/');
  const l = parseLaunchArgs(['--ui', '--no-open']);
  assert.equal(l.ui, true);
  assert.equal(l.open, false);
  const l2 = parseLaunchArgs(['--no-ui']);
  assert.equal(l2.noUi, true);
});

test('launcher server serves UI, catalog, status and mirror probe API', async () => {
  const app = createLauncherServer({
    fetchImpl: async () => ({ ok: true, status: 200 }),
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const html = await fetch(`${base}/`).then((r) => r.text());
    assert.match(html, /卫戍协议：盟约/);
    assert.match(html, /CMD · 命令输出终端/);

    const catalog = await fetch(`${base}/api/catalog`).then((r) => r.json());
    assert.equal(catalog.resources.length, RESOURCE_GROUPS.length);

    const status = await fetch(`${base}/api/status`).then((r) => r.json());
    assert.equal(typeof status.readyToPlay, 'boolean');
    assert.equal(typeof status.version, 'string');

    const probeRes = await fetch(`${base}/api/mirrors/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customPrefix: 'https://mirror.example.com/' }),
    }).then((r) => r.json());
    assert.ok(Array.isArray(probeRes.mirrors));
    assert.ok(probeRes.recommendedId);

    const badProbe = await fetch(`${base}/api/mirrors/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customPrefix: 'http://bad.example.com/' }),
    });
    assert.equal(badProbe.status, 400);
  } finally {
    await app.close();
  }
});

test('stall timeout aborts hung stream quickly and resumes via Range', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-stall-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'release'), client = join(dir, 'client');
  mkdirSync(join(dir, 'public/assets'), { recursive: true });
  const payload = randomBytes(40000);
  writeFileSync(join(dir, 'public/assets/stall.bin'), payload);
  let reqCount = 0;
  let heldRes = null;
  const http = createServer((req, res) => {
    const bytes = readFileSync(join(out, req.url.split('/').at(-1)));
    reqCount++;
    if (reqCount === 1) {
      res.writeHead(200, { 'Content-Length': String(bytes.length) });
      res.write(bytes.subarray(0, 8192));
      heldRes = res;
      req.on('close', () => { if (heldRes === res) heldRes = null; });
      return;
    }
    if (req.headers.range) {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
      const start = Number(m[1]);
      const end = m[2] ? Number(m[2]) : bytes.length - 1;
      res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` });
      return res.end(bytes.subarray(start, end + 1));
    }
    res.end(bytes);
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => { heldRes?.destroy(); http.close(); });
  const base = 'http://127.0.0.1:' + http.address().port;
  const doc = await buildDistribution(dir, {
    version: 'stall-test',
    sources: [base + '/'],
    files: [{ group: 'ui', path: 'assets/stall.bin' }],
  }, out);
  const logs = [];
  const startedAt = Date.now();
  const res = await installDistribution(client, doc, {
    selected: ['ui'],
    stallTimeoutMs: 120,
    progressIntervalMs: 0,
    log: (line) => logs.push(line),
  });
  const elapsed = Date.now() - startedAt;
  assert.deepEqual(res, { parts: 1, installed: 1 });
  assert.ok(elapsed < 5000, `expected fast stall recovery, got ${elapsed}ms`);
  assert.ok(logs.some((l) => l.includes('[retry]') && l.includes('Stall timeout')));
  assert.ok(reqCount >= 2);
  assert.deepEqual(readFileSync(join(client, 'public/assets/stall.bin')), payload);
});

test('chunked Range downloads run concurrently, resume from meta, clean up and emit parseable progress', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-chunk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'release'), client = join(dir, 'client');
  mkdirSync(join(dir, 'public/assets'), { recursive: true });
  const payload = randomBytes(300 * 1024);
  writeFileSync(join(dir, 'public/assets/big.bin'), payload);
  let active = 0, peak = 0;
  let failAfterChunks = true;
  const seenRanges = [];
  const servedAfterFail = [];
  const http = createServer((req, res) => {
    const bytes = readFileSync(join(out, req.url.split('/').at(-1)));
    const range = req.headers.range;
    seenRanges.push(range || '');
    if (!failAfterChunks) servedAfterFail.push(range || '');
    const m = /^bytes=(\d+)-(\d+)$/.exec(range || '');
    if (!m) return res.writeHead(200).end(bytes);
    const start = Number(m[1]);
    const end = Math.min(bytes.length - 1, Number(m[2]));
    if (failAfterChunks && start >= 128 * 1024) {
      return res.writeHead(503).end();
    }
    active++;
    peak = Math.max(peak, active);
    setTimeout(() => {
      active--;
      res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${bytes.length}` });
      res.end(bytes.subarray(start, end + 1));
    }, 35);
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => http.close());
  const base = 'http://127.0.0.1:' + http.address().port;
  const doc = await buildDistribution(dir, {
    version: 'chunk-test',
    sources: [base + '/'],
    files: [{ group: 'ui', path: 'assets/big.bin' }],
  }, out);
  const logs = [];
  await assert.rejects(() => installDistribution(client, doc, {
    selected: ['ui'],
    chunkBytes: 64 * 1024,
    rangeConcurrency: 3,
    stallTimeoutMs: 500,
    progressIntervalMs: 50,
    log: (line) => logs.push(line),
  }));
  const sha = doc.parts[0].sha256;
  const metaPath = join(client, '.cache/distribution', sha + '.part.json');
  const partPath = join(client, '.cache/distribution', sha + '.part');
  assert.equal(existsSync(partPath), true);
  assert.equal(existsSync(metaPath), true);
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  assert.ok(meta.done.includes(0) && meta.done.includes(1));
  assert.ok(seenRanges.some((r) => /^bytes=0-\d+$/.test(r)));
  const progressLines = logs.filter((l) => l.startsWith('[progress]'));
  assert.ok(progressLines.length >= 1, 'expected at least one [progress] line');
  const parsed = parseProgressLine(progressLines[0]);
  assert.equal(parsed?.subTotal, 100);
  assert.match(parsed?.subStep || '', /MiB\/s/);

  failAfterChunks = false;
  peak = 0;
  const res = await installDistribution(client, doc, {
    selected: ['ui'],
    chunkBytes: 64 * 1024,
    rangeConcurrency: 3,
    stallTimeoutMs: 500,
    progressIntervalMs: 50,
    log: (line) => logs.push(line),
  });
  assert.deepEqual(res, { parts: 1, installed: 1 });
  assert.ok(peak >= 2, `expected concurrent Range requests >= 2, got ${peak}`);
  assert.equal(servedAfterFail.some((r) => /^bytes=0-/.test(r)), false, 'chunk 0 should not be re-downloaded');
  assert.equal(existsSync(partPath), false);
  assert.equal(existsSync(metaPath), false);
  assert.deepEqual(readFileSync(join(client, 'public/assets/big.bin')), payload);
});

test('chunked download falls back smoothly to single 200 stream when server ignores Range', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-norange-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'release'), client = join(dir, 'client');
  mkdirSync(join(dir, 'public/assets'), { recursive: true });
  const payload = randomBytes(200 * 1024);
  writeFileSync(join(dir, 'public/assets/norange.bin'), payload);
  let calls = 0;
  const http = createServer((req, res) => {
    calls++;
    const bytes = readFileSync(join(out, req.url.split('/').at(-1)));
    res.writeHead(200, { 'Content-Length': String(bytes.length) });
    res.end(bytes);
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => http.close());
  const base = 'http://127.0.0.1:' + http.address().port;
  const doc = await buildDistribution(dir, {
    version: 'norange-test',
    sources: [base + '/'],
    files: [{ group: 'ui', path: 'assets/norange.bin' }],
  }, out);
  const res = await installDistribution(client, doc, {
    selected: ['ui'],
    chunkBytes: 64 * 1024,
    rangeConcurrency: 3,
    progressIntervalMs: 0,
    log() {},
  });
  assert.deepEqual(res, { parts: 1, installed: 1 });
  assert.equal(calls, 1);
  assert.deepEqual(readFileSync(join(client, 'public/assets/norange.bin')), payload);
});

test('candidateShardUrls fallbackProxies and updateDistributionSources keep non-GitHub direct and validate URLs', async t => {
  const msUrl = 'https://www.modelscope.cn/datasets/owner/ds/resolve/master/assets-v1/';
  const ghUrl = 'https://github.com/B0r1ng-del/ShPtol-Re-fork/releases/download/assets-v1/';
  assert.deepEqual(
    candidateShardUrls([msUrl, ghUrl], 'abc.gz', 'https://gh-proxy.com/', {
      fallbackProxies: ['https://gh-proxy.com/', 'https://ghfast.top/', ''],
    }),
    [
      msUrl + 'abc.gz',
      'https://gh-proxy.com/' + ghUrl + 'abc.gz',
      ghUrl + 'abc.gz',
      'https://ghfast.top/' + ghUrl + 'abc.gz',
    ],
  );

  const dir = mkdtempSync(join(tmpdir(), 'sp-dist-sources-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const indexPath = join(dir, 'index.json');
  writeFileSync(indexPath, JSON.stringify({
    format: 1,
    version: 'v1',
    sources: [ghUrl],
    parts: [{
      group: 'ui',
      sha256: 'a'.repeat(64),
      bytes: 10,
      files: [{ path: 'assets/a.png', bytes: 10, sha256: 'b'.repeat(64) }],
    }],
  }));
  const updated = await updateDistributionSources(indexPath, [
    'https://www.modelscope.cn/datasets/owner/ds/resolve/master/assets-v1',
    ghUrl,
    msUrl,
  ]);
  assert.deepEqual(updated.sources, [msUrl, ghUrl]);
  assert.deepEqual(JSON.parse(readFileSync(indexPath, 'utf8')).sources, [msUrl, ghUrl]);
  await assert.rejects(() => updateDistributionSources(indexPath, ['http://insecure.example.com/']), /HTTPS/);
});

test('probeAllMirrors in distribution mode disables jsDelivr and probes real shard URLs', async () => {
  const primaryUrl = 'https://www.modelscope.cn/datasets/owner/ds/resolve/master/assets-v1/tiny.gz';
  const githubUrl = 'https://github.com/B0r1ng-del/ShPtol-Re-fork/releases/download/assets-v1/tiny.gz';
  const probedUrls = [];
  const fetchImpl = async (url) => {
    probedUrls.push(url);
    return { ok: true, status: 200 };
  };
  const result = await probeAllMirrors({
    distributionProbe: { primaryUrl, githubUrl },
    fetchImpl,
    timeoutMs: 2000,
  });
  const jsdelivr = result.mirrors.find((m) => m.id === 'jsdelivr');
  assert.equal(jsdelivr.disabledForDistribution, true);
  assert.equal(jsdelivr.ok, false);
  assert.equal(jsdelivr.message, '不适用于版本分片');
  assert.equal(probedUrls.includes(primaryUrl), true);
  assert.equal(probedUrls.includes('https://gh-proxy.com/' + githubUrl), true);
  assert.equal(probedUrls.includes('https://ghfast.top/' + githubUrl), true);
  assert.equal(probedUrls.some((u) => u.includes('cdn.jsdelivr.net')), false);

  const distCmd = buildDownloadCommands({
    selected: ['ui'],
    distribution: true,
    extractLocal: false,
    useMirror: true,
    mirrorId: 'gh_proxy',
  }).commands.find((c) => c.id === 'distribution');
  assert.ok(distCmd.args.includes('--fallback-proxies=https://ghfast.top/'));

  probedUrls.length = 0;
  const primaryRes = await probeAllMirrors({
    distributionProbe: { primaryUrl, githubUrl },
    primaryOnly: true,
    fetchImpl,
    timeoutMs: 2000,
  });
  assert.equal(primaryRes.primaryOnly, true);
  assert.deepEqual(probedUrls, [primaryUrl]);
  assert.equal(primaryRes.mirrors.find((m) => m.id === 'direct').ok, true);
  assert.equal(primaryRes.mirrors.find((m) => m.id === 'gh_proxy').message, '展开后测速');
  assert.equal(primaryRes.mirrors.find((m) => m.id === 'jsdelivr').disabledForDistribution, true);
});
