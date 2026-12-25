// Trusted inventory shipped with the app. Mirrors supply bytes only, never paths.
import fs from 'node:fs';
import { mkdir, open, rename, unlink, lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createGzip, createGunzip } from 'node:zlib';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const INDEX = 'distribution/index.json';
const MiB = 1024 * 1024;
const groups = ['ui', 'maps', 'chibis', 'sfx_bgm', 'local_fx_lobby', 'voice_cn', 'voice_jp', 'voice_all', 'skins'];
const sha = () => createHash('sha256');
const digest = /^[a-f0-9]{64}$/;
const allowed = /\.(?:png|webp|jpg|jpeg|ogg|mp3|m4a|wav|woff2?|ttf|otf|atlas|skel|json|obj|bin|webm|mp4)$/i;
const positive = n => Number.isSafeInteger(n) && n > 0;
function check(ok, message) { if (!ok) throw new Error(message); }
async function stat(p) {
  try { return await lstat(p); } catch (err) { if (err.code !== 'ENOENT') throw err; return null; }
}
async function hashFile(file) {
  const h = sha();
  for await (const buf of fs.createReadStream(file)) h.update(buf);
  return h.digest('hex');
}
const GITHUB_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'objects.githubusercontent.com']);
const FULL_SCAN_DIRS = [
  'assets/local',
  'assets/ui',
  'assets/lobby',
  'assets/regulation-ui-20261110',
  'assets/prof/class',
  'assets/briefing',
  'css/battle-shop-ui/20261030-r1/resources/assets',
  'startup/login-rebuild-20261102',
  'assets/audio/bgm',
  'assets/audio/sfx',
  'assets/char',
  'assets/spine',
  'assets/skins',
];
const ALLOWED_ROOT_DATA_FILES = new Set(['data/local-assets.json', 'data/local-fx.json']);
const MIN_STALL_MS = 50;
const DEFAULT_STALL_MS = 15000;
const DEFAULT_CHUNK_BYTES = 4 * MiB;
const DEFAULT_RANGE_CONCURRENCY = 3;
const DEFAULT_PROGRESS_INTERVAL_MS = 2000;
const ALLOWED_PATH_PREFIX = /^(?:assets\/|fonts\/|css\/battle-shop-ui\/20261030-r1\/resources\/assets\/|startup\/login-rebuild-20261102\/)/;
function isAllowedAssetPath(name) {
  if (typeof name === 'string' && ALLOWED_ROOT_DATA_FILES.has(name)) return true;
  return typeof name === 'string' && ALLOWED_PATH_PREFIX.test(name) && allowed.test(name)
    && name.split('/').every(p => p && !/^[.]|[. ]$|[\\:%?#\x00-\x1f]|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(p));
}
function checkName(name, names) {
  check(isAllowedAssetPath(name), 'Invalid asset path: ' + name);
  const id = name.normalize('NFC').toLowerCase();
  check(!names.has(id), 'Duplicate asset: ' + name);
  names.add(id);
}
async function target(root, name) {
  const isRootData = ALLOWED_ROOT_DATA_FILES.has(name);
  const base = isRootData ? root : path.join(root, 'public');
  let dir = base;
  for (const segment of ['.', ...name.split('/').slice(0, -1)]) {
    dir = path.join(dir, segment);
    const info = await stat(dir);
    check(!info || info.isDirectory(), 'Unsafe asset directory: ' + dir);
  }
  const dest = path.join(base, name);
  const info = await stat(dest);
  check(!info || info.isFile(), 'Unsafe asset destination: ' + name);
  return { dest, info };
}
function sourceUrl(raw) {
  const u = new URL(raw);
  check((u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)))
    && !u.search && !u.hash && !u.username && !u.password, 'Use HTTPS or loopback sources');
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u;
}
function normalizeProxy(prefix = '') {
  const trimmed = String(prefix || '').trim();
  if (!trimmed) return '';
  const u = new URL(trimmed);
  check(u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash,
    'Proxy prefix must be an HTTPS URL without credentials, query or fragment');
  return u.href.endsWith('/') ? u.href : u.href + '/';
}
function isGithubHost(host) {
  return GITHUB_HOSTS.has(String(host || '').toLowerCase());
}
export function candidateShardUrls(sources, fileName, proxyPrefix = '', { fallbackProxies = [] } = {}) {
  const proxy = normalizeProxy(proxyPrefix);
  const fallbacks = [];
  const seenProxy = new Set(proxy ? [proxy] : []);
  for (const rawFb of fallbackProxies || []) {
    const fb = normalizeProxy(rawFb);
    if (fb && !seenProxy.has(fb)) {
      seenProxy.add(fb);
      fallbacks.push(fb);
    }
  }
  const out = [];
  const seen = new Set();
  const push = (href) => {
    if (!seen.has(href)) {
      seen.add(href);
      out.push(href);
    }
  };
  for (const src of sources) {
    const directUrl = new URL(fileName, sourceUrl(src));
    if (directUrl.protocol === 'https:' && isGithubHost(directUrl.host)) {
      if (proxy) push(proxy + directUrl.href);
      push(directUrl.href);
      for (const fb of fallbacks) push(fb + directUrl.href);
    } else {
      push(directUrl.href);
    }
  }
  return out;
}

