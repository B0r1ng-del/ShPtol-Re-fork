/* global document, window, EventSource */
const MAX_LOGS = 1500;
const MAX_DOM_LINES = 600;
const MAX_LINE_DISPLAY_CHARS = 1200;

const state = {
  catalog: { resources: [], mirrors: [] },
  status: null,
  selected: new Set(),
  sourceMode: 'modelscope',
  sourceMenuExpanded: false,
  mirrorsProbedFull: false,
  extractLocal: false,
  useMirror: false,
  mirrorId: 'direct',
  mirrorListExpanded: false,
  mirrors: [],
  probing: false,
  logs: [],
  task: { running: false, index: 0, total: 0, step: '', exitCode: null },
};

let pendingLogs = [];
let logFlushRaf = 0;

const el = {
  appVersion: document.getElementById('appVersion'),
  assetsChip: document.getElementById('assetsChip'),
  clientChip: document.getElementById('clientChip'),
  firstRunBanner: document.getElementById('firstRunBanner'),
  resourceGrid: document.getElementById('resourceGrid'),
  quickVerifyBtn: document.getElementById('quickVerifyBtn'),
  sourceModeLabel: document.getElementById('sourceModeLabel'),
  primarySpeedBadge: document.getElementById('primarySpeedBadge'),
  sourceModeHint: document.getElementById('sourceModeHint'),
  toggleSourceMenuBtn: document.getElementById('toggleSourceMenuBtn'),
  sourceDropdown: document.getElementById('sourceDropdown'),
  sourceOptModelScope: document.getElementById('sourceOptModelScope'),
  sourceOptLegacy: document.getElementById('sourceOptLegacy'),
  legacyOptionsPanel: document.getElementById('legacyOptionsPanel'),
  extractLocalCheckbox: document.getElementById('extractLocalCheckbox'),
  upstreamLinks: document.getElementById('upstreamLinks'),
  gameDirInput: document.getElementById('gameDirInput'),
  checkClientBtn: document.getElementById('checkClientBtn'),
  clientHint: document.getElementById('clientHint'),
  useMirrorCheckbox: document.getElementById('useMirrorCheckbox'),
  mirrorSummary: document.getElementById('mirrorSummary'),
  toggleMirrorListBtn: document.getElementById('toggleMirrorListBtn'),
  closeMirrorListBtn: document.getElementById('closeMirrorListBtn'),
  mirrorPopover: document.getElementById('mirrorPopover'),
  mirrorList: document.getElementById('mirrorList'),
  reprobeBtn: document.getElementById('reprobeBtn'),
  customProxyRow: document.getElementById('customProxyRow'),
  customPrefixInput: document.getElementById('customPrefixInput'),
  probeCustomBtn: document.getElementById('probeCustomBtn'),
  customProxyHint: document.getElementById('customProxyHint'),
  progressWrap: document.getElementById('progressWrap'),
  progressFill: document.getElementById('progressFill'),
  progressText: document.getElementById('progressText'),
  selectionSummary: document.getElementById('selectionSummary'),
  stopDownloadBtn: document.getElementById('stopDownloadBtn'),
  startDownloadBtn: document.getElementById('startDownloadBtn'),
  launchGameBtn: document.getElementById('launchGameBtn'),
  termBody: document.getElementById('termBody'),
  termState: document.getElementById('termState'),
  termLineCount: document.getElementById('termLineCount'),
  termLastCmd: document.getElementById('termLastCmd'),
  logFilterInput: document.getElementById('logFilterInput'),
  toggleTimestamp: document.getElementById('toggleTimestamp'),
  toggleAutoScroll: document.getElementById('toggleAutoScroll'),
  copyLogBtn: document.getElementById('copyLogBtn'),
  clearLogBtn: document.getElementById('clearLogBtn'),
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtTime(iso) {
  try {
    const d = new Date(iso);
    return d.toTimeString().slice(0, 8);
  } catch {
    return '';
  }
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function fmtElapsed(sec) {
  const n = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(n / 60);
  const s = n % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtIdleSeconds(lastLogAt) {
  if (!lastLogAt) return '';
  const diff = Math.max(0, Math.floor((Date.now() - new Date(lastLogAt).getTime()) / 1000));
  return diff <= 1 ? '刚刚有输出' : `最近输出 ${diff}s 前`;
}

function syncExtractLocalUi() {
  if (el.extractLocalCheckbox) el.extractLocalCheckbox.checked = state.extractLocal;
  if (el.gameDirInput) el.gameDirInput.disabled = !state.extractLocal;
  if (el.checkClientBtn) el.checkClientBtn.disabled = !state.extractLocal;
}

function renderSourceMode() {
  const hasDist = !!state.status?.distribution;
  const isModelScope = state.sourceMode === 'modelscope' && hasDist;
  if (!hasDist && state.sourceMode === 'modelscope') state.sourceMode = 'local_github';

  if (el.clientChip) el.clientChip.hidden = isModelScope;
  if (el.sourceDropdown) el.sourceDropdown.hidden = !state.sourceMenuExpanded;
  if (el.legacyOptionsPanel) el.legacyOptionsPanel.hidden = isModelScope;
  if (el.toggleSourceMenuBtn) {
    el.toggleSourceMenuBtn.setAttribute('aria-expanded', String(state.sourceMenuExpanded));
    el.toggleSourceMenuBtn.textContent = state.sourceMenuExpanded
      ? '收起方式菜单 ▴'
      : (isModelScope ? '其他方式：本机提取 + GitHub 补全 ▾' : '切换下载方式 ▾');
  }

  const msLabel = state.status?.distributionMeta?.primarySourceLabel || '魔搭高速分片 (ModelScope)';
  if (el.sourceModeLabel) {
    el.sourceModeLabel.textContent = isModelScope ? `首选：${msLabel}` : '当前：本机提取 + GitHub 补全';
  }
  if (el.sourceModeHint) {
    el.sourceModeHint.textContent = isModelScope ? '免本机提取 · 免 GitHub' : '按需配置本机路径与镜像源';
  }

  const directMirror = state.mirrors.find((m) => m.id === 'direct');
  if (el.primarySpeedBadge) {
    if (!hasDist) {
      el.primarySpeedBadge.hidden = true;
    } else {
      el.primarySpeedBadge.hidden = false;
      if (!isModelScope) {
        el.primarySpeedBadge.className = 'badge optional';
        el.primarySpeedBadge.textContent = '回退模式';
      } else if (state.probing) {
        el.primarySpeedBadge.className = 'badge optional';
        el.primarySpeedBadge.textContent = '测速中…';
      } else if (directMirror?.ok) {
        el.primarySpeedBadge.className = 'badge ready';
        el.primarySpeedBadge.textContent = `连通 ${directMirror.message}`;
      } else if (directMirror?.status === 'fail') {
        el.primarySpeedBadge.className = 'badge partial';
        el.primarySpeedBadge.textContent = `兜底可用 · ${directMirror.message}`;
      } else {
        el.primarySpeedBadge.className = 'badge ready';
        el.primarySpeedBadge.textContent = '国内直连';
      }
    }
  }

  const msRadio = el.sourceOptModelScope?.querySelector('input');
  const legacyRadio = el.sourceOptLegacy?.querySelector('input');
  if (msRadio) {
    msRadio.disabled = !hasDist;
    msRadio.checked = isModelScope;
  }
  if (legacyRadio) legacyRadio.checked = !isModelScope;
  el.sourceOptModelScope?.classList.toggle('selected', isModelScope);
  el.sourceOptModelScope?.classList.toggle('disabled', !hasDist);
  el.sourceOptLegacy?.classList.toggle('selected', !isModelScope);

  if (el.startDownloadBtn) {
    el.startDownloadBtn.textContent = isModelScope ? '从魔搭高速下载' : '开始提取 / GitHub 补全';
  }
  syncExtractLocalUi();
}

function setSourceMode(mode) {
  const hasDist = !!state.status?.distribution;
  const next = mode === 'modelscope' && hasDist ? 'modelscope' : 'local_github';
  if (state.sourceMode === next) {
    renderSourceMode();
    return;
  }
  state.sourceMode = next;
  if (next === 'local_github') {
    if (state.status?.local?.client?.found && !state.extractLocal) {
      state.extractLocal = true;
    }
    renderSourceMode();
    renderResources();
    window.requestAnimationFrame(() => {
      el.legacyOptionsPanel?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
    if (!state.mirrorsProbedFull && !state.probing) {
      void runMirrorProbe({ autoSelect: true, primaryOnly: false });
    }
  } else {
    state.mirrorListExpanded = false;
    renderSourceMode();
    renderResources();
    renderMirrors();
  }
}

function renderUpstreamRepos() {
  if (!el.upstreamLinks) return;
  const repos = state.catalog.upstreamRepos || [];
  if (!repos.length) return;
  el.upstreamLinks.innerHTML = repos
    .map((r) => `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener" title="${escapeHtml(r.role)}">${escapeHtml(r.name)}</a>`)
    .join('<span>·</span>');
}

function renderStatus() {
  const s = state.status;
  if (!s) return;
  el.appVersion.textContent = `v${s.version}`;
  if (s.distribution) el.appVersion.textContent += ' · 分片 ' + s.distribution;
  el.firstRunBanner.hidden = s.assets.allPresent;
  document.getElementById('missingReport').hidden = !s.assets.missing;

  if (s.assets.manifest && s.assets.missing === 0) {
    el.assetsChip.textContent = `已就绪 ${s.assets.present}/${s.assets.total} (${s.assets.verifyMs || 0}ms)`;
    el.assetsChip.className = 'chip ok';
  } else if (s.assets.manifest) {
    el.assetsChip.textContent = `缺 ${s.assets.missing} 项 · 已存 ${s.assets.present}/${s.assets.total}`;
    el.assetsChip.className = 'chip warn';
  } else {
    el.assetsChip.textContent = '首次启动 · 待下载核心资源';
    el.assetsChip.className = 'chip warn';
  }

  if (s.local?.client?.found) {
    el.clientChip.textContent = '已检测到本机客户端';
    el.clientChip.className = 'chip ok';
    if (!el.gameDirInput.value) el.gameDirInput.value = s.local.client.dir;
    el.clientHint.textContent = s.local.client.kind === 'remembered' ? '上次记住' : '已自动发现';
    el.clientHint.title = s.local.client.dir;
    el.clientHint.className = 'client-hint ok';
  } else {
    el.clientChip.textContent = '未检测到客户端（仅在线下载）';
    el.clientChip.className = 'chip';
    el.clientHint.textContent = '';
    el.clientHint.className = 'client-hint';
  }

  el.launchGameBtn.textContent = s.gameRunning ? '打开游戏' : !s.readyToPlay ? '缺少游戏程序' : s.assets.allPresent ? '启动游戏' : '先启动游戏';
  el.launchGameBtn.title = !s.readyToPlay ? '请检查游戏入口文件' : s.assets.allPresent ? '' : '无需等待素材下载完毕';
  el.launchGameBtn.disabled = !s.readyToPlay && !s.gameRunning;
  renderSourceMode();
  renderResources();
}

function statusBadge(st) {
  if (st === 'ready') return '<span class="badge ready">已就绪</span>';
  if (st === 'partial') return '<span class="badge partial">部分就绪</span>';
  if (st === 'missing') return '<span class="badge missing">未下载</span>';
  return '';
}

function renderResources() {
  const gStatus = state.status?.groupStatus || {};
  const isModelScope = state.sourceMode === 'modelscope' && !!state.status?.distribution;
  el.resourceGrid.innerHTML = '';
  for (const r of state.catalog.resources) {
    const selected = state.selected.has(r.id);
    const sourceLabel = isModelScope ? (r.distSourceLabel || '魔搭高速分片') : r.sourceLabel;
    const label = document.createElement('label');
    label.className = `res-card ${r.importance}${selected ? ' selected' : ''}`;
    label.innerHTML = `
      <input type="checkbox" data-res-id="${r.id}" ${selected ? 'checked' : ''} />
      <div class="res-body">
        <div class="res-top">
          <span class="res-title" title="${escapeHtml(r.title)}">${escapeHtml(r.title)}</span>
          <span class="badge ${escapeHtml(r.importance)}">${escapeHtml(r.importanceLabel)}</span>
          ${statusBadge(gStatus[r.id])}
        </div>
        <div class="res-sub" title="${escapeHtml(r.subtitle)}">${escapeHtml(r.subtitle)}</div>
        <div class="res-meta">
          <span>${escapeHtml(sourceLabel)}</span>
          <span>·</span>
          <span>${escapeHtml(r.estimatedSize)}</span>
        </div>
      </div>
    `;
    const input = label.querySelector('input');
    input.addEventListener('change', () => {
      if (input.checked) {
        state.selected.add(r.id);
        if (!isModelScope && r.id === 'local_fx_lobby' && !state.extractLocal) {
          state.extractLocal = true;
          syncExtractLocalUi();
        }
      } else {
        state.selected.delete(r.id);
      }
      renderResources();
      updateSelectionSummary();
    });
    el.resourceGrid.appendChild(label);
  }
  updateSelectionSummary();
}

function updateSelectionSummary() {
  const count = state.selected.size;
  const criticalTotal = state.catalog.resources.filter((r) => r.importance === 'critical').length;
  const criticalPicked = state.catalog.resources.filter((r) => r.importance === 'critical' && state.selected.has(r.id)).length;
  el.selectionSummary.textContent = `已选 ${count} 项（重要资源 ${criticalPicked}/${criticalTotal}）`;
  el.startDownloadBtn.disabled = state.task.running || count === 0;
}

function renderMirrors() {
  el.useMirrorCheckbox.checked = state.useMirror;
  el.mirrorPopover.hidden = !state.mirrorListExpanded;
  el.mirrorList.hidden = false;
  el.toggleMirrorListBtn.setAttribute('aria-expanded', String(state.mirrorListExpanded));
  el.toggleMirrorListBtn.textContent = state.mirrorListExpanded ? '收起节点 ▴' : '展开节点 ▾';
  el.customProxyRow.hidden = !(state.mirrorId === 'custom');

  const current = state.mirrors.find((m) => m.id === state.mirrorId);
  if (state.probing) {
    el.mirrorSummary.textContent = '正在并行测速所有镜像源…';
  } else if (!state.useMirror) {
    const rec = state.mirrors.find((m) => m.recommended);
    el.mirrorSummary.innerHTML = rec
      ? `默认直连 · 测速推荐：<strong>${escapeHtml(rec.label)}</strong>（${escapeHtml(rec.message || '可用')}）`
      : '当前：<strong>GitHub 官方直连</strong>';
  } else if (current) {
    el.mirrorSummary.innerHTML = `已选：<strong>${escapeHtml(current.label)}</strong>（${escapeHtml(current.message || '待测速')}）`;
  }

  el.mirrorList.innerHTML = '';
  for (const m of state.mirrors) {
    const disabled = !!(m.disabledForDistribution || (state.status?.distribution && m.supportsDistribution === false));
    const item = document.createElement('label');
    item.className = `mirror-item${state.mirrorId === m.id && !disabled ? ' selected' : ''}`;
    if (disabled) item.style.opacity = '0.55';
    const speedClass = m.status || 'idle';
    const recBadge = m.recommended ? '<span class="badge ready">推荐</span>' : '';
    const desc = m.proxyPrefix ? `${m.desc} · ${m.proxyPrefix}` : m.desc;
    item.innerHTML = `
      <input type="radio" name="mirrorPick" value="${escapeHtml(m.id)}" ${state.mirrorId === m.id && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''} />
      <div class="mirror-info">
        <div class="mirror-name">${escapeHtml(m.label)} ${recBadge}</div>
        <div class="mirror-desc" title="${escapeHtml(desc)}">${escapeHtml(desc)}</div>
      </div>
      <span class="mirror-speed ${escapeHtml(speedClass)}">${escapeHtml(m.message || '待测速')}</span>
    `;
    const radio = item.querySelector('input');
    radio.addEventListener('change', () => {
      if (disabled) return;
      state.mirrorId = m.id;
      if (m.mode === 'mirror') state.useMirror = true;
      else if (m.mode === 'direct') state.useMirror = false;
      renderMirrors();
    });
    el.mirrorList.appendChild(item);
  }
}

function renderTask() {
  const t = state.task;
  el.stopDownloadBtn.hidden = !t.running;
  el.startDownloadBtn.disabled = t.running || state.selected.size === 0;
  el.progressWrap.hidden = !t.running && t.exitCode === null;

  if (t.running) {
    const base = t.total ? Math.max(0, t.index - 1) / t.total : 0;
    const span = t.total ? 1 / t.total : 1;
    const inner = t.subTotal > 0 ? Math.min(0.95, Math.max(0.05, (t.subIndex - 0.3) / t.subTotal)) : 0.25;
    const pct = Math.max(4, Math.min(98, Math.round((base + span * inner) * 100)));
    el.progressFill.style.width = `${pct}%`;
    el.progressFill.className = 'active';
    const subLabel = t.subTotal > 0 ? ` · [${t.subIndex}/${t.subTotal}] ${t.subStep || ''}` : (t.subStep ? ` · ${t.subStep}` : '');
    const elapsed = fmtElapsed(t.elapsedSec);
    const idle = fmtIdleSeconds(t.lastLogAt);
    el.progressText.textContent = `[${t.index}/${t.total}] ${t.step}${subLabel} · ${elapsed}${idle ? ` · ${idle}` : ''}`;
    el.termState.textContent = '运行中';
    el.termState.className = 'term-state running';
    el.termLastCmd.textContent = t.subDetail || t.command || t.step;
  } else if (t.partial) {
    el.progressFill.style.width = '100%';
    el.progressFill.className = '';
    el.progressText.textContent = t.step + '，可先启动游戏';
    el.termState.textContent = t.exitCode === 0 ? '资源未齐' : '下载未完成';
    el.termState.className = 'term-state err';
  } else if (t.exitCode === 0) {
    el.progressFill.style.width = '100%';
    el.progressFill.className = '';
    el.progressText.textContent = `全部步骤已完成（耗时 ${fmtElapsed(t.elapsedSec)}）`;
    el.termState.textContent = '完成 (0)';
    el.termState.className = 'term-state ok';
  } else if (t.exitCode !== null) {
    el.progressFill.style.width = '100%';
    el.progressFill.className = '';
    el.progressText.textContent = `${t.step}（退出码 ${t.exitCode}）`;
    el.termState.textContent = `异常 (${t.exitCode})`;
    el.termState.className = 'term-state err';
  } else {
    el.progressFill.className = '';
    el.termState.textContent = '空闲';
    el.termState.className = 'term-state';
  }
}

function createLogElement(entry, filter, showTs) {
  const text = entry.text || '';
  if (filter && !text.toLowerCase().includes(filter)) return null;
  const line = document.createElement('div');
  line.className = `log-line ${entry.stream || 'stdout'}`;
  if (showTs) {
    const ts = document.createElement('span');
    ts.className = 'log-ts';
    ts.textContent = fmtTime(entry.ts);
    line.appendChild(ts);
  }
  const msg = document.createElement('span');
  msg.className = 'log-msg';
  msg.textContent = text.length > MAX_LINE_DISPLAY_CHARS
    ? `${text.slice(0, MAX_LINE_DISPLAY_CHARS)}… (已截断，完整内容请点击复制)`
    : text;
  line.appendChild(msg);
  return line;
}

function trimDomLines() {
  const excess = el.termBody.childElementCount - MAX_DOM_LINES;
  if (excess <= 0) return;
  const range = document.createRange();
  range.setStart(el.termBody, 0);
  range.setEnd(el.termBody, excess);
  range.deleteContents();
}

function flushPendingLogs() {
  logFlushRaf = 0;
  if (!pendingLogs.length) return;
  const batch = pendingLogs.length > MAX_DOM_LINES ? pendingLogs.slice(-MAX_DOM_LINES) : pendingLogs;
  pendingLogs = [];

  const filter = el.logFilterInput.value.trim().toLowerCase();
  const showTs = el.toggleTimestamp.checked;
  const frag = document.createDocumentFragment();
  let appended = 0;
  for (const entry of batch) {
    const node = createLogElement(entry, filter, showTs);
    if (node) {
      frag.appendChild(node);
      appended++;
    }
  }
  if (appended > 0) {
    el.termBody.appendChild(frag);
    trimDomLines();
    if (el.toggleAutoScroll.checked) {
      el.termBody.scrollTop = el.termBody.scrollHeight;
    }
  }
  el.termLineCount.textContent = `${state.logs.length} 行输出`;
}

function queueLogEntries(entries) {
  if (!entries || !entries.length) return;
  for (const entry of entries) {
    state.logs.push(entry);
    pendingLogs.push(entry);
  }
  if (state.logs.length > MAX_LOGS) {
    state.logs.splice(0, state.logs.length - MAX_LOGS);
  }
  if (pendingLogs.length > MAX_DOM_LINES * 2) {
    pendingLogs.splice(0, pendingLogs.length - MAX_DOM_LINES);
  }
  if (!logFlushRaf) {
    logFlushRaf = window.requestAnimationFrame(flushPendingLogs);
  }
}

function rebuildLogs() {
  if (logFlushRaf) {
    window.cancelAnimationFrame(logFlushRaf);
    logFlushRaf = 0;
  }
  pendingLogs = [];
  const filter = el.logFilterInput.value.trim().toLowerCase();
  const showTs = el.toggleTimestamp.checked;
  const matched = [];
  for (let i = state.logs.length - 1; i >= 0 && matched.length < MAX_DOM_LINES; i--) {
    const entry = state.logs[i];
    if (!filter || (entry.text || '').toLowerCase().includes(filter)) {
      matched.push(entry);
    }
  }
  const frag = document.createDocumentFragment();
  for (let i = matched.length - 1; i >= 0; i--) {
    const node = createLogElement(matched[i], '', showTs);
    if (node) frag.appendChild(node);
  }
  el.termBody.textContent = '';
  el.termBody.appendChild(frag);
  if (el.toggleAutoScroll.checked) {
    el.termBody.scrollTop = el.termBody.scrollHeight;
  }
  el.termLineCount.textContent = `${state.logs.length} 行输出`;
}

async function runMirrorProbe({ autoSelect = false, primaryOnly = false } = {}) {
  state.probing = true;
  el.reprobeBtn.disabled = true;
  renderSourceMode();
  renderMirrors();
  try {
    const customPrefix = el.customPrefixInput.value.trim();
    const res = await api('/api/mirrors/probe', {
      method: 'POST',
      body: JSON.stringify({ customPrefix, primaryOnly }),
    });
    state.mirrors = res.mirrors || [];
    if (!primaryOnly) state.mirrorsProbedFull = true;
    if (autoSelect && res.recommendedId) {
      const best = state.mirrors.find((m) => m.id === res.recommendedId);
      const disabled = !!(best && (best.disabledForDistribution || (state.status?.distribution && best.supportsDistribution === false)));
      if (best && !disabled) {
        state.mirrorId = res.recommendedId;
        if (best.mode === 'mirror') state.useMirror = true;
        else if (best.mode === 'direct') state.useMirror = false;
      }
    }
    el.customProxyHint.textContent = customPrefix ? '已完成自定义源测速。' : '仅支持 https:// 开头的无鉴权代理前缀。';
    el.customProxyHint.className = 'hint-text';
  } catch (err) {
    el.customProxyHint.textContent = err.message;
    el.customProxyHint.className = 'hint-text err';
  } finally {
    state.probing = false;
    el.reprobeBtn.disabled = false;
    renderSourceMode();
    renderMirrors();
  }
}

let gameTab = null;
function finishLaunch(url) {
  if (gameTab && !gameTab.closed) gameTab.location.replace(url);
  gameTab = null;
  if (state.status) {
    state.status.gameRunning = true;
    state.status.gameUrl = url;
    renderStatus();
  }
}

function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('log', (e) => {
    queueLogEntries([JSON.parse(e.data)]);
  });
  es.addEventListener('logs', (e) => {
    const batch = JSON.parse(e.data);
    if (Array.isArray(batch)) queueLogEntries(batch);
  });
  es.addEventListener('task', (e) => {
    state.task = JSON.parse(e.data);
    renderTask();
  });
  es.addEventListener('status', (e) => {
    state.status = JSON.parse(e.data);
    if (state.status.gameRunning && gameTab) finishLaunch(state.status.gameUrl);
    renderStatus();
  });
  es.addEventListener('probe', (e) => {
    const res = JSON.parse(e.data);
    state.mirrors = res.mirrors || [];
    if (!res.primaryOnly) state.mirrorsProbedFull = true;
    renderSourceMode();
    renderMirrors();
  });
  es.addEventListener('game', (e) => {
    const g = JSON.parse(e.data);
    if (g.ready && g.url) finishLaunch(g.url);
    else if (!g.running) {
      gameTab?.close();
      gameTab = null;
      if (state.status) { state.status.gameRunning = false; renderStatus(); }
    }
  });
}

function bindEvents() {
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      state.selected.clear();
      for (const r of state.catalog.resources) {
        if (p === 'all') state.selected.add(r.id);
        else if (p === 'critical' && r.importance === 'critical') state.selected.add(r.id);
        else if (p === 'recommended' && r.defaultSelected) state.selected.add(r.id);
      }
      renderResources();
    });
  });

  el.toggleSourceMenuBtn?.addEventListener('click', () => {
    state.sourceMenuExpanded = !state.sourceMenuExpanded;
    renderSourceMode();
    if (state.sourceMenuExpanded) {
      window.requestAnimationFrame(() => {
        el.sourceDropdown?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      });
    }
  });

  document.querySelectorAll('input[name="sourceModePick"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) setSourceMode(radio.value);
    });
  });

  el.useMirrorCheckbox.addEventListener('change', () => {
    state.useMirror = el.useMirrorCheckbox.checked;
    if (state.useMirror) {
      const cur = state.mirrors.find((m) => m.id === state.mirrorId);
      if (!cur || cur.mode !== 'mirror') {
        const bestMirror = state.mirrors.find((m) => m.mode === 'mirror' && m.ok) || state.mirrors.find((m) => m.mode === 'mirror');
        if (bestMirror) state.mirrorId = bestMirror.id;
      }
    }
    renderMirrors();
  });

  el.toggleMirrorListBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    state.mirrorListExpanded = !state.mirrorListExpanded;
    renderMirrors();
  });

  el.closeMirrorListBtn.addEventListener('click', () => {
    state.mirrorListExpanded = false;
    renderMirrors();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.mirrorListExpanded) {
      state.mirrorListExpanded = false;
      renderMirrors();
    }
  });

  el.reprobeBtn.addEventListener('click', () => runMirrorProbe({ autoSelect: false, primaryOnly: false }));
  el.probeCustomBtn.addEventListener('click', () => {
    state.mirrorId = 'custom';
    state.useMirror = true;
    runMirrorProbe({ autoSelect: false, primaryOnly: false });
  });

  el.quickVerifyBtn?.addEventListener('click', async () => {
    el.quickVerifyBtn.disabled = true;
    const prev = el.quickVerifyBtn.textContent;
    el.quickVerifyBtn.textContent = '校验中…';
    try {
      state.status = await api('/api/verify', { method: 'POST' });
      renderStatus();
    } catch (err) {
      queueLogEntries([{ ts: new Date().toISOString(), stream: 'stderr', text: `快速校验失败：${err.message}` }]);
    } finally {
      el.quickVerifyBtn.disabled = false;
      el.quickVerifyBtn.textContent = prev;
    }
  });

  el.extractLocalCheckbox?.addEventListener('change', () => {
    state.extractLocal = el.extractLocalCheckbox.checked;
    syncExtractLocalUi();
  });

  el.checkClientBtn.addEventListener('click', async () => {
    const dir = el.gameDirInput.value.trim();
    const res = await api('/api/client/check', { method: 'POST', body: JSON.stringify({ dir }) });
    if (res.valid) {
      el.gameDirInput.value = res.dir;
      el.clientHint.textContent = '校验通过';
      el.clientHint.title = res.dir;
      el.clientHint.className = 'client-hint ok';
    } else {
      el.clientHint.textContent = '目录无效';
      el.clientHint.title = '未在该目录找到 ui/autochess、chararts 或 arts 子目录。';
      el.clientHint.className = 'client-hint err';
    }
  });

  el.startDownloadBtn.addEventListener('click', async () => {
    try {
      await api('/api/download/start', {
        method: 'POST',
        body: JSON.stringify({
          sourceMode: state.sourceMode,
          selected: [...state.selected],
          useMirror: state.sourceMode === 'local_github' ? state.useMirror : false,
          mirrorId: state.sourceMode === 'local_github' ? state.mirrorId : 'direct',
          customPrefix: state.sourceMode === 'local_github' ? el.customPrefixInput.value.trim() : '',
          gameDir: state.sourceMode === 'local_github' ? el.gameDirInput.value.trim() : '',
          extractLocal: state.sourceMode === 'local_github' ? state.extractLocal : false,
        }),
      });
    } catch (err) {
      state.logs.push({ ts: new Date().toISOString(), stream: 'stderr', text: `无法启动任务：${err.message}` });
      rebuildLogs();
    }
  });

  el.stopDownloadBtn.addEventListener('click', () => api('/api/download/stop', { method: 'POST' }));

  el.launchGameBtn.addEventListener('click', async () => {
    if (state.status?.gameRunning) {
      window.open(state.status.gameUrl, '_blank', 'noopener');
      return;
    }
    if (gameTab && !gameTab.closed) { gameTab.focus(); return; }
    // Open on the user gesture. Waiting for SSE first trips popup blockers.
    gameTab = window.open('about:blank', '_blank');
    if (gameTab) {
      gameTab.opener = null;
      gameTab.document.title = '正在启动游戏';
      gameTab.document.body.textContent = '正在等待本地游戏服务就绪…';
    }
    try {
      const result = await api('/api/game/start', { method: 'POST' });
      if (result.alreadyRunning) finishLaunch(result.url);
    } catch (err) {
      gameTab?.close();
      gameTab = null;
      state.logs.push({ ts: new Date().toISOString(), stream: 'stderr', text: `启动游戏失败：${err.message}` });
      rebuildLogs();
    }
  });

  el.logFilterInput.addEventListener('input', rebuildLogs);
  el.toggleTimestamp.addEventListener('change', rebuildLogs);
  el.clearLogBtn.addEventListener('click', () => { state.logs = []; rebuildLogs(); });
  el.copyLogBtn.addEventListener('click', async () => {
    const text = state.logs.map((l) => `${el.toggleTimestamp.checked ? `[${fmtTime(l.ts)}] ` : ''}${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      el.copyLogBtn.textContent = '已复制';
      setTimeout(() => { el.copyLogBtn.textContent = '复制'; }, 1200);
    } catch {
      // ignore
    }
  });
}

async function init() {
  connectEvents();
  bindEvents();
  const [catalog, status] = await Promise.all([api('/api/catalog'), api('/api/status')]);
  state.catalog = catalog;
  state.status = status;
  state.mirrors = (catalog.mirrors || []).map((m) => ({ ...m, status: 'idle', message: '测速中…' }));
  for (const r of catalog.resources) {
    if (r.defaultSelected) state.selected.add(r.id);
  }
  const hasDist = !!status?.distribution;
  state.sourceMode = hasDist ? 'modelscope' : 'local_github';
  state.sourceMenuExpanded = !hasDist;
  state.mirrorsProbedFull = false;
  if (!hasDist && status?.local?.client?.found) {
    state.extractLocal = true;
  }
  renderStatus();
  renderUpstreamRepos();
  syncExtractLocalUi();
  renderMirrors();
  renderTask();
  // 有分片索引时仅测主源（魔搭），不触碰 GitHub；无分片索引时回退全量镜像测速
  if (hasDist) {
    await runMirrorProbe({ autoSelect: false, primaryOnly: true });
  } else {
    await runMirrorProbe({ autoSelect: true, primaryOnly: false });
  }
}

init().catch((err) => {
  state.logs.push({ ts: new Date().toISOString(), stream: 'stderr', text: `启动器初始化失败：${err.message}` });
  rebuildLogs();
});
