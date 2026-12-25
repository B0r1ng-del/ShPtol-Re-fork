#!/usr/bin/env node
// 快速本地资源校验工具（纯 fs.existsSync 扫描，零外部依赖，1.8 万文件通常 < 500ms）。
// 用途：
//   1. 启动卫戍协议.bat 拉起启动器前快速体检，直观列出就绪/缺失情况，不阻断启动；
//   2. 供 launcher-server.mjs 复用，精准判定哪些分组已就绪、是否可跳过在线下载步骤。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function collectAssetUrls(node, out) {
  if (typeof node === 'string') {
    if (node.startsWith('/assets/') || node.startsWith('/fonts/')) out.add(node);
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) collectAssetUrls(node[i], out);
    return;
  }
  if (node && typeof node === 'object') {
    for (const v of Object.values(node)) collectAssetUrls(v, out);
  }
}

function classifyUrl(url) {
  if (url.startsWith('/assets/audio/voice/cn/')) return 'voice_cn';
  if (url.startsWith('/assets/audio/voice/jp/')) return 'voice_jp';
  if (url.startsWith('/assets/audio/')) return 'sfx_bgm';
  if (url.startsWith('/assets/spine/') || url.startsWith('/assets/char/')) return 'chibis';
  if (url.startsWith('/assets/ui/') || url.startsWith('/assets/fonts/') || url.startsWith('/fonts/')) return 'ui';
  if (url.startsWith('/assets/map/') || url.startsWith('/assets/scene/') || url.startsWith('/assets/tiles/')) return 'maps';
  return 'other';
}

function statusOf(bucket, extraReady = true) {
  if (!bucket || bucket.total === 0) return extraReady ? 'ready' : 'missing';
  if (bucket.missing === 0) return extraReady ? 'ready' : 'partial';
  if (bucket.present === 0) return 'missing';
  return 'partial';
}

function hasAnyNonEmptyFile(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (hasAnyNonEmptyFile(full)) return true;
    } else if (e.isFile()) {
      try { if (fs.statSync(full).size > 0) return true; } catch { /* ignore */ }
    }
  }
  return false;
}

function checkSkinsStatus(root, publicDir) {
  const distIndex = readJsonSafe(path.join(root, 'distribution', 'index.json'));
  const skinParts = Array.isArray(distIndex?.parts) ? distIndex.parts.filter((p) => p?.group === 'skins') : [];
  if (skinParts.length) {
    let skinTotal = 0;
    let skinPresent = 0;
    for (const p of skinParts) {
      for (const f of (p.files || [])) {
        if (!f?.path || typeof f.path !== 'string') continue;
        skinTotal++;
        const segs = f.path.split('/');
        if (segs.every((s) => s && s !== '.' && s !== '..' && !/[\\:]/.test(s))) {
          const st = fs.statSync(path.join(publicDir, ...segs), { throwIfNoEntry: false });
          if (st?.isFile() && st.size > 0) skinPresent++;
        }
      }
    }
    if (skinTotal === 0) return 'missing';
    if (skinPresent === 0) return 'missing';
    return skinPresent === skinTotal ? 'ready' : 'partial';
  }
  return hasAnyNonEmptyFile(path.join(publicDir, 'assets', 'skins')) ? 'ready' : 'missing';
}

/**
 * 快速校验仓库下的公共资源清单与本地提取清单。
 * 只检查常规文件及非零大小，不读取文件内容。
 */
