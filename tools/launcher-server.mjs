#!/usr/bin/env node
// 现代化启动器本地 HTTP 服务（仅监听 127.0.0.1，零外部依赖）。
// 提供资源状态检测、镜像源并行测速、SSE 实时 CMD 日志流、下载/提取编排与游戏服启停。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  RESOURCE_GROUPS,
  MIRROR_CANDIDATES,
  UPSTREAM_REPOS,
  probeAllMirrors,
  buildDownloadCommands,
} from './launcher-catalog.mjs';
import { openBrowser } from '../scripts/open-browser.mjs';
import { probePort } from './doctor.mjs';
import { normalizeProxyPrefix } from './assets/sources.mjs';
import { quickVerifyAssets } from './quick-verify-assets.mjs';
import { INDEX as DISTRIBUTION_INDEX } from './assets/distribution.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');
const UI_DIR = path.join(HERE, 'launcher-ui');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/** 轻量检测本机明日方舟客户端路径（优先 remembered，其次常见 Windows 盘符）。 */
export function detectArknightsClient(root = DEFAULT_ROOT) {
  const candidates = [];
  const state = readJsonSafe(path.join(root, '.cache', 'setup-state.json'));
  if (state?.localExtractedFrom) {
    candidates.push({ kind: 'remembered', dir: state.localExtractedFrom });
  }
  const winRoots = ['C:', 'D:', 'E:', 'F:', 'G:', 'H:'];
  const relPaths = [
    'Arknights/Arknights_Data/StreamingAssets/AB/Windows',
    'Program Files/Arknights/Arknights_Data/StreamingAssets/AB/Windows',
    'Program Files/Hypergryph Launcher/games/Arknights Game/Arknights_Data/StreamingAssets/AB/Windows',
    'Hypergryph Launcher/games/Arknights Game/Arknights_Data/StreamingAssets/AB/Windows',
    'Games/Arknights/Arknights_Data/StreamingAssets/AB/Windows',
  ];
  for (const drive of winRoots) {
    for (const rel of relPaths) {
      candidates.push({ kind: 'auto', dir: path.join(drive + '\\', rel) });
    }
  }
  const seen = new Set();
  for (const c of candidates) {
    const normalized = path.normalize(c.dir);
    if (seen.has(normalized.toLowerCase())) continue;
    seen.add(normalized.toLowerCase());
    if (isValidClientDir(normalized)) {
      return { found: true, kind: c.kind, dir: normalized };
    }
  }
  return { found: false, kind: 'none', dir: '' };
}

export function isValidClientDir(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    const stat = fs.statSync(dir);
    if (!stat.isDirectory()) return false;
    return (
      fs.existsSync(path.join(dir, 'ui', 'autochess'))
      || fs.existsSync(path.join(dir, 'chararts'))
      || fs.existsSync(path.join(dir, 'arts'))
    );
  } catch {
    return false;
  }
}

function inspectDistributionMeta(root) {
  const doc = readJsonSafe(path.join(root, DISTRIBUTION_INDEX));
  if (!doc || !Array.isArray(doc.sources) || !doc.sources.length) return null;
  const primarySourceUrl = String(doc.sources[0] || '');
  let primarySourceHost;
  try { primarySourceHost = new URL(primarySourceUrl).host; } catch { primarySourceHost = ''; }
  const hasModelScope = doc.sources.some((s) => {
    try { return /(?:^|\.)modelscope\.cn$/i.test(new URL(s).host); } catch { return false; }
  });
  const primaryIsModelScope = /(?:^|\.)modelscope\.cn$/i.test(primarySourceHost);
  return {
    version: doc.version || null,
    primarySourceUrl,
    primarySourceHost,
    primarySourceLabel: primaryIsModelScope ? '魔搭高速分片 (ModelScope)' : (primarySourceHost || '分片主源'),
    partCount: Array.isArray(doc.parts) ? doc.parts.length : 0,
    hasModelScope,
  };
}