export async function updateDistributionSources(indexPath, sources) {
  check(Array.isArray(sources) && sources.length > 0, 'At least one source URL is required');
  const normalized = [];
  const seen = new Set();
  for (const raw of sources) {
    const href = sourceUrl(raw).href;
    if (!seen.has(href)) {
      seen.add(href);
      normalized.push(href);
    }
  }
  const doc = JSON.parse(await readFile(indexPath, 'utf8'));
  doc.sources = normalized;
  validateIndex(doc);
  const tmp = indexPath + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, JSON.stringify(doc, null, 2) + '\n', { flag: 'wx' });
    await rename(tmp, indexPath);
  } finally {
    await unlink(tmp).catch(() => {});
  }
  return doc;
}
export function classifyDistributionPath(rel) {
  const p = String(rel || '');
  if (p === 'data/local-assets.json') return 'maps';
  if (p === 'data/local-fx.json') return 'local_fx_lobby';
  if (p.startsWith('assets/skins/')) return 'skins';
  if (p.startsWith('assets/audio/voice/cn/')) return 'voice_cn';
  if (p.startsWith('assets/audio/voice/jp/')) return 'voice_jp';
  if (p.startsWith('assets/audio/')) return 'sfx_bgm';
  if (p.startsWith('assets/map/') || p.startsWith('assets/scene/') || p.startsWith('assets/tiles/')
    || p.startsWith('assets/local/scene/') || p.startsWith('assets/local/map/') || p.startsWith('assets/local/tiles/')) {
    return 'maps';
  }
  if (p.startsWith('assets/spine/') || p.startsWith('assets/char/') || p.startsWith('assets/enemy/')
    || p.startsWith('assets/token/') || p.startsWith('assets/local/char/')
    || p.startsWith('assets/local/spine/') || p.startsWith('assets/local/projectiles/')) {
    return 'chibis';
  }
  if (p.startsWith('assets/local/fx/') || p.startsWith('assets/local/assistant/')
    || p.startsWith('assets/local/mesh/') || p.startsWith('assets/local/cc4-arclight/')
    || p.startsWith('assets/local/sp-crisis-') || p.startsWith('assets/lobby/')) {
    return 'local_fx_lobby';
  }
  if (p.startsWith('assets/ui/') || p.startsWith('assets/fonts/') || p.startsWith('fonts/')
    || p.startsWith('assets/bond/') || p.startsWith('assets/item/') || p.startsWith('assets/band/')
    || p.startsWith('assets/skill/') || p.startsWith('assets/module/') || p.startsWith('assets/prof/')
    || p.startsWith('assets/relics/') || p.startsWith('assets/regulation-ui-20261110/')
    || p.startsWith('assets/briefing/') || p.startsWith('css/battle-shop-ui/20261030-r1/resources/assets/')
    || p.startsWith('startup/login-rebuild-20261102/') || p.startsWith('assets/local/ui/')
    || p.startsWith('assets/local/guide/') || p.startsWith('assets/local/emoticon/')
    || p.startsWith('assets/local/module/')) {
    return 'ui';
  }
  return null;
}
function collectManifestUrls(node, out) {
  if (typeof node === 'string') {
    if (node.startsWith('/assets/') || node.startsWith('/fonts/')) out.push(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectManifestUrls(item, out);
    return;
  }
  if (node && typeof node === 'object') {
    for (const val of Object.values(node)) collectManifestUrls(val, out);
  }
}
async function walkPublicFiles(root, relDir, out) {
  const base = path.join(root, 'public', relDir);
  const rootInfo = await stat(base);
  if (!rootInfo?.isDirectory()) return;
  const stack = [relDir];
  while (stack.length) {
    const cur = stack.pop();
    const entries = await readdir(path.join(root, 'public', cur), { withFileTypes: true });
    for (const ent of entries) {
      const next = cur + '/' + ent.name;
      if (ent.isDirectory()) stack.push(next);
      else if (ent.isFile()) out.push(next);
    }
  }
}
export async function generateDistributionPlan(root, { version, sources, scope = 'public', partMiB = 128 } = {}) {
  check(typeof version === 'string' && version.trim(), 'Invalid version');
  check(Array.isArray(sources) && sources.length, 'At least one source URL is required');
  const normalizedSources = sources.map(s => sourceUrl(s).href);
  check(scope === 'public' || scope === 'full', 'Invalid scope: ' + scope);
  const limit = partMiB * MiB;
  check(positive(limit) && limit <= 256 * MiB, 'Invalid partMiB');

  const assetsManifestPath = path.join(root, 'data', 'assets.json');
  const assetsManifest = JSON.parse(await readFile(assetsManifestPath, 'utf8'));
  const rawEntries = [];
  const manifestUrls = [];
  collectManifestUrls(assetsManifest, manifestUrls);
  for (const url of manifestUrls) rawEntries.push({ value: url, decode: true });
  const fontFiles = [];
  await walkPublicFiles(root, 'fonts', fontFiles);
  for (const rel of fontFiles) rawEntries.push({ value: rel, decode: false });

  if (scope === 'full') {
    for (const extraManifest of ['local-assets.json', 'local-fx.json']) {
      const extraPath = path.join(root, 'data', extraManifest);
      const info = await stat(extraPath);
      if (info?.isFile()) {
        rawEntries.push({ value: 'data/' + extraManifest, decode: false });
        const extraUrls = [];
        collectManifestUrls(JSON.parse(await readFile(extraPath, 'utf8')), extraUrls);
        for (const url of extraUrls) rawEntries.push({ value: url, decode: true });
      }
    }
    for (const scanDir of FULL_SCAN_DIRS) {
      const found = [];
      await walkPublicFiles(root, scanDir, found);
      for (const rel of found) rawEntries.push({ value: rel, decode: false });
    }
  }

  const seen = new Set();
  const entries = [];
  const skipped = [];
  const missing = [];
  const byGroup = {};
  let totalBytes = 0;

  for (const item of rawEntries) {
    let rel = item.value;
    if (item.decode) {
      const clean = rel.split(/[?#]/)[0];
      try { rel = decodeURIComponent(clean); } catch { rel = clean; }
      rel = rel.replace(/^\/+/, '');
    }
    const id = rel.normalize('NFC').toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);

    if (!isAllowedAssetPath(rel)) {
      skipped.push({ path: rel, reason: 'disallowed' });
      continue;
    }
    const group = classifyDistributionPath(rel);
    if (!group) {
      skipped.push({ path: rel, reason: 'unmapped' });
      continue;
    }
    let info = null;
    try {
      info = (await target(root, rel)).info;
    } catch (err) {
      missing.push({ path: rel, reason: err.message });
      continue;
    }
    if (!info) {
      missing.push({ path: rel, reason: 'missing' });
      continue;
    }
    if (info.size === 0) {
      missing.push({ path: rel, reason: 'empty' });
      continue;
    }
    if (info.size > 256 * MiB) {
      missing.push({ path: rel, reason: 'oversized' });
      continue;
    }
    entries.push({ group, path: rel, bytes: info.size });
    if (!byGroup[group]) byGroup[group] = { files: 0, bytes: 0, estimatedParts: 0 };
    byGroup[group].files++;
    byGroup[group].bytes += info.size;
    totalBytes += info.size;
  }

  entries.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group)
    || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  let estimatedParts = 0;
  let curGroup = null;
  let curSize = 0;
  for (const e of entries) {
    if (curGroup !== e.group || curSize + e.bytes > limit) {
      curGroup = e.group;
      curSize = 0;
      estimatedParts++;
      byGroup[e.group].estimatedParts++;
    }
    curSize += e.bytes;
  }

  const files = entries.map(({ group, path: rel }) => ({ group, path: rel }));
  return {
    plan: { version: version.trim(), partMiB, sources: normalizedSources, files },
    summary: { scope, totalFiles: files.length, totalBytes, estimatedParts, byGroup, skipped, missing },
  };
}

export function validateIndex(doc) {
  check(doc?.format === 1 && typeof doc.version === 'string' && doc.version.trim() && Array.isArray(doc.parts)
    && doc.parts.length && Array.isArray(doc.sources) && doc.sources.length, 'Invalid distribution index');
  doc.sources.forEach(sourceUrl);
  const names = new Set();
  for (const p of doc.parts) {
    check(groups.includes(p.group) && digest.test(p.sha256) && positive(p.bytes) && p.bytes <= 300 * MiB
      && Array.isArray(p.files) && p.files.length, 'Invalid shard');
    let size = 0;
    for (const f of p.files) {
      checkName(f.path, names);
      check(digest.test(f.sha256) && positive(f.bytes), 'Invalid file metadata');
      size += f.bytes;
    }
    check(size <= 256 * MiB, 'Shard exceeds unpacked limit');
  }
  return doc;
}

// Sorted, per-group batches. Gzip contains concatenated file bytes, no executable archive metadata.
export async function buildDistribution(root, plan, output) {
  check(Array.isArray(plan.files) && plan.files.length, 'An explicit file list is required');
  const limit = (plan.partMiB ?? 128) * MiB;
  check(positive(limit) && limit <= 256 * MiB, 'Invalid partMiB');
  const names = new Set(), batches = [];
  for (const f of [...plan.files].sort((a,b) => groups.indexOf(a.group) - groups.indexOf(b.group)
    || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    checkName(f.path, names);
    check(groups.includes(f.group), 'Unknown resource group');
    const { info } = await target(root, f.path);
    check(info?.size && info.size <= 256 * MiB, 'Missing, empty or oversized: ' + f.path);
    let p = batches.at(-1);
    if (!p || p.group !== f.group || p.size + info.size > limit) {
      p = { group: f.group, size: 0, files: [] };
      batches.push(p);
    }
    p.files.push({ path: f.path, bytes: info.size });
    p.size += info.size;
  }
  await mkdir(output, { recursive: true });
  check(path.resolve(output) !== path.resolve(root, 'distribution'), 'Build outside the active index directory');
  const doc = { format: 1, version: plan.version, sources: plan.sources, parts: [] };
  for (const { group, files } of batches) {
    const tmp = path.join(output, randomUUID() + '.tmp');
    async function* contents() {
      for (const f of files) {
        const h = sha();
        let n = 0;
        const { dest } = await target(root, f.path);
        for await (const buf of fs.createReadStream(dest)) {
          h.update(buf); n += buf.length; yield buf;
        }
        check(n === f.bytes, 'Source changed: ' + f.path);
        f.sha256 = h.digest('hex');
      }
    }
    try {
      await pipeline(contents(), createGzip({ level: 1 }), fs.createWriteStream(tmp, { flags: 'wx' }));
      const sha256 = await hashFile(tmp), bytes = (await stat(tmp)).size;
      await rename(tmp, path.join(output, sha256 + '.gz'));
      doc.parts.push({ group, files, sha256, bytes });
    } finally { await unlink(tmp).catch(() => {}); }
  }
  validateIndex(doc);
  const tmp = path.join(output, randomUUID() + '.tmp');
  await writeFile(tmp, JSON.stringify(doc, null, 2) + '\n', { flag: 'wx' });
  await rename(tmp, path.join(output, 'index.json'));
  return doc;
}

function createHealthTracker(cooldownMs = 30000) {
  const stats = new Map();
  return {
    order(urls) {
      const now = Date.now();
      return urls
        .map((url, idx) => {
          const st = stats.get(new URL(url).origin);
          const cooling = st && st.fails > 0 && (now - st.lastFailAt) < cooldownMs;
          return { url, idx, rank: cooling ? st.fails : 0 };
        })
        .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
        .map(item => item.url);
    },
    pick(urls, tried) {
      const ordered = this.order(urls);
      const next = ordered.find(u => !tried.has(u)) || ordered[0];
      tried.add(next);
      if (tried.size >= urls.length) tried.clear();
      return next;
    },
    recordSuccess(url) {
      stats.delete(new URL(url).origin);
    },
    recordFailure(url) {
      const origin = new URL(url).origin;
      const prev = stats.get(origin);
      stats.set(origin, { fails: (prev?.fails || 0) + 1, lastFailAt: Date.now() });
    },
  };
}

function createProgressReporter({ totalBytes, totalShards, intervalMs, log }) {
  let doneBytes = 0;
  let activeStreams = 0;
  let completedShards = 0;
  let lastReportedBytes = -1;
  const samples = [];
  const startedAt = Date.now();
  const trim = (now) => {
    const cutoff = now - 5000;
    while (samples.length && samples[0].t < cutoff) samples.shift();
  };
  const emit = () => {
    if (activeStreams === 0 && doneBytes === lastReportedBytes) return;
    lastReportedBytes = doneBytes;
    const now = Date.now();
    trim(now);
    const winBytes = samples.reduce((sum, x) => sum + x.d, 0);
    const winStart = samples.length ? Math.min(samples[0].t, now - 200) : startedAt;
    const winSec = Math.max(0.2, (now - winStart) / 1000);
    const speedMiB = (winBytes / MiB) / winSec;
    const pct = totalBytes > 0 ? Math.min(100, (doneBytes / totalBytes) * 100) : 100;
    log(`[progress] ${(doneBytes / MiB).toFixed(1)}/${(totalBytes / MiB).toFixed(1)} MiB (${pct.toFixed(1)}%) · ${speedMiB.toFixed(2)} MiB/s · 分片 ${completedShards}/${totalShards} · 并发流 ${activeStreams}`);
  };
  const timer = intervalMs > 0 ? setInterval(emit, intervalMs) : null;
  timer?.unref?.();
  return {
    addResumed(delta) { if (delta > 0) doneBytes += delta; },
    adjustBytes(delta) { doneBytes = Math.max(0, doneBytes + delta); },
    addBytes(delta) {
      if (delta <= 0) return;
      doneBytes += delta;
      const now = Date.now();
      samples.push({ t: now, d: delta });
      trim(now);
    },
    streamStart() { activeStreams++; },
    streamEnd() { activeStreams = Math.max(0, activeStreams - 1); },
    shardDone() { completedShards++; },
    stop() { if (timer) clearInterval(timer); },
  };
}

async function fetchWithStallTimeout(fetcher, url, opts, { stallTimeoutMs = DEFAULT_STALL_MS, totalTimeoutMs = 300000 } = {}) {
  const ac = new AbortController();
  const stallMs = Math.max(MIN_STALL_MS, Number(stallTimeoutMs) || DEFAULT_STALL_MS);
  const totalMs = Math.max(stallMs, Number(totalTimeoutMs) || 300000);
  let reason = null;
  let stallTimer = null;
  const totalTimer = setTimeout(() => {
    const label = totalMs >= 1000 ? `${Math.round(totalMs / 1000)}s` : `${totalMs}ms`;
    reason = new Error(`Total timeout (${label})`);
    ac.abort(reason);
  }, totalMs);
  totalTimer.unref?.();
  const reset = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      const label = stallMs >= 1000 ? `${Math.round(stallMs / 1000)}s` : `${stallMs}ms`;
      reason = new Error(`Stall timeout (${label})`);
      ac.abort(reason);
    }, stallMs);
    stallTimer.unref?.();
  };
  const clear = () => {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
    clearTimeout(totalTimer);
  };
  reset();
  try {
    const res = await fetcher(url, { ...opts, signal: ac.signal });
    reset();
    return { res, reset, clear, getReason: () => reason };
  } catch (err) {
    clear();
    throw reason || err;
  }
}