export function quickVerifyAssets(root = DEFAULT_ROOT, { includeMissing = false } = {}) {
  const t0 = Date.now();
  const publicDir = path.join(root, 'public');
  const assetsManifest = readJsonSafe(path.join(root, 'data', 'assets.json'));
  const localManifest = readJsonSafe(path.join(root, 'data', 'local-assets.json'));
  const fxManifest = readJsonSafe(path.join(root, 'data', 'local-fx.json'));

  const hasAssetsManifest = !!assetsManifest && Number(assetsManifest?.stats?.files || 0) > 0;
  const hasLocalManifest = !!localManifest && typeof localManifest === 'object'
    && Object.keys(localManifest.groups || localManifest).length > 0;
  const hasFxManifest = !!fxManifest && Number(fxManifest?.count || Object.keys(fxManifest?.effects || {}).length || 0) > 0;
  const hasLobbyCatalog = fs.existsSync(path.join(publicDir, 'assets', 'lobby', 'catalog.json'));
  const hasNativeUiLayouts = fs.existsSync(path.join(publicDir, 'assets', 'ui', 'native-autochess', 'layouts.json'));

  const bucketStats = {
    maps: { total: 0, present: 0, missing: 0 },
    chibis: { total: 0, present: 0, missing: 0 },
    ui: { total: 0, present: 0, missing: 0 },
    sfx_bgm: { total: 0, present: 0, missing: 0 },
    voice_cn: { total: 0, present: 0, missing: 0 },
    voice_jp: { total: 0, present: 0, missing: 0 },
    other: { total: 0, present: 0, missing: 0 },
  };

  const sampleMissing = [];
  let total = 0;
  let present = 0;
  let missing = 0;

  if (hasAssetsManifest) {
    const urlSet = new Set();
    collectAssetUrls(assetsManifest, urlSet);
    for (const url of urlSet) {
      const cat = classifyUrl(url);
      const b = bucketStats[cat];
      b.total++;
      total++;
      let valid = false;
      try {
        const parts = decodeURIComponent(url.split(/[?#]/)[0].slice(1)).split('/');
        if (parts.every(p => p && p !== '.' && p !== '..' && !/[\\:]/.test(p))) {
          const stat = fs.statSync(path.join(publicDir, ...parts), { throwIfNoEntry: false });
          valid = stat?.isFile() && stat.size > 0;
        }
      } catch { /* malformed URLs and unreadable files are missing */ }
      if (valid) {
        b.present++;
        present++;
      } else {
        b.missing++;
        missing++;
        if (includeMissing || sampleMissing.length < 10) sampleMissing.push(url);
      }
    }
  }

  // 核心公开资源（不含可选日语/中文语音，用于判定游戏能否启动）
  const coreUrlsMissing = bucketStats.maps.missing + bucketStats.chibis.missing
    + bucketStats.ui.missing + bucketStats.sfx_bgm.missing + bucketStats.other.missing;

  const groupStatus = {
    maps: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.maps, hasLocalManifest),
    chibis: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.chibis, true),
    ui: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.ui, hasNativeUiLayouts),
    sfx_bgm: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.sfx_bgm, true),
    voice_cn: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.voice_cn, true),
    voice_jp: !hasAssetsManifest ? 'missing' : statusOf(bucketStats.voice_jp, true),
    local_fx_lobby: hasFxManifest && hasLobbyCatalog ? 'ready' : (hasFxManifest || hasLobbyCatalog) ? 'partial' : 'missing',
    skins: checkSkinsStatus(root, publicDir),
    voice_all: 'optional',
  };

  const elapsedMs = Date.now() - t0;
  const allPublicPresent = hasAssetsManifest && missing === 0;
  const coreReady = hasAssetsManifest && coreUrlsMissing === 0;

  return {
    ok: allPublicPresent && hasLocalManifest && hasFxManifest,
    allPublicPresent,
    coreReady,
    hasAssetsManifest,
    hasLocalManifest,
    hasFxManifest,
    hasLobbyCatalog,
    hasNativeUiLayouts,
    total,
    present,
    missing,
    coreMissing: coreUrlsMissing,
    elapsedMs,
    buckets: bucketStats,
    groupStatus,
    sampleMissing,
    manifestStats: hasAssetsManifest ? {
      files: Number(assetsManifest?.stats?.files || 0),
      bytes: Number(assetsManifest?.stats?.bytes || 0),
      hash: assetsManifest?.hash || '',
      voiceChars: Number(assetsManifest?.stats?.voiceChars || 0),
      voiceJpChars: Number(assetsManifest?.stats?.voiceJpChars || 0),
      sfxUnits: Number(assetsManifest?.stats?.sfxUnits || 0),
    } : { files: 0, bytes: 0, hash: '', voiceChars: 0, voiceJpChars: 0, sfxUnits: 0 },
  };
}

function fmtBucket(name, b) {
  if (!b || b.total === 0) return `  - ${name}: 无条目`;
  const tag = b.missing === 0 ? 'OK' : `缺 ${b.missing}`;
  return `  - ${name}: ${b.present}/${b.total} (${tag})`;
}

async function main(argv) {
  const asJson = argv.includes('--json');
  const res = quickVerifyAssets(DEFAULT_ROOT);
  if (asJson) {
    console.log(JSON.stringify(res, null, 2));
    return res.missing === 0 && res.hasAssetsManifest ? 0 : 2;
  }

  if (!res.hasAssetsManifest) {
    console.log(`[快速校验] 未找到有效 data/assets.json（耗时 ${res.elapsedMs}ms），启动后将引导下载。`);
    return 2;
  }

  if (res.missing === 0) {
    console.log(`[快速校验] 公开资源已完整就绪：${res.present}/${res.total} 文件（缺失 0，耗时 ${res.elapsedMs}ms），不会重复下载。`);
  } else {
    console.log(`[快速校验] 公开资源存在缺失：${res.present}/${res.total} 已就绪，缺失 ${res.missing} 项（耗时 ${res.elapsedMs}ms）。`);
    console.log(fmtBucket('地图/场景 (maps)', res.buckets.maps));
    console.log(fmtBucket('角色/小人 (chibis)', res.buckets.chibis));
    console.log(fmtBucket('UI/字体 (ui)', res.buckets.ui));
    console.log(fmtBucket('音效/BGM (sfx_bgm)', res.buckets.sfx_bgm));
    console.log(fmtBucket('中文语音 (voice_cn)', res.buckets.voice_cn));
    console.log(fmtBucket('日语语音 (voice_jp)', res.buckets.voice_jp));
    if (res.sampleMissing.length) {
      console.log(`  示例缺失：${res.sampleMissing.slice(0, 3).join(', ')}`);
    }
    console.log('[快速校验] 素材不齐仍可启动游戏。点击「开始下载 / 提取」尝试补齐，或导出缺失清单。');
  }
  const localTag = res.hasLocalManifest ? '就绪' : '未生成';
  const fxTag = res.hasFxManifest ? '就绪' : '未生成';
  const lobbyTag = res.hasLobbyCatalog ? '就绪' : '未生成';
  console.log(`[快速校验] 本地提取清单：local-assets=${localTag} · local-fx=${fxTag} · lobby=${lobbyTag}`);
  return res.missing === 0 ? 0 : 2;
}

const invoked = (() => { try { return pathToFileURL(fs.realpathSync(process.argv[1] || '')).href; } catch { return null; } })();
if (invoked === import.meta.url) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
