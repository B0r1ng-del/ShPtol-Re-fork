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
  probeAllMirrors,
  buildDownloadCommands,
} from './launcher-catalog.mjs';
import { openBrowser } from '../scripts/open-browser.mjs';
import { probePort } from './doctor.mjs';
import { normalizeProxyPrefix } from './assets/sources.mjs';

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

function countDirFiles(dirPath, limit = 50) {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    let count = 0;
    for (const e of entries) {
      if (e.isDirectory() || e.isFile()) count++;
      if (count >= limit) break;
    }
    return count;
  } catch {
    return 0;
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

/** 采集当前资源就绪度（供启动器首次界面与状态徽章展示）。 */
export function inspectStatus(root = DEFAULT_ROOT, { gamePort = 3000, gameRunning = false, taskState = null } = {}) {
  const pkg = readJsonSafe(path.join(root, 'package.json')) || {};
  const assetsManifest = readJsonSafe(path.join(root, 'data', 'assets.json'));
  const localManifest = readJsonSafe(path.join(root, 'data', 'local-assets.json'));
  const fxManifest = readJsonSafe(path.join(root, 'data', 'local-fx.json'));
  const voiceCnCount = countDirFiles(path.join(root, 'public', 'assets', 'audio', 'voice', 'cn'), 10);
  const voiceJpCount = countDirFiles(path.join(root, 'public', 'assets', 'audio', 'voice', 'jp'), 10);
  const lobbyCatalog = fs.existsSync(path.join(root, 'public', 'assets', 'lobby', 'catalog.json'));
  const client = detectArknightsClient(root);

  const hasAssets = !!assetsManifest && Number(assetsManifest?.stats?.files || 0) > 0;
  const hasLocal = !!localManifest && typeof localManifest === 'object' && Object.keys(localManifest.groups || localManifest).length > 0;
  const hasFx = !!fxManifest && Number(fxManifest?.count || Object.keys(fxManifest?.effects || {}).length || 0) > 0;
  const hasVoiceCn = voiceCnCount > 0;
  const hasVoiceJp = voiceJpCount > 0;
  const hasUi = fs.existsSync(path.join(root, 'public', 'assets', 'ui', 'native-autochess', 'layouts.json'));

  const groupStatus = {
    maps: hasAssets && hasLocal ? 'ready' : hasAssets ? 'partial' : 'missing',
    chibis: hasAssets ? 'ready' : 'missing',
    ui: hasAssets && hasUi ? 'ready' : hasAssets ? 'partial' : 'missing',
    sfx_bgm: Number(assetsManifest?.stats?.sfxUnits || 0) > 0 ? 'ready' : 'missing',
    voice_cn: hasVoiceCn ? 'ready' : 'missing',
    voice_jp: hasVoiceJp ? 'ready' : 'missing',
    local_fx_lobby: hasFx && lobbyCatalog ? 'ready' : (hasFx || lobbyCatalog) ? 'partial' : 'missing',
    voice_all: 'optional',
  };

  const firstRun = !hasAssets;
  return {
    version: pkg.version || '0.0.0',
    root,
    firstRun,
    readyToPlay: hasAssets,
    gamePort,
    gameUrl: `http://localhost:${gamePort}`,
    gameRunning,
    assets: {
      manifest: hasAssets,
      files: Number(assetsManifest?.stats?.files || 0),
      bytes: Number(assetsManifest?.stats?.bytes || 0),
      hash: assetsManifest?.hash || '',
      voiceChars: Number(assetsManifest?.stats?.voiceChars || 0),
      voiceJpChars: Number(assetsManifest?.stats?.voiceJpChars || 0),
      sfxUnits: Number(assetsManifest?.stats?.sfxUnits || 0),
    },
    local: {
      manifest: hasLocal,
      fx: hasFx,
      lobbyCatalog,
      client,
    },
    groupStatus,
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
  let taskState = { running: false, step: '', index: 0, total: 0, startedAt: null, exitCode: null, command: '' };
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

  function updateTask(patch) {
    taskState = { ...taskState, ...patch };
    emit('task', taskState);
  }

  async function runQueue(plan) {
    stopRequested = false;
    updateTask({
      running: true,
      index: 0,
      total: plan.commands.length,
      startedAt: new Date().toISOString(),
      exitCode: null,
      step: '准备执行',
      command: '',
    });

    pushLog('system', `══ 启动下载/提取任务（源：${plan.mirror.label}${plan.mirror.proxyPrefix ? ` · ${plan.mirror.proxyPrefix}` : ''}）══`);
    pushLog('system', `已勾选分组：${plan.selected.join(', ')}`);

    let finalCode = 0;
    for (let i = 0; i < plan.commands.length; i++) {
      if (stopRequested) {
        pushLog('warn', '任务已被用户中止。');
        finalCode = 130;
        break;
      }
      const step = plan.commands[i];
      updateTask({ index: i + 1, step: step.title, command: step.displayCmd });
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
        child.stdout?.on('data', (chunk) => splitLines(chunk, outState, (l) => pushLog('stdout', l)));
        child.stderr?.on('data', (chunk) => splitLines(chunk, errState, (l) => pushLog('stderr', l)));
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
        pushLog('warn', `[EXIT ${code}] 校验步骤发现告警，请查看上方日志。`);
      } else {
        pushLog('system', `[EXIT 0] 完成：${step.title}`);
      }
    }

    updateTask({
      running: false,
      step: finalCode === 0 ? '全部完成' : stopRequested ? '已中止' : '执行失败',
      exitCode: finalCode,
      command: '',
    });
    const status = inspectStatus(root, { gamePort, gameRunning: !!gameProc, taskState });
    emit('status', status);
    pushLog(finalCode === 0 ? 'system' : 'warn', finalCode === 0 ? '══ 所有选中任务已执行完毕 ══' : `══ 任务结束（退出码 ${finalCode}）══`);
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
    if (gameProc) {
      return { ok: true, url: `http://localhost:${gamePort}` };
    }
    const serverArgs = [path.join(root, 'server', 'index.js')];
    pushLog('cmd', `${root}> node server/index.js (PORT=${gamePort})`);
    const child = spawnImpl(process.execPath, serverArgs, {
      cwd: root,
      env: { ...process.env, PORT: String(gamePort), HOST: gameHost },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    gameProc = child;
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
        const p = await probePort(gamePort);
        if (p.state === 'ours') {
          pushLog('system', `游戏服务器已就绪：${url}`);
          emit('game', { running: true, url, ready: true });
          emit('status', inspectStatus(root, { gamePort, gameRunning: true, taskState }));
          return;
        }
        await new Promise((r) => setTimeout(r, 300));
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
          lastProbe,
        });
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        const running = !!gameProc || (await probePort(gamePort, gameHost).then((p) => p.state === 'ours').catch(() => false));
        return sendJson(res, 200, inspectStatus(root, { gamePort, gameRunning: running, taskState }));
      }

      if (req.method === 'POST' && pathname === '/api/mirrors/probe') {
        const body = await readBody(req);
        const customPrefix = String(body.customPrefix || '').trim();
        if (customPrefix) {
          normalizeProxyPrefix(customPrefix);
        }
        const probe = await probeAllMirrors({ customPrefix, fetchImpl });
        lastProbe = probe;
        const best = probe.mirrors.find((m) => m.id === probe.recommendedId);
        pushLog('system', `[测速] 完成 ${probe.mirrors.length} 个源探测，推荐：${best ? `${best.label} (${best.message})` : '无可用响应'}`);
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

      if (req.method === 'POST' && pathname === '/api/download/start') {
        if (taskState.running) {
          return sendJson(res, 409, { error: '已有下载/提取任务正在运行' });
        }
        const body = await readBody(req);
        const client = detectArknightsClient(root);
        const gameDir = String(body.gameDir || '').trim();
        const plan = buildDownloadCommands({
          selected: Array.isArray(body.selected) ? body.selected : [],
          useMirror: !!body.useMirror,
          mirrorId: String(body.mirrorId || 'direct'),
          customPrefix: String(body.customPrefix || ''),
          gameDir,
          hasClient: client.found || isValidClientDir(gameDir),
          concurrency: body.concurrency,
        });
        void runQueue(plan);
        return sendJson(res, 202, { ok: true, plan: { mirror: plan.mirror, selected: plan.selected, commands: plan.commands.map((c) => c.displayCmd) } });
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