async function streamBodyToFile(res, file, { offset, expectedBytes, guard, progress, onChunk }) {
  let n = offset;
  try {
    await pipeline(res.body, async function* (chunks) {
      for await (const chunk of chunks) {
        if (chunk.length > 0) guard.reset();
        n += chunk.length;
        check(n <= expectedBytes, 'Oversized response');
        if (onChunk) onChunk(chunk.length);
        progress.addBytes(chunk.length);
        yield chunk;
      }
    }, fs.createWriteStream(file, { flags: offset ? 'a' : 'w' }));
    check(n === expectedBytes, 'Incomplete response');
    return n;
  } catch (err) {
    throw guard.getReason() || err;
  }
}

async function readChunkBody(res, expectedSize, guard, progress, onChunk) {
  const parts = [];
  let n = 0;
  try {
    for await (const chunk of res.body) {
      if (chunk.length > 0) guard.reset();
      n += chunk.length;
      check(n <= expectedSize, 'Oversized chunk response');
      parts.push(Buffer.from(chunk));
      if (onChunk) onChunk(chunk.length);
      progress.addBytes(chunk.length);
    }
    check(n === expectedSize, 'Incomplete chunk response');
    return Buffer.concat(parts, n);
  } catch (err) {
    throw guard.getReason() || err;
  }
}