/** 采集当前资源就绪度（供启动器首次界面与状态徽章展示，复用快速存在性校验）。 */
export function inspectStatus(root = DEFAULT_ROOT, { gamePort = 3000, gameRunning = false, taskState = null } = {}) {
  const pkg = readJsonSafe(path.join(root, 'package.json')) || {};
  const v = quickVerifyAssets(root);
  const client = detectArknightsClient(root);
  const distributionMeta = inspectDistributionMeta(root);

  const firstRun = !v.hasAssetsManifest || (v.total > 0 && v.present === 0);
  return {
    version: pkg.version || '0.0.0',
    root,
    firstRun,
    distribution: distributionMeta?.version || null,
    distributionMeta,
    // Art and audio are optional. The server and UI entry points are not.
    readyToPlay: ['server/index.js', 'public/index.html', 'public/js/main.js'].every(rel => fs.existsSync(path.join(root, rel))),
    gamePort,
    gameUrl: `http://localhost:${gamePort}`,
    gameRunning,
    assets: {
      manifest: v.hasAssetsManifest,
      allPresent: v.allPublicPresent,
      present: v.present,
      missing: v.missing,
      coreMissing: v.coreMissing,
      buckets: v.buckets,
      total: v.total,
      verifyMs: v.elapsedMs,
      files: v.manifestStats.files,
      bytes: v.manifestStats.bytes,
      hash: v.manifestStats.hash,
      voiceChars: v.manifestStats.voiceChars,
      voiceJpChars: v.manifestStats.voiceJpChars,
      sfxUnits: v.manifestStats.sfxUnits,
      sampleMissing: v.sampleMissing,
    },
    local: {
      manifest: v.hasLocalManifest,
      fx: v.hasFxManifest,
      lobbyCatalog: v.hasLobbyCatalog,
      client,
    },
    groupStatus: v.groupStatus,
    task: taskState || { running: false, step: '', exitCode: null },
  };
}

function readBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('JSON 格式无效'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function splitLines(buf, state, onLine) {
  state.carry += buf.toString('utf8');
  const parts = state.carry.split(/\r\n|\n|\r/);
  state.carry = parts.pop() ?? '';
  for (const line of parts) {
    if (line.length > 0) onLine(line);
  }
  if (state.carry.length > 4096) {
    onLine(`${state.carry.slice(0, 4096)}…`);
    state.carry = '';
  }
}

const GITHUB_HOSTS = new Set(['github.com', 'raw.githubusercontent.com', 'objects.githubusercontent.com']);

function getDistributionProbe(root) {
  const doc = readJsonSafe(path.join(root, DISTRIBUTION_INDEX));
  if (!Array.isArray(doc?.sources) || !doc.sources.length || !Array.isArray(doc?.parts) || !doc.parts.length) {
    return null;
  }
  let smallest = doc.parts[0];
  for (const p of doc.parts) {
    if (p?.bytes > 0 && p.bytes < (smallest?.bytes ?? Infinity)) smallest = p;
  }
  if (!smallest?.sha256) return null;
  const fileName = `${smallest.sha256}.gz`;
  const joinSource = (src) => {
    try {
      const u = new URL(src);
      if (!u.pathname.endsWith('/')) u.pathname += '/';
      return new URL(fileName, u).href;
    } catch {
      return '';
    }
  };
  const primaryUrl = joinSource(doc.sources[0]);
  const ghSource = doc.sources.find((src) => {
    try {
      return GITHUB_HOSTS.has(new URL(src).host.toLowerCase());
    } catch {
      return false;
    }
  });
  const githubUrl = ghSource ? joinSource(ghSource) : '';
  return primaryUrl || githubUrl ? { primaryUrl, githubUrl } : null;
}

/** 从子进程输出行提取子步骤进度（如 extract-all.py 的 [1/8] core: ... 或下载计数）。 */
export function parseProgressLine(line) {
  const s = String(line || '').trim();
  if (!s) return null;
  const progMatch = /^\[progress\]\s+[\d.]+\/[\d.]+\s+MiB\s+\(([\d.]+)%\)\s*·\s*([\d.]+)\s+MiB\/s(?:\s*·\s*分片\s+(\d+)\/(\d+))?/i.exec(s);
  if (progMatch) {
    const pct = Math.min(100, Math.max(0, Math.round(Number(progMatch[1]))));
    const speed = progMatch[2];
    const done = progMatch[3];
    const total = progMatch[4];
    return {
      subIndex: pct,
      subTotal: 100,
      subStep: done && total ? `${done}/${total} · ${speed} MiB/s` : `${speed} MiB/s`,
      subDetail: s.slice(0, 120),
    };
  }
  const stepMatch = /^\[(\d+)\/(\d+)\]\s+([A-Za-z0-9_-]+)(?::|\s|$)/.exec(s);
  if (stepMatch) {
    const idx = Number(stepMatch[1]);
    const total = Number(stepMatch[2]);
    if (total > 0 && idx >= 0 && idx <= total) {
      return { subIndex: idx, subTotal: total, subStep: stepMatch[3], subDetail: s.slice(0, 120) };
    }
  }
  const planMatch = /^\[plan\]\s+(\d+\s+files\s+\+\s+\d+\s+Spine\s+models)/i.exec(s);
  if (planMatch) {
    return { subStep: '规划完成', subDetail: planMatch[1] };
  }
  const dlMatch = /ok\s+(\d+),\s*skip(?:ped)?\s+(\d+),\s*miss(?:ing)?\s+(\d+)/i.exec(s);
  if (dlMatch) {
    return { subStep: '汇总', subDetail: `完成 ${dlMatch[1]} / 跳过 ${dlMatch[2]} / 缺失 ${dlMatch[3]}` };
  }
  if (/^\[(?:shard|retry)\]/i.test(s)) {
    return { subDetail: s.slice(0, 120) };
  }
  if (/^done\b/i.test(s) || /^AB root:/i.test(s) || /wrote\s+/i.test(s) || /extracted/i.test(s)) {
    return { subDetail: s.slice(0, 120) };
  }
  return null;
}

/** 创建启动器 HTTP 服务实例（方便测试注入 root / probeImpl / spawnImpl）。 */
export function createLauncherServer({
  root = DEFAULT_ROOT,
  gamePort = 3000,
  gameHost = '::',
  fetchImpl = fetch,
  spawnImpl = spawn,
  uiDir = UI_DIR,
} = {}) {
  const sseClients = new Set();
  const logHistory = [];
  const MAX_HISTORY = 1200;
  const LOG_FLUSH_MS = 40;
  let sseLogBuffer = [];
  let sseLogTimer = null;

  let activeProc = null;
  let stopRequested = false;
  let taskState = {
    running: false,
    step: '',
    index: 0,
    total: 0,
    subIndex: 0,
    subTotal: 0,
    subStep: '',
    subDetail: '',
    startedAt: null,
    lastLogAt: null,
    elapsedSec: 0,
    logCount: 0,
    exitCode: null,
    command: '',
  };
  let taskStartMs = 0;
  let lastTaskEmitMs = 0;
  let heartbeatTimer = null;
  let gameProc = null;
  let lastProbe = null;

  function emit(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function flushLogBuffer() {
    if (sseLogTimer) {
      clearTimeout(sseLogTimer);
      sseLogTimer = null;
    }
    if (!sseLogBuffer.length) return;
    const batch = sseLogBuffer;
    sseLogBuffer = [];
    if (sseClients.size > 0) {
      emit('logs', batch);
    }
  }

  function pushLog(stream, text) {
    const entry = {
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      ts: new Date().toISOString(),
      stream,
      text: String(text ?? ''),
    };
    logHistory.push(entry);
    if (logHistory.length > MAX_HISTORY) logHistory.shift();
    sseLogBuffer.push(entry);
    if (sseLogBuffer.length >= 80) {
      flushLogBuffer();
    } else if (!sseLogTimer) {
      sseLogTimer = setTimeout(flushLogBuffer, LOG_FLUSH_MS);
    }
  }

  function updateTask(patch, { force = true } = {}) {
    taskState = { ...taskState, ...patch };
    const now = Date.now();
    if (force || now - lastTaskEmitMs >= 250) {
      lastTaskEmitMs = now;
      emit('task', taskState);
    }
  }

  function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      if (!taskState.running || !taskStartMs) return;
      updateTask({ elapsedSec: Math.floor((Date.now() - taskStartMs) / 1000) }, { force: true });
    }, 1000);
    heartbeatTimer.unref?.();
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function trackChildProgress(line) {
    const now = Date.now();
    const patch = {
      lastLogAt: new Date(now).toISOString(),
      logCount: (taskState.logCount || 0) + 1,
      elapsedSec: taskStartMs ? Math.floor((now - taskStartMs) / 1000) : 0,
    };
    const prog = parseProgressLine(line);
    if (prog) {
      if (prog.subIndex != null) patch.subIndex = prog.subIndex;
      if (prog.subTotal != null) patch.subTotal = prog.subTotal;
      if (prog.subStep) patch.subStep = prog.subStep;
      if (prog.subDetail) patch.subDetail = prog.subDetail;
      updateTask(patch, { force: true });
    } else {
      updateTask(patch, { force: false });
    }
  }

  async function runQueue(plan, initialMissing) {
    stopRequested = false;
    taskStartMs = Date.now();
    const startedIso = new Date(taskStartMs).toISOString();
    updateTask({
      running: true,
      partial: false,
      index: 0,
      total: plan.commands.length,
      subIndex: 0,
      subTotal: 0,
      subStep: '',
      subDetail: '',
      startedAt: startedIso,
      lastLogAt: startedIso,
      elapsedSec: 0,
      logCount: 0,
      exitCode: null,
      step: '准备执行',
      command: '',
    });
    startHeartbeat();

    pushLog('system', `══ 启动下载/提取任务（源：${plan.mirror.label}${plan.mirror.proxyPrefix ? ` · ${plan.mirror.proxyPrefix}` : ''}）══`);
    pushLog('system', `已勾选分组：${plan.selected.join(', ')}`);
    if (plan.commands.some((c) => c.id === 'fetch-assets')) {
      pushLog('system', `在线解包源：${UPSTREAM_REPOS.map((r) => r.name).join(' / ')}`);
    }

    let finalCode = 0;
    let distributionFailed = false;
    for (let i = 0; i < plan.commands.length; i++) {
      if (stopRequested) {
        pushLog('warn', '任务已被用户中止。');
        finalCode = 130;
        break;
      }
      const step = plan.commands[i];
      if (step.id === 'fetch-assets' && plan.commands[0]?.id === 'distribution' && quickVerifyAssets(root).allPublicPresent) {
        pushLog('system', '公共资源已齐全，跳过逐文件下载。');
        continue;
      }
      updateTask({
        index: i + 1,
        step: step.title,
        command: step.displayCmd,
        subIndex: 0,
        subTotal: 0,
        subStep: '',
        subDetail: '',
      });
      pushLog('cmd', `${root}> ${step.displayCmd}`);

      const code = await new Promise((resolve) => {
        const outState = { carry: '' };
        const errState = { carry: '' };
        let child;
        try {
          child = spawnImpl(step.cmd, step.args, {
            cwd: root,
            env: { ...process.env, ...step.env },
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
          });
        } catch (err) {
          pushLog('stderr', `启动进程失败：${err.message}`);
          resolve(1);
          return;
        }
        activeProc = child;
        child.stdout?.on('data', (chunk) => splitLines(chunk, outState, (l) => {
          pushLog('stdout', l);
          trackChildProgress(l);
        }));
        child.stderr?.on('data', (chunk) => splitLines(chunk, errState, (l) => {
          pushLog('stderr', l);
          trackChildProgress(l);
        }));
        child.on('error', (err) => pushLog('stderr', `进程错误：${err.message}`));
        child.on('close', (exitCode, signal) => {
          if (outState.carry) pushLog('stdout', outState.carry);
          if (errState.carry) pushLog('stderr', errState.carry);
          activeProc = null;
          resolve(exitCode ?? (signal ? 130 : 1));
        });
      });

      if (code !== 0 && !step.optional) {
        pushLog('stderr', `[EXIT ${code}] 步骤「${step.title}」失败，已停止后续步骤。`);
        finalCode = code;
        break;
      }
      if (code !== 0 && step.optional) {
        if (step.id === 'distribution') {
          distributionFailed = true;
          pushLog('warn', '分片未全部安装，保留断点并继续可用的备用步骤。');
        } else pushLog('warn', `[EXIT ${code}] 校验步骤发现告警，请查看上方日志。`);
      } else {
        pushLog('system', `[EXIT 0] 完成：${step.title}`);
      }
    }

    stopHeartbeat();
    const totalElapsed = taskStartMs ? Math.floor((Date.now() - taskStartMs) / 1000) : 0;
    taskStartMs = 0;
    const status = inspectStatus(root, { gamePort, gameRunning: !!gameProc, taskState });
    const a = status.assets;
    let partial;
    let summary;
    if (plan.sourceMode === 'modelscope') {
      const checkIds = new Set();
      for (const id of plan.selected) {
        if (id === 'voice_all') {
          checkIds.add('voice_cn');
          checkIds.add('voice_jp');
        } else {
          checkIds.add(id);
        }
      }
      const incomplete = [...checkIds].filter((id) => {
        if (id === 'maps') return (a.buckets?.maps?.missing || 0) > 0 || !status.local?.manifest;
        if (id === 'local_fx_lobby') return !status.local?.fx;
        if (id === 'skins') return status.groupStatus?.skins !== 'ready';
        if (['chibis', 'ui', 'sfx_bgm', 'voice_cn', 'voice_jp'].includes(id)) {
          return (a.buckets?.[id]?.missing || 0) > 0;
        }
        return false;
      });
      partial = !stopRequested && (distributionFailed || incomplete.length > 0);
      summary = distributionFailed
        ? '分片校验未通过'
        : incomplete.length
          ? `已选分组仍有 ${incomplete.length} 项未就绪`
          : '';
      if (partial) {
        pushLog('warn', `魔搭分片${summary}，可以先启动游戏。`);
      }
    } else {
      partial = !stopRequested && (!a.allPresent || distributionFailed);
      summary = !a.manifest ? '资源清单未生成' : a.missing ? '仍缺 ' + a.missing + ' 项' : '分片校验未通过';
      if (partial) {
        pushLog('warn', '公开资源' + summary + '，可以先启动游戏。');
        if (a.missing && a.missing >= initialMissing) pushLog('warn', '缺失数量没有减少，请导出缺失清单并核对下载报告，避免反复重试。');
      }
    }
    updateTask({
      running: false, partial,
      elapsedSec: totalElapsed,
      subIndex: 0,
      subTotal: 0,
      subStep: '',
      subDetail: '',
      step: stopRequested ? '已中止' : partial ? summary : finalCode === 0 ? '全部完成' : '执行失败',
      exitCode: finalCode,
      command: '',
    });
    status.task = taskState;
    emit('status', status);
    pushLog(finalCode === 0 && !partial ? 'system' : 'warn', finalCode === 0 && !partial ? '══ 所有选中任务已执行完毕 ══' : `══ 任务结束（退出码 ${finalCode}）══`);
    flushLogBuffer();
  }

  async function startGameServer() {
    const before = await probePort(gamePort, gameHost);
    if (before.state === 'ours') {
      const url = `http://localhost:${gamePort}`;
      pushLog('system', `游戏服务器已在运行：${url}`);
      emit('game', { running: true, url });
      return { ok: true, alreadyRunning: true, url };
    }
    if (before.state !== 'free') {
      throw new Error(`端口 ${gamePort} 被其他程序占用（${before.code || before.state}）`);
    }
    if (gameProc) throw new Error('游戏服务正在启动，请稍后再试。');
    const serverArgs = [path.join(root, 'server', 'index.js')];
    pushLog('cmd', `${root}> node server/index.js (PORT=${gamePort})`);
    const child = spawnImpl(process.execPath, serverArgs, {
      cwd: root,
      env: { ...process.env, PORT: String(gamePort), HOST: gameHost },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    gameProc = child;
    child.once('error', err => {
      if (gameProc !== child) return;
      gameProc = null;
      pushLog('stderr', '游戏服务启动失败：' + err.message);
      emit('game', { running: false, url: `http://localhost:${gamePort}` });
    });
    const outState = { carry: '' };
    const errState = { carry: '' };
    child.stdout?.on('data', (chunk) => splitLines(chunk, outState, (l) => pushLog('stdout', l)));
    child.stderr?.on('data', (chunk) => splitLines(chunk, errState, (l) => pushLog('stderr', l)));
    child.on('exit', (code) => {
      if (outState.carry) pushLog('stdout', outState.carry);
      if (errState.carry) pushLog('stderr', errState.carry);
      gameProc = null;
      pushLog('system', `游戏服务器已退出（code=${code ?? 0}）`);
      emit('game', { running: false, url: `http://localhost:${gamePort}` });
      emit('status', inspectStatus(root, { gamePort, gameRunning: false, taskState }));
    });
    const url = `http://localhost:${gamePort}`;
    // 后台等待健康检查完成后再通知前端打开
    (async () => {
      const until = Date.now() + 25000;
      while (Date.now() < until && gameProc === child) {
        const p = await probePort(gamePort, gameHost);
        if (p.state === 'ours') {
          pushLog('system', `游戏服务器已就绪：${url}`);
          emit('game', { running: true, url, ready: true });
          emit('status', inspectStatus(root, { gamePort, gameRunning: true, taskState }));
          return;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (gameProc === child) {
        pushLog('warn', '等待游戏服务就绪超时，请检查终端日志后重试。');
        emit('game', { running: false });
      }
    })();
    return { ok: true, url };
  }

  function stopGameServer() {
    if (!gameProc) return { ok: true, stopped: false };
    try {
      gameProc.kill('SIGTERM');
    } catch {
      // ignore
    }
    return { ok: true, stopped: true };
  }

  const server = http.createServer(async (req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsed.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/catalog') {
        return sendJson(res, 200, {
          resources: RESOURCE_GROUPS,
          mirrors: MIRROR_CANDIDATES,
          upstreamRepos: UPSTREAM_REPOS,
          lastProbe,
        });
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const running = !!gameProc || (await probePort(gamePort, gameHost).then((p) => p.state === 'ours').catch(() => false));
        return sendJson(res, 200, inspectStatus(root, { gamePort, gameRunning: running, taskState }));
      }

      if (req.method === 'POST' && pathname === '/api/mirrors/probe') {
        const body = await readBody(req);
        const primaryOnly = body.primaryOnly === true;
        const customPrefix = String(body.customPrefix || '').trim();
        if (customPrefix) {
          normalizeProxyPrefix(customPrefix);
        }
        const probe = await probeAllMirrors({ customPrefix, distributionProbe: getDistributionProbe(root), primaryOnly, fetchImpl });
        if (!primaryOnly || !lastProbe || lastProbe.primaryOnly) {
          lastProbe = probe;
        }
        const best = probe.mirrors.find((m) => m.id === probe.recommendedId);
        if (primaryOnly) {
          const distMeta = inspectDistributionMeta(root);
          const label = distMeta?.primarySourceLabel || best?.label || '主源';
          pushLog('system', `[测速] 主源连通性：${best ? `${label} (${best.message})` : '无可用响应'}`);
        } else {
          pushLog('system', `[测速] 完成 ${probe.mirrors.length} 个源探测，推荐：${best ? `${best.label} (${best.message})` : '无可用响应'}`);
        }
        emit('probe', probe);
        return sendJson(res, 200, probe);
      }

      if (req.method === 'POST' && pathname === '/api/client/check') {
        const body = await readBody(req);
        const dir = String(body.dir || '').trim();
        const valid = isValidClientDir(dir);
        return sendJson(res, 200, { valid, dir: valid ? path.normalize(dir) : dir });
      }

      if (req.method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        res.write(`event: task\ndata: ${JSON.stringify(taskState)}\n\n`);
        if (logHistory.length) {
          res.write(`event: logs\ndata: ${JSON.stringify(logHistory)}\n\n`);
        }
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/assets/missing') {
        const { sampleMissing, buckets, total, present, missing, hasAssetsManifest } = quickVerifyAssets(root, { includeMissing: true });
        res.setHeader('Content-Disposition', 'attachment; filename="missing-assets.json"');
        const prior = readJsonSafe(path.join(root, '.cache', 'assets-report.json'))?.coverage;
        const coverage = {};
        const unknown = new Set(sampleMissing);
        for (const key of ['planned', 'localOnly', 'outsidePlan']) {
          coverage[key] = Array.isArray(prior?.[key]) ? prior[key].filter(url => unknown.delete(url)) : [];
        }
        coverage.unclassified = [...unknown];
        return sendJson(res, 200, { hasAssetsManifest, total, present, missing, buckets, paths: sampleMissing, coverage });
      }

      if (req.method === 'POST' && pathname === '/api/verify') {
        const running = !!gameProc || (await probePort(gamePort, gameHost).then((p) => p.state === 'ours').catch(() => false));
        const status = inspectStatus(root, { gamePort, gameRunning: running, taskState });
        const a = status.assets;
        if (!a.manifest) {
          pushLog('warn', `[快速校验] 未找到有效 data/assets.json（耗时 ${a.verifyMs}ms）`);
        } else if (a.missing === 0) {
          pushLog('system', `[快速校验] 公开资源已完整就绪：${a.present}/${a.total}（缺失 0，耗时 ${a.verifyMs}ms）`);
        } else {
          pushLog('warn', `[快速校验] 已存在 ${a.present}/${a.total}，缺失 ${a.missing} 项（耗时 ${a.verifyMs}ms）`);
        }
        emit('status', status);
        return sendJson(res, 200, status);
      }

      if (req.method === 'POST' && pathname === '/api/download/start') {
        if (taskState.running) {
          return sendJson(res, 409, { error: '已有下载/提取任务正在运行' });
        }
        const body = await readBody(req);
        const hasDist = fs.existsSync(path.join(root, DISTRIBUTION_INDEX));
        const sourceMode = body.sourceMode === 'local_github' ? 'local_github' : (hasDist ? 'modelscope' : 'local_github');
        const client = detectArknightsClient(root);
        const gameDir = String(body.gameDir || '').trim();
        const verify = quickVerifyAssets(root);
        let extractLocal = false;
        let skipNetwork = false;
        if (sourceMode === 'modelscope') {
          pushLog('system', '[模式] 首选魔搭高速分片下载（免本机客户端提取，不走 GitHub 逐文件拉取）。');
        } else {
          extractLocal = body.extractLocal !== false;
          skipNetwork = verify.allPublicPresent;
          if (skipNetwork) {
            pushLog('system', `[快速校验] 公开资源已完整就绪（${verify.present}/${verify.total}，耗时 ${verify.elapsedMs}ms），自动跳过在线下载，避免重复下载。`);
          } else if (verify.hasAssetsManifest) {
            pushLog('system', `[快速校验] 已存在 ${verify.present}/${verify.total}，缺失 ${verify.missing} 项（耗时 ${verify.elapsedMs}ms），将使用 --add-only 仅补齐缺失文件。`);
          }
          if (!extractLocal) {
            pushLog('system', '[模式] 仅在线下载（已跳过本机客户端提取，直接从 GitHub 解包仓库拉取资源）。');
          }
        }
        const plan = buildDownloadCommands({
          distribution: hasDist,
          sourceMode,
          selected: Array.isArray(body.selected) ? body.selected : [],
          useMirror: !!body.useMirror,
          mirrorId: String(body.mirrorId || 'direct'),
          customPrefix: String(body.customPrefix || ''),
          gameDir,
          hasClient: client.found || isValidClientDir(gameDir),
          extractLocal,
          skipNetwork,
          concurrency: body.concurrency,
        });
        void runQueue(plan, verify.missing);
        return sendJson(res, 202, { ok: true, plan: { sourceMode: plan.sourceMode, mirror: plan.mirror, selected: plan.selected, extractLocal, skippedNetwork: skipNetwork, commands: plan.commands.map((c) => c.displayCmd) } });
      }

      if (req.method === 'POST' && pathname === '/api/download/stop') {
        stopRequested = true;
        if (activeProc) {
          try {
            activeProc.kill('SIGTERM');
          } catch {
            // ignore
          }
        }
        pushLog('warn', '[用户] 已发送停止信号...');
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/game/start') {
        const result = await startGameServer();
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && pathname === '/api/game/stop') {
        return sendJson(res, 200, stopGameServer());
      }

      // 静态前端托管
      if (req.method === 'GET' && pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const safePath = path.normalize(path.join(uiDir, rel));
        if (!safePath.startsWith(path.normalize(uiDir))) {
          return sendJson(res, 403, { error: 'Forbidden' });
        }
        if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
          const ext = path.extname(safePath).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME[ext] || 'application/octet-stream',
            'Cache-Control': 'no-store',
          });
          fs.createReadStream(safePath).pipe(res);
          return;
        }
      }

      return sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      return sendJson(res, 400, { error: err?.message || String(err) });
    }
  });

  async function close() {
    stopRequested = true;
    stopHeartbeat();
    flushLogBuffer();
    if (activeProc) {
      try { activeProc.kill('SIGTERM'); } catch { /* ignore */ }
    }
    if (gameProc) {
      try { gameProc.kill('SIGTERM'); } catch { /* ignore */ }
    }
    for (const res of sseClients) {
      try { res.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, close, pushLog, inspectStatus: () => inspectStatus(root, { gamePort, gameRunning: !!gameProc, taskState }) };
}

/** CLI 入口：node tools/launcher-server.mjs [--port=3099] [--game-port=3000] [--no-open] */
async function main(argv) {
  let port = 0;
  let gamePort = Number(process.env.PORT) || 3000;
  let shouldOpen = true;
  for (const a of argv) {
    const [k, v] = a.split('=');
    if (k === '--port') port = Number(v) || 0;
    else if (k === '--game-port') gamePort = Number(v) || gamePort;
    else if (a === '--no-open') shouldOpen = false;
  }

  const app = createLauncherServer({ root: DEFAULT_ROOT, gamePort });
  await new Promise((resolve) => app.server.listen(port, '127.0.0.1', resolve));
  const addr = app.server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://127.0.0.1:${actualPort}`;
  app.pushLog('system', `卫戍协议：盟约 · 现代化启动器已就绪：${url}`);
  console.log(`[launcher] ${url}`);
  if (shouldOpen) openBrowser(url);

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await main(process.argv.slice(2));
}