async function downloadSingleStream(part, urls, file, metaFile, { log, fetcher, stallTimeoutMs, health, progress, initialCredited = 0 }) {
  const errors = [];
  const tried = new Set();
  const maxNoProgress = Math.max(4, urls.length * 2);
  const maxAttempts = Math.max(20, Math.ceil(part.bytes / (512 * 1024)));
  let credited = initialCredited;
  let consecutiveNoProgress = 0;
  let attempts = 0;
  while (consecutiveNoProgress < maxNoProgress && attempts < maxAttempts) {
    attempts++;
    const info = await stat(file);
    check(!info || info.isFile(), 'Invalid cache entry');
    let offset = info?.size || 0;
    if (offset > credited) {
      progress.addResumed(offset - credited);
      credited = offset;
    }
    if (offset === part.bytes) {
      if (await hashFile(file) === part.sha256) {
        await unlink(metaFile).catch(() => {});
        return file;
      }
      await unlink(file);
      progress.adjustBytes(-credited);
      credited = 0;
      offset = 0;
    } else if (offset > part.bytes) {
      await unlink(file);
      progress.adjustBytes(-credited);
      credited = 0;
      offset = 0;
    }
    const startOffset = offset;
    const urlStr = health.pick(urls, tried);
    const url = new URL(urlStr);
    let guard = null;
    let streamStarted = false;
    let resStatus = 0;
    let endBytes = offset;
    try {
      const headers = { 'Accept-Encoding': 'identity' };
      if (offset) headers.Range = 'bytes=' + offset + '-';
      log('[shard] ' + url.host + ' ' + part.group + ' ' + offset + '/' + part.bytes + ' bytes');
      progress.streamStart();
      streamStarted = true;
      guard = await fetchWithStallTimeout(fetcher, url, { headers }, { stallTimeoutMs, totalTimeoutMs: 300000 });
      const { res } = guard;
      resStatus = res.status;
      const range = res.headers.get('content-range');
      if (res.status === 200) {
        if (credited > 0) {
          progress.adjustBytes(-credited);
          credited = 0;
        }
        offset = 0;
      } else if (res.status !== 206 || range !== 'bytes ' + offset + '-' + (part.bytes - 1) + '/' + part.bytes) {
        await res.body?.cancel();
        throw new Error('Invalid response ' + res.status);
      }
      endBytes = await streamBodyToFile(res, file, {
        offset,
        expectedBytes: part.bytes,
        guard,
        progress,
        onChunk: (len) => { credited += len; },
      });
      if (await hashFile(file) !== part.sha256) {
        await unlink(file);
        progress.adjustBytes(-credited);
        credited = 0;
        throw new Error('Checksum mismatch');
      }
      health.recordSuccess(urlStr);
      await unlink(metaFile).catch(() => {});
      return file;
    } catch (err) {
      const realErr = guard?.getReason?.() || err;
      health.recordFailure(urlStr);
      errors.push(url.host + ': ' + realErr.message);
      log('[retry] ' + errors.at(-1));
      const latestSize = (await stat(file))?.size || endBytes;
      if (resStatus === 206 && latestSize > startOffset) {
        consecutiveNoProgress = 0;
      } else {
        consecutiveNoProgress++;
      }
    } finally {
      guard?.clear();
      if (streamStarted) progress.streamEnd();
    }
  }
  throw new Error(errors.join(', '));
}

async function readChunkMeta(metaFile, part, chunkBytes, totalChunks) {
  try {
    const raw = JSON.parse(await readFile(metaFile, 'utf8'));
    if (raw?.format !== 1 || raw.sha256 !== part.sha256 || raw.bytes !== part.bytes
      || raw.chunkBytes !== chunkBytes || !Array.isArray(raw.done)) {
      return null;
    }
    const validDone = [...new Set(raw.done.filter(k => Number.isInteger(k) && k >= 0 && k < totalChunks))].sort((a, b) => a - b);
    return { format: 1, sha256: part.sha256, bytes: part.bytes, chunkBytes, done: validDone };
  } catch {
    return null;
  }
}

async function downloadChunked(part, urls, file, metaFile, {
  log, fetcher, rangeConcurrency, chunkBytes, stallTimeoutMs, health, progress, rangeCapable,
}) {
  const totalChunks = Math.ceil(part.bytes / chunkBytes);
  const chunkRange = (k) => {
    const start = k * chunkBytes;
    const end = Math.min(part.bytes - 1, start + chunkBytes - 1);
    return { start, end, size: end - start + 1 };
  };

  let fileInfo = await stat(file);
  check(!fileInfo || fileInfo.isFile(), 'Invalid cache entry');
  let meta = await readChunkMeta(metaFile, part, chunkBytes, totalChunks);

  if (fileInfo?.isFile() && fileInfo.size === part.bytes && (!meta || meta.done.length === totalChunks)) {
    if (await hashFile(file) === part.sha256) {
      await unlink(metaFile).catch(() => {});
      return file;
    }
    await unlink(file).catch(() => {});
    await unlink(metaFile).catch(() => {});
    fileInfo = null;
    meta = null;
  }

  const doneSet = new Set();
  if (meta && fileInfo?.isFile() && fileInfo.size <= part.bytes) {
    for (const k of meta.done) doneSet.add(k);
  } else if (!meta && fileInfo?.isFile() && fileInfo.size > 0 && fileInfo.size < part.bytes) {
    const fullPrefix = Math.floor(fileInfo.size / chunkBytes);
    for (let k = 0; k < fullPrefix && k < totalChunks; k++) doneSet.add(k);
  } else {
    if (fileInfo) await unlink(file).catch(() => {});
    if (meta) await unlink(metaFile).catch(() => {});
    fileInfo = null;
  }

  let resumedBytes = 0;
  for (const k of doneSet) resumedBytes += chunkRange(k).size;
  progress.addResumed(resumedBytes);

  const pendingChunks = [];
  for (let k = 0; k < totalChunks; k++) {
    if (!doneSet.has(k)) pendingChunks.push(k);
  }
  if (!pendingChunks.length) {
    if (fileInfo?.size === part.bytes && await hashFile(file) === part.sha256) {
      await unlink(metaFile).catch(() => {});
      return file;
    }
    await unlink(file).catch(() => {});
    await unlink(metaFile).catch(() => {});
    progress.adjustBytes(-resumedBytes);
    resumedBytes = 0;
    doneSet.clear();
    for (let k = 0; k < totalChunks; k++) pendingChunks.push(k);
  }

  let metaChain = Promise.resolve();
  const persistMeta = () => {
    const snapshot = JSON.stringify({
      format: 1,
      sha256: part.sha256,
      bytes: part.bytes,
      chunkBytes,
      done: [...doneSet].sort((a, b) => a - b),
    });
    const run = async () => {
      const tmp = metaFile + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(tmp, snapshot, { flag: 'wx' });
        await rename(tmp, metaFile);
      } finally {
        await unlink(tmp).catch(() => {});
      }
    };
    metaChain = metaChain.then(run, run);
    return metaChain;
  };

  const hasFile = !!(await stat(file))?.isFile();
  let handle = await open(file, hasFile ? 'r+' : 'w+');
  const maxChunkRetries = Math.max(6, urls.length * 3);
  const chunkTotalMs = Math.max(60000, stallTimeoutMs * 4);
  let fallbackSingle = false;
  let fallbackCredited = resumedBytes;
  let failedError = null;

  const isContiguousPrefix = () => {
    for (let k = 0; k < doneSet.size; k++) {
      if (!doneSet.has(k)) return false;
    }
    return true;
  };

  const downloadOneChunk = async (k, { allowProbe200 = false } = {}) => {
    const { start, end, size } = chunkRange(k);
    const tried = new Set();
    let lastErr = null;
    for (let attempt = 0; attempt < maxChunkRetries; attempt++) {
      if (failedError || fallbackSingle) return null;
      const urlStr = health.pick(urls, tried);
      const url = new URL(urlStr);
      let guard = null;
      let streamStarted = false;
      let received = 0;
      try {
        const headers = { 'Accept-Encoding': 'identity', Range: `bytes=${start}-${end}` };
        progress.streamStart();
        streamStarted = true;
        guard = await fetchWithStallTimeout(fetcher, url, { headers }, { stallTimeoutMs, totalTimeoutMs: chunkTotalMs });
        const { res } = guard;
        const range = res.headers.get('content-range');
        if (res.status === 200) {
          rangeCapable.set(url.origin, false);
          if (allowProbe200 && start === 0 && doneSet.size === 0) {
            if (handle) { await handle.close(); handle = null; }
            log('[shard] ' + url.host + ' ' + part.group + ' 0/' + part.bytes + ' bytes');
            try {
              await streamBodyToFile(res, file, {
                offset: 0,
                expectedBytes: part.bytes,
                guard,
                progress,
                onChunk: (len) => { received += len; },
              });
              if (await hashFile(file) !== part.sha256) {
                await unlink(file).catch(() => {});
                progress.adjustBytes(-received);
                received = 0;
                throw new Error('Checksum mismatch');
              }
              health.recordSuccess(urlStr);
              await unlink(metaFile).catch(() => {});
              return 'complete';
            } catch (streamErr) {
              const realErr = guard.getReason() || streamErr;
              health.recordFailure(urlStr);
              log('[retry] ' + url.host + ': ' + realErr.message);
              fallbackCredited = received;
              fallbackSingle = true;
              return 'fallback';
            }
          }
          await res.body?.cancel();
          fallbackSingle = true;
          return 'fallback';
        }
        if (res.status !== 206 || range !== `bytes ${start}-${end}/${part.bytes}`) {
          await res.body?.cancel();
          throw new Error('Invalid response ' + res.status);
        }
        rangeCapable.set(url.origin, true);
        const buf = await readChunkBody(res, size, guard, progress, (len) => { received += len; });
        await handle.write(buf, 0, buf.length, start);
        doneSet.add(k);
        await persistMeta();
        health.recordSuccess(urlStr);
        return 'chunk';
      } catch (err) {
        const realErr = guard?.getReason?.() || err;
        if (received > 0) progress.adjustBytes(-received);
        health.recordFailure(urlStr);
        lastErr = realErr;
        log(`[retry] ${url.host}: ${realErr.message} (chunk ${k + 1}/${totalChunks})`);
      } finally {
        guard?.clear();
        if (streamStarted) progress.streamEnd();
      }
    }
    throw lastErr || new Error(`Chunk ${k + 1}/${totalChunks} failed`);
  };

  try {
    const firstOrigin = new URL(health.order(urls)[0]).origin;
    if (rangeCapable.get(firstOrigin) !== true && pendingChunks.length > 0) {
      const firstChunk = pendingChunks.shift();
      log(`[shard] ${new URL(urls[0]).host} ${part.group} ${resumedBytes}/${part.bytes} bytes (${totalChunks} chunks)`);
      const probeResult = await downloadOneChunk(firstChunk, { allowProbe200: true });
      if (probeResult === 'complete') return file;
      if (probeResult === 'fallback') {
        await metaChain;
        if (handle) { await handle.close(); handle = null; }
        await unlink(metaFile).catch(() => {});
        if (!isContiguousPrefix()) {
          await unlink(file).catch(() => {});
          progress.adjustBytes(-fallbackCredited);
          fallbackCredited = 0;
        }
        return await downloadSingleStream(part, urls, file, metaFile, {
          log, fetcher, stallTimeoutMs, health, progress, initialCredited: fallbackCredited,
        });
      }
    } else if (pendingChunks.length > 0) {
      log(`[shard] ${new URL(urls[0]).host} ${part.group} ${resumedBytes}/${part.bytes} bytes (${totalChunks} chunks)`);
    }

    const workerCount = Math.min(rangeConcurrency, pendingChunks.length);
    const runWorker = async () => {
      while (pendingChunks.length && !failedError && !fallbackSingle) {
        const k = pendingChunks.shift();
        try {
          await downloadOneChunk(k, { allowProbe200: false });
        } catch (err) {
          if (!failedError) failedError = err;
        }
      }
    };
    await Promise.all(Array.from({ length: workerCount }, runWorker));
    await metaChain;
    if (handle) { await handle.close(); handle = null; }

    if (fallbackSingle) {
      await unlink(metaFile).catch(() => {});
      if (!isContiguousPrefix()) {
        await unlink(file).catch(() => {});
        progress.adjustBytes(-resumedBytes);
        fallbackCredited = 0;
      }
      return await downloadSingleStream(part, urls, file, metaFile, {
        log, fetcher, stallTimeoutMs, health, progress, initialCredited: fallbackCredited,
      });
    }
    if (failedError) throw failedError;

    const finalInfo = await stat(file);
    if (finalInfo?.size !== part.bytes || await hashFile(file) !== part.sha256) {
      await unlink(file).catch(() => {});
      await unlink(metaFile).catch(() => {});
      throw new Error('Checksum mismatch');
    }
    await unlink(metaFile).catch(() => {});
    return file;
  } finally {
    await metaChain.catch(() => {});
    if (handle) { await handle.close().catch(() => {}); handle = null; }
  }
}

async function download(part, sources, cache, log, fetcher, proxyPrefix = '', opts = {}) {
  const file = path.join(cache, part.sha256 + '.part');
  const metaFile = file + '.json';
  const urls = candidateShardUrls(sources, part.sha256 + '.gz', proxyPrefix, { fallbackProxies: opts.fallbackProxies });
  const chunkBytes = Math.max(64 * 1024, Math.min(32 * MiB, Number(opts.chunkBytes) || DEFAULT_CHUNK_BYTES));
  const rangeConcurrency = Math.max(1, Math.min(6, Number(opts.rangeConcurrency) || DEFAULT_RANGE_CONCURRENCY));
  const stallTimeoutMs = Math.max(MIN_STALL_MS, Number(opts.stallTimeoutMs) || DEFAULT_STALL_MS);
  const health = opts.health || createHealthTracker();
  const progress = opts.progress || createProgressReporter({ totalBytes: part.bytes, totalShards: 1, intervalMs: 0, log });
  const rangeCapable = opts.rangeCapable || new Map();

  const ordered = health.order(urls);
  const firstOrigin = new URL(ordered[0]).origin;
  if (part.bytes > chunkBytes && rangeConcurrency > 1 && rangeCapable.get(firstOrigin) !== false) {
    return downloadChunked(part, urls, file, metaFile, {
      log, fetcher, rangeConcurrency, chunkBytes, stallTimeoutMs, health, progress, rangeCapable,
    });
  }
  return downloadSingleStream(part, urls, file, metaFile, {
    log, fetcher, stallTimeoutMs, health, progress,
  });
}

async function unpack(root, part, file, needed) {
  let index = 0, remaining = 0, h, handle, tmp, dest;
  async function consume(buf) {
    while (buf.length) {
      const f = part.files[index];
      check(f, 'Unexpected trailing data');
      if (!remaining) {
        remaining = f.bytes;
        h = sha();
        if (needed.has(f.path)) {
          dest = (await target(root, f.path)).dest;
          await mkdir(path.dirname(dest), { recursive: true });
          tmp = dest + '.' + randomUUID() + '.tmp';
          handle = await open(tmp, 'wx');
        }
      }
      const take = Math.min(remaining, buf.length);
      const piece = buf.subarray(0, take);
      h.update(piece);
      if (handle) await handle.writeFile(piece);
      remaining -= take;
      buf = buf.subarray(take);
      if (!remaining) {
        check(h.digest('hex') === f.sha256, 'Invalid file: ' + f.path);
        if (handle) {
          await handle.close(); handle = null;
          await rename(tmp, dest); tmp = null;
        }
        index++;
      }
    }
  }
  try {
    await pipeline(fs.createReadStream(file), createGunzip({ chunkSize: 128 * 1024 }),
      new Writable({ write(buf, _, cb) { consume(buf).then(() => cb(), cb); } }));
    check(index === part.files.length && !remaining, 'Truncated shard');
  } finally {
    await handle?.close();
    if (tmp) await unlink(tmp).catch(() => {});
  }
}

export async function installDistribution(root, doc, {
  selected = groups,
  concurrency = 3,
  rangeConcurrency = DEFAULT_RANGE_CONCURRENCY,
  chunkBytes = DEFAULT_CHUNK_BYTES,
  stallTimeoutMs = DEFAULT_STALL_MS,
  fallbackProxies = [],
  progressIntervalMs = DEFAULT_PROGRESS_INTERVAL_MS,
  proxyPrefix = '',
  fetcher = globalThis.fetch,
  log = console.log,
} = {}) {
  validateIndex(doc);
  const proxy = normalizeProxy(proxyPrefix);
  const cache = path.join(root, '.cache', 'distribution');
  await mkdir(cache, { recursive: true });
  const jobs = new Map(), failures = [];
  const selectedGroups = new Set(selected);
  check([...selectedGroups].every(g => groups.includes(g)), 'Unknown resource group');
  if (selectedGroups.has('voice_all')) {
    selectedGroups.add('voice_cn');
    selectedGroups.add('voice_jp');
  }
  let checked = 0;
  for (const p of doc.parts) {
    if (!selectedGroups.has(p.group)) continue;
    const needed = new Set();
    for (const f of p.files) {
      const { dest, info } = await target(root, f.path);
      if (info?.size !== f.bytes || await hashFile(dest) !== f.sha256) needed.add(f.path);
      if (++checked % 1000 === 0) log('[check] 已检查 ' + checked + ' 个文件');
    }
    if (needed.size) {
      // Two groups may point to the same compressed content. A single
      // worker must own its partial download until all destinations are installed.
      if (!jobs.has(p.sha256)) jobs.set(p.sha256, []);
      jobs.get(p.sha256).push({ p, needed });
    }
  }
  const pending = [...jobs.values()];
  const total = pending.length;
  const totalBytes = pending.reduce((sum, batch) => sum + batch[0].p.bytes, 0);
  log('[plan] 检查 ' + checked + ' 个文件，需更新 ' + total + ' 个分片');
  let completed = 0, installed = 0;
  const health = createHealthTracker();
  const rangeCapable = new Map();
  const progress = createProgressReporter({ totalBytes, totalShards: total, intervalMs: progressIntervalMs, log });
  async function worker() {
    while (pending.length) {
      const batch = pending.shift();
      const { p } = batch[0];
      try {
        const file = await download(p, doc.sources, cache, log, fetcher, proxy, {
          fallbackProxies,
          chunkBytes,
          rangeConcurrency,
          stallTimeoutMs,
          health,
          progress,
          rangeCapable,
        });
        let count = 0;
        for (const job of batch) {
          await unpack(root, job.p, file, job.needed);
          count += job.needed.size;
        }
        installed += count;
        await unlink(file).catch(() => {});
        await unlink(file + '.json').catch(() => {});
        progress.shardDone();
        log('[' + (++completed) + '/' + total + '] shard: ' + p.group + ' 更新 ' + count + ' 项');
      } catch (err) { failures.push(p.sha256 + ': ' + err.message); }
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(total, Math.max(1, Math.min(6, Number(concurrency) || 3))) }, worker));
  } finally {
    progress.stop();
  }
  if (failures.length) throw new Error(failures.join('\n'));
  return { parts: total, installed };
}

async function main() {
  const [action, ...rest] = process.argv.slice(2);
  if (action === 'plan') {
    let version = '', scope = 'public', partMiB = 128, out = '.cache/release-plan.json';
    const sources = [];
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--version') version = rest[++i] || '';
      else if (a.startsWith('--version=')) version = a.slice('--version='.length);
      else if (a === '--source') sources.push(rest[++i] || '');
      else if (a.startsWith('--source=')) sources.push(a.slice('--source='.length));
      else if (a === '--scope') scope = rest[++i] || '';
      else if (a.startsWith('--scope=')) scope = a.slice('--scope='.length);
      else if (a === '--part-mib') partMiB = Number(rest[++i]);
      else if (a.startsWith('--part-mib=')) partMiB = Number(a.slice('--part-mib='.length));
      else if (a === '--out') out = rest[++i] || '';
      else if (a.startsWith('--out=')) out = a.slice('--out='.length);
      else throw new Error('Unknown argument: ' + a);
    }
    const outPath = path.resolve(ROOT, out);
    check(outPath !== path.resolve(ROOT, INDEX), 'Refusing to write plan over ' + INDEX);
    const { plan, summary } = await generateDistributionPlan(ROOT, { version, sources, scope, partMiB });
    await mkdir(path.dirname(outPath), { recursive: true });
    const tmp = outPath + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
      await rename(tmp, outPath);
    } finally { await unlink(tmp).catch(() => {}); }
    const mib = (summary.totalBytes / MiB).toFixed(2);
    console.log(`发布计划已生成：${plan.version}（范围：${summary.scope}）`);
    console.log(`文件总数：${summary.totalFiles} · 未压缩体积：${mib} MiB · 预估分片：${summary.estimatedParts}（目标 ${partMiB} MiB/片）`);
    for (const g of groups) {
      const info = summary.byGroup[g];
      if (!info) continue;
      console.log(`  - ${g}: ${info.files} 文件 · ${(info.bytes / MiB).toFixed(2)} MiB · ${info.estimatedParts} 分片`);
    }
    console.log(`跳过：${summary.skipped.length} 项${summary.skipped.length ? '（样例：' + summary.skipped.slice(0, 5).map(s => `${s.path}[${s.reason}]`).join(', ') + '）' : ''}`);
    console.log(`缺失/无效：${summary.missing.length} 项${summary.missing.length ? '（样例：' + summary.missing.slice(0, 5).map(m => `${m.path}[${m.reason}]`).join(', ') + '）' : ''}`);
    console.log(`输出文件：${outPath}`);
  } else if (action === 'build' && rest[0]) {
    const dir = path.resolve(rest[1] || '.cache/release-assets');
    const doc = await buildDistribution(ROOT, JSON.parse(await readFile(rest[0], 'utf8')), dir);
    console.log(doc.version, doc.parts.length, dir);
  } else if (action === 'set-sources') {
    let indexFile = INDEX;
    const sources = [];
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--index') indexFile = rest[++i] || '';
      else if (a.startsWith('--index=')) indexFile = a.slice('--index='.length);
      else sources.push(a);
    }
    const targetIndex = path.resolve(ROOT, indexFile);
    const doc = await updateDistributionSources(targetIndex, sources);
    console.log(`已更新索引源：${doc.version}（${doc.parts.length} 分片）`);
    for (const src of doc.sources) console.log(`  - ${src}`);
    console.log(`索引文件：${targetIndex}`);
  } else if (action === 'install') {
    let groupArg = '';
    let proxyPrefix;
    let fallbackProxies = [];
    let concurrency;
    let rangeConcurrency;
    let chunkMiB;
    let stallSec;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--proxy-prefix') proxyPrefix = rest[++i] ?? '';
      else if (a.startsWith('--proxy-prefix=')) proxyPrefix = a.slice('--proxy-prefix='.length);
      else if (a === '--fallback-proxies') fallbackProxies = String(rest[++i] ?? '').split(',').map(s => s.trim()).filter(Boolean);
      else if (a.startsWith('--fallback-proxies=')) fallbackProxies = a.slice('--fallback-proxies='.length).split(',').map(s => s.trim()).filter(Boolean);
      else if (a === '--concurrency') concurrency = Number(rest[++i]);
      else if (a.startsWith('--concurrency=')) concurrency = Number(a.slice('--concurrency='.length));
      else if (a === '--range-concurrency') rangeConcurrency = Number(rest[++i]);
      else if (a.startsWith('--range-concurrency=')) rangeConcurrency = Number(a.slice('--range-concurrency='.length));
      else if (a === '--chunk-mib') chunkMiB = Number(rest[++i]);
      else if (a.startsWith('--chunk-mib=')) chunkMiB = Number(a.slice('--chunk-mib='.length));
      else if (a === '--stall-sec') stallSec = Number(rest[++i]);
      else if (a.startsWith('--stall-sec=')) stallSec = Number(a.slice('--stall-sec='.length));
      else if (!groupArg) groupArg = a;
      else throw new Error('Unknown argument: ' + a);
    }
    if (proxyPrefix === undefined && process.env.SP_ASSET_SOURCE === 'mirror') {
      proxyPrefix = process.env.SP_GITHUB_PROXY || '';
    }
    const doc = JSON.parse(await readFile(path.join(ROOT, INDEX), 'utf8'));
    const opts = { proxyPrefix: proxyPrefix || '', fallbackProxies };
    if (Number.isFinite(concurrency)) opts.concurrency = Math.max(1, Math.min(6, Math.round(concurrency)));
    if (Number.isFinite(rangeConcurrency)) opts.rangeConcurrency = Math.max(1, Math.min(6, Math.round(rangeConcurrency)));
    if (Number.isFinite(chunkMiB)) opts.chunkBytes = Math.max(64 * 1024, Math.min(32 * MiB, Math.round(chunkMiB * MiB)));
    if (Number.isFinite(stallSec)) opts.stallTimeoutMs = Math.max(5, Math.min(120, stallSec)) * 1000;
    if (groupArg) opts.selected = groupArg.split(',').filter(Boolean);
    const result = await installDistribution(ROOT, doc, opts);
    console.log('资源版本', doc.version, '分片', result.parts, '已更新', result.installed);
  } else {
    throw new Error('Usage: distribution.mjs plan --version <v> --source <url> [--scope public|full] [--part-mib <n>] [--out <file>] | build plan.json [output] | set-sources <url1> [url2 ...] [--index <file>] | install [groups] [--proxy-prefix=<url>] [--fallback-proxies=<csv>] [--concurrency=<n>] [--range-concurrency=<n>] [--chunk-mib=<n>] [--stall-sec=<n>]');
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => { console.error(err.message); process.exitCode = 1; });
}
