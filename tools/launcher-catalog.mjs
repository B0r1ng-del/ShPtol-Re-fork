// 现代化启动器的单一事实源：资源分组清单、重要度标注、镜像源候选、测速与命令编排。
import { GITHUB_PROBE, PROBE_TIMEOUT_MS } from './assets/mirror.mjs';
import { normalizeProxyPrefix } from './assets/sources.mjs';

/**
 * 资源分组清单。
 * importance: 'critical'（重要，建议必选） | 'recommended'（推荐） | 'optional'（可选）
 * sourceType: 'network'（公开镜像下载） | 'local'（本机明日方舟客户端提取） | 'hybrid'（两者结合）
 */
export const RESOURCE_GROUPS = Object.freeze([
  Object.freeze({
    id: 'maps',
    title: '局内地图与战场场景',
    subtitle: '21 张 act1 / act2 / act3 战场场景、地块贴图、网格资源与场景清单',
    importance: 'critical',
    importanceLabel: '重要',
    defaultSelected: true,
    sourceType: 'hybrid',
    sourceLabel: '下载 + 本机提取',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 141 MB',
    tags: ['场景', '地块', '必选推荐'],
  }),
  Object.freeze({
    id: 'chibis',
    title: '干员 / 敌人 / 召唤物小人',
    subtitle: 'Spine 骨骼模型、动作与图集（含本地客户端专属小人）',
    importance: 'critical',
    importanceLabel: '重要',
    defaultSelected: true,
    sourceType: 'hybrid',
    sourceLabel: '下载 + 本机提取',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 501 MB',
    tags: ['Spine', '战斗角色', '必选推荐'],
  }),
  Object.freeze({
    id: 'ui',
    title: '核心 UI 与字体',
    subtitle: '局内 HUD、准备页、原生布局动画、图标及 Bender / 中文字体',
    importance: 'critical',
    importanceLabel: '重要',
    defaultSelected: true,
    sourceType: 'hybrid',
    sourceLabel: '下载 + 本机提取',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 228 MB',
    tags: ['界面', '字体', '必选推荐'],
  }),
  Object.freeze({
    id: 'sfx_bgm',
    title: '战斗音效与背景音乐',
    subtitle: '攻击 / 命中 / 技能 / 登场音效（SFX）及全部局内 BGM',
    importance: 'recommended',
    importanceLabel: '推荐',
    defaultSelected: true,
    sourceType: 'network',
    sourceLabel: '在线下载',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 422 MB',
    tags: ['音效', 'BGM'],
  }),
  Object.freeze({
    id: 'voice_cn',
    title: '中文干员语音（CN）',
    subtitle: '251+ 名干员中文战斗语音（与日语语音独立，可按需勾选）',
    importance: 'optional',
    importanceLabel: '可选',
    defaultSelected: true,
    sourceType: 'network',
    sourceLabel: '在线下载',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 81 MB',
    tags: ['语音', '中文'],
  }),
  Object.freeze({
    id: 'local_fx_lobby',
    title: '大厅动态立绘 / 背景与特效',
    subtitle: '3D 官方特效、动态助理立绘、大厅索引与特效清单',
    importance: 'recommended',
    importanceLabel: '推荐',
    defaultSelected: true,
    sourceType: 'local',
    sourceLabel: '需本机客户端',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 1.21 GB',
    tags: ['特效', '动态立绘', '推荐'],
  }),
  Object.freeze({
    id: 'voice_jp',
    title: '日语干员语音（JP）',
    subtitle: '251+ 名干员日语战斗语音（设置内切换「日本語」时使用）',
    importance: 'optional',
    importanceLabel: '可选',
    defaultSelected: false,
    sourceType: 'network',
    sourceLabel: '在线下载',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 103 MB',
    tags: ['语音', '日语'],
  }),
  Object.freeze({
    id: 'skins',
    title: '干员时装与皮肤立绘',
    subtitle: '302 张干员时装高清立绘（按需勾选，体积较大）',
    importance: 'optional',
    importanceLabel: '可选',
    defaultSelected: false,
    sourceType: 'distribution',
    sourceLabel: '仅魔搭分片',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '约 1.26 GB',
    tags: ['皮肤', '立绘', '可选'],
  }),
  Object.freeze({
    id: 'voice_all',
    title: '非战斗扩展语音（报到/编队）',
    subtitle: '额外包含干员报到、编入队伍、任命队长等语音槽位（--voice-all）',
    importance: 'optional',
    importanceLabel: '可选',
    defaultSelected: false,
    sourceType: 'network',
    sourceLabel: '在线下载',
    distSourceLabel: '魔搭高速分片',
    estimatedSize: '额外约 20 MB',
    tags: ['扩展语音'],
  }),
]);

export const RESOURCE_GROUP_MAP = new Map(RESOURCE_GROUPS.map((g) => [g.id, g]));

/** 公开在线下载实际拉取的解包资源仓库（与 tools/assets/sources.mjs 保持一致）。 */
export const UPSTREAM_REPOS = Object.freeze([
  Object.freeze({
    id: 'yuanyan',
    name: 'ArknightsGameResource',
    repo: 'yuanyan3060/ArknightsGameResource',
    url: 'https://github.com/yuanyan3060/ArknightsGameResource',
    role: '头像 / 立绘 / UI / 图标',
  }),
  Object.freeze({
    id: 'fexli',
    name: 'ArknightsResource',
    repo: 'fexli/ArknightsResource',
    url: 'https://github.com/fexli/ArknightsResource',
    role: '干员 / 道具 / 技能图标补充',
  }),
  Object.freeze({
    id: 'arkModels',
    name: 'Ark-Models',
    repo: 'isHarryh/Ark-Models',
    url: 'https://github.com/isHarryh/Ark-Models',
    role: '干员 / 敌人 / 召唤物 Spine 小人',
  }),
  Object.freeze({
    id: 'aa2',
    name: 'ArknightsAssets2',
    repo: 'ArknightsAssets/ArknightsAssets2',
    url: 'https://github.com/ArknightsAssets/ArknightsAssets2',
    role: '战斗音效 / BGM / 中日语音',
  }),
]);

/** 探测用的相对路径（与 tools/assets/mirror.mjs GITHUB_PROBE 保持同一小图）。 */
const PROBE_PATH = 'yuanyan3060/ArknightsGameResource/main/avatar/char_002_amiya.png';

/**
 * 候选镜像源列表。
 * mode: 'direct' 走 GitHub/jsDelivr 原始链路；'mirror' 启用 proxyPrefix 代理前缀。
 */
export const DEFAULT_FALLBACK_PROXIES = Object.freeze(['https://gh-proxy.com/', 'https://ghfast.top/']);

export const MIRROR_CANDIDATES = Object.freeze([
  Object.freeze({
    id: 'direct',
    label: 'GitHub 官方直连',
    desc: '直连索引主源（如 ModelScope / GitHub Releases），不经代理前缀',
    mode: 'direct',
    proxyPrefix: '',
    probeUrl: GITHUB_PROBE,
    kind: 'official',
    supportsDistribution: true,
  }),
  Object.freeze({
    id: 'jsdelivr',
    label: 'jsDelivr CDN',
    desc: '仅用于旧版逐文件下载，不代理版本分片（分片模式自动走索引主源/镜像）',
    mode: 'direct',
    proxyPrefix: '',
    probeUrl: `https://cdn.jsdelivr.net/gh/yuanyan3060/ArknightsGameResource@main/avatar/char_002_amiya.png`,
    kind: 'cdn',
    supportsDistribution: false,
  }),
  Object.freeze({
    id: 'gh_proxy',
    label: 'gh-proxy.com 镜像',
    desc: '仓库默认 GitHub 代理前缀，直连受阻时推荐',
    mode: 'mirror',
    proxyPrefix: 'https://gh-proxy.com/',
    probeUrl: `https://gh-proxy.com/${GITHUB_PROBE}`,
    kind: 'proxy',
    supportsDistribution: true,
  }),
  Object.freeze({
    id: 'ghfast',
    label: 'ghfast.top 镜像',
    desc: '国内常用备选 GitHub 文件代理前缀',
    mode: 'mirror',
    proxyPrefix: 'https://ghfast.top/',
    probeUrl: `https://ghfast.top/${GITHUB_PROBE}`,
    kind: 'proxy',
    supportsDistribution: true,
  }),
  Object.freeze({
    id: 'custom',
    label: '自定义 HTTPS 代理前缀',
    desc: '填写自建或第三方 HTTPS 前缀（如 https://example.com/）',
    mode: 'mirror',
    proxyPrefix: '',
    probeUrl: '',
    kind: 'custom',
    requiresInput: true,
    supportsDistribution: true,
  }),
]);

export const MIRROR_MAP = new Map(MIRROR_CANDIDATES.map((m) => [m.id, m]));

/** 探测单个镜像候选源：HEAD 小探针并计算 RTT 毫秒数。 */
export async function probeMirrorCandidate(candidate, { customPrefix = '', distributionProbe = null, timeoutMs = PROBE_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  let proxyPrefix = candidate.proxyPrefix || '';
  let probeUrl = candidate.probeUrl || '';

  if (distributionProbe && candidate.supportsDistribution === false) {
    return {
      ...candidate,
      proxyPrefix,
      probeUrl: '',
      ok: false,
      latencyMs: null,
      status: 'idle',
      disabledForDistribution: true,
      message: '不适用于版本分片',
    };
  }

  if (candidate.id === 'custom') {
    const raw = String(customPrefix || '').trim();
    if (!raw) {
      return {
        ...candidate,
        proxyPrefix: '',
        probeUrl: '',
        ok: false,
        latencyMs: null,
        status: 'idle',
        message: '未填写前缀',
      };
    }
    try {
      proxyPrefix = normalizeProxyPrefix(raw);
      probeUrl = `${proxyPrefix}${distributionProbe?.githubUrl || `https://raw.githubusercontent.com/${PROBE_PATH}`}`;
    } catch (err) {
      return {
        ...candidate,
        proxyPrefix: '',
        probeUrl: '',
        ok: false,
        latencyMs: null,
        status: 'invalid',
        message: err.message,
      };
    }
  } else if (distributionProbe) {
    if (candidate.id === 'direct') {
      probeUrl = distributionProbe.primaryUrl || candidate.probeUrl;
    } else if (candidate.mode === 'mirror') {
      probeUrl = `${proxyPrefix}${distributionProbe.githubUrl || GITHUB_PROBE}`;
    }
  }

  const startedAt = Date.now();
  try {
    const res = await fetchImpl(probeUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!res.ok) {
      return {
        ...candidate,
        proxyPrefix,
        probeUrl,
        ok: false,
        latencyMs,
        status: 'fail',
        httpStatus: res.status,
        message: `HTTP ${res.status}`,
      };
    }
    const status = latencyMs <= 450 ? 'fast' : latencyMs <= 1400 ? 'ok' : 'slow';
    return {
      ...candidate,
      proxyPrefix,
      probeUrl,
      ok: true,
      latencyMs,
      status,
      httpStatus: res.status,
      message: `${latencyMs} ms`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const reason = err?.name === 'TimeoutError' ? '超时' : (err?.cause?.code || err?.message || '连接失败');
    return {
      ...candidate,
      proxyPrefix,
      probeUrl,
      ok: false,
      latencyMs,
      status: 'fail',
      message: String(reason),
    };
  }
}

/**
 * 并行对所有候选镜像测速一次，按「可达优先 + 延迟升序」排序，并标出推荐项。
 * primaryOnly=true 时仅探测分片主源（不访问 GitHub 代理/raw 域名）。
 */
export async function probeAllMirrors({ customPrefix = '', distributionProbe = null, primaryOnly = false, timeoutMs = PROBE_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  if (primaryOnly && distributionProbe?.primaryUrl) {
    const directCandidate = MIRROR_MAP.get('direct');
    const directResult = await probeMirrorCandidate(directCandidate, { customPrefix, distributionProbe, timeoutMs, fetchImpl });
    const mirrors = MIRROR_CANDIDATES.map((c) => {
      if (c.id === 'direct') return { ...directResult, recommended: directResult.ok };
      if (c.supportsDistribution === false) {
        return {
          ...c,
          proxyPrefix: '',
          probeUrl: '',
          ok: false,
          latencyMs: null,
          status: 'idle',
          disabledForDistribution: true,
          recommended: false,
          message: '不适用于版本分片',
        };
      }
      return {
        ...c,
        proxyPrefix: c.proxyPrefix || '',
        probeUrl: '',
        ok: false,
        latencyMs: null,
        status: 'idle',
        recommended: false,
        message: '展开后测速',
      };
    });
    return {
      testedAt: new Date().toISOString(),
      primaryOnly: true,
      recommendedId: 'direct',
      mirrors,
    };
  }
  const results = await Promise.all(
    MIRROR_CANDIDATES.map((c) => probeMirrorCandidate(c, { customPrefix, distributionProbe, timeoutMs, fetchImpl })),
  );
  const rank = (r) => {
    if (r.ok) return 0;
    if (r.status === 'idle') return 2;
    if (r.status === 'invalid') return 3;
    return 1;
  };
  const sorted = [...results].sort((a, b) => {
    const dr = rank(a) - rank(b);
    if (dr !== 0) return dr;
    if (a.ok && b.ok) return (a.latencyMs ?? Infinity) - (b.latencyMs ?? Infinity);
    return 0;
  });
  const best = sorted.find((r) => r.ok) || null;
  return {
    testedAt: new Date().toISOString(),
    recommendedId: best ? best.id : 'direct',
    mirrors: sorted.map((r) => ({ ...r, recommended: !!best && r.id === best.id })),
  };
}

/** 校验并解析前端传入的镜像配置。 */
export function resolveMirrorSelection({ useMirror = false, mirrorId = 'direct', customPrefix = '' } = {}) {
  if (!useMirror) {
    return { source: 'direct', proxyPrefix: '', mirrorId: 'direct', label: 'GitHub 官方直连' };
  }
  const candidate = MIRROR_MAP.get(mirrorId) || MIRROR_MAP.get('gh_proxy');
  if (candidate.mode === 'direct') {
    return { source: 'direct', proxyPrefix: '', mirrorId: candidate.id, label: candidate.label };
  }
  const raw = candidate.id === 'custom' ? String(customPrefix || '').trim() : candidate.proxyPrefix;
  if (!raw) throw new Error('请选择有效的镜像源或填写自定义 HTTPS 代理前缀');
  const proxyPrefix = normalizeProxyPrefix(raw);
  return {
    source: 'mirror',
    proxyPrefix,
    mirrorId: candidate.id,
    label: candidate.label,
  };
}

/**
 * 根据用户勾选的资源分组和镜像选择，生成真实、透明的子进程命令队列。
 * 每个命令都会在右侧 CMD 面板完整回显命令行与 stdout/stderr。
 */
export function buildDownloadCommands({
  selected = [],
  useMirror = false,
  mirrorId = 'direct',
  customPrefix = '',
  gameDir = '',
  hasClient = false,
  extractLocal = true,
  skipNetwork = false,
  distribution = false,
  sourceMode,
  concurrency = 16,
  nodeExec = process.execPath,
} = {}) {
  const validIds = [...new Set(selected)].filter((id) => RESOURCE_GROUP_MAP.has(id));
  if (!validIds.length) {
    throw new Error('请至少勾选一项要下载或提取的资源');
  }
  const resolvedMode = sourceMode === 'local_github'
    ? 'local_github'
    : (sourceMode === 'modelscope' ? 'modelscope' : (distribution ? 'modelscope' : 'local_github'));
  const mirror = resolveMirrorSelection({ useMirror, mirrorId, customPrefix });
  const env = {
    SP_ASSET_SOURCE: mirror.source,
    ...(mirror.source === 'mirror' ? { SP_GITHUB_PROXY: mirror.proxyPrefix } : { SP_GITHUB_PROXY: '' }),
  };

  const wantNetwork = validIds.some((id) => {
    const g = RESOURCE_GROUP_MAP.get(id);
    return g.sourceType === 'network' || g.sourceType === 'hybrid';
  });
  const wantLocalCore = validIds.some((id) => ['maps', 'chibis', 'ui'].includes(id));
  const wantLocalExtras = validIds.includes('local_fx_lobby');
  const wantSkins = validIds.includes('skins');
  const wantVoiceJp = validIds.includes('voice_jp');
  const wantVoiceAll = validIds.includes('voice_all');
  const safeConcurrency = Math.max(1, Math.min(64, Number(concurrency) || 16));

  const commands = [];
  if (resolvedMode === 'modelscope' && distribution) {
    const args = ['tools/assets/distribution.mjs', 'install', validIds.join(',')];
    if (mirror.source === 'mirror' && mirror.proxyPrefix) {
      args.push(`--proxy-prefix=${mirror.proxyPrefix}`);
    }
    const fallbackProxies = DEFAULT_FALLBACK_PROXIES.filter((p) => p !== mirror.proxyPrefix);
    if (fallbackProxies.length) {
      args.push(`--fallback-proxies=${fallbackProxies.join(',')}`);
    }
    commands.push({
      id: 'distribution',
      title: '从魔搭高速分片校验并下载资源',
      cmd: nodeExec,
      args,
      displayCmd: 'node ' + args.join(' '),
      env,
      optional: true,
    });
    commands.push({
      id: 'verify',
      title: '校验资源完整性',
      cmd: nodeExec,
      args: ['tools/verify-local-assets.mjs'],
      displayCmd: 'node tools/verify-local-assets.mjs',
      env: {},
      optional: true,
    });
    return { sourceMode: resolvedMode, mirror, selected: validIds, commands };
  }

  const hasDistSkins = wantSkins && distribution;
  if (hasDistSkins) {
    const args = ['tools/assets/distribution.mjs', 'install', 'skins'];
    if (mirror.source === 'mirror' && mirror.proxyPrefix) {
      args.push(`--proxy-prefix=${mirror.proxyPrefix}`);
    }
    const fallbackProxies = DEFAULT_FALLBACK_PROXIES.filter((p) => p !== mirror.proxyPrefix);
    if (fallbackProxies.length) {
      args.push(`--fallback-proxies=${fallbackProxies.join(',')}`);
    }
    commands.push({
      id: 'distribution',
      title: '补齐魔搭皮肤分片',
      cmd: nodeExec,
      args,
      displayCmd: 'node ' + args.join(' '),
      env,
      optional: true,
    });
  }

  if (wantNetwork && !skipNetwork) {
    // 默认使用 --add-only：仅补齐磁盘缺失文件，保留现有 data/assets.json 条目，避免重复下载或误触发 shrinkGuard
    const args = ['tools/fetch-assets.mjs', '--add-only', `--concurrency=${safeConcurrency}`, `--asset-source=${mirror.source}`];
    if (mirror.source === 'mirror' && mirror.proxyPrefix) {
      args.push(`--proxy-prefix=${mirror.proxyPrefix}`);
    }
    if (wantVoiceJp && !validIds.includes('voice_cn')) {
      args.push('--voice-lang=jp');
    }
    if (wantVoiceAll) {
      args.push('--voice-all');
    }
    commands.push({
      id: 'fetch-assets',
      title: '补齐缺失公开资源与重建清单',
      cmd: nodeExec,
      args,
      displayCmd: `node ${args.join(' ')}`,
      env,
    });
  }

  if (extractLocal && (wantLocalCore || wantLocalExtras)) {
    if (hasClient || String(gameDir || '').trim()) {
      const setupArgs = ['tools/setup.mjs', '--local', '--yes'];
      // Do not launch a second full network pass after the explicit network step.
      if (hasDistSkins || wantNetwork || skipNetwork) setupArgs.push('--skip-public-fetch');
      if (String(gameDir || '').trim()) {
        setupArgs.push('--game', String(gameDir).trim());
      }
      commands.push({
        id: 'extract-local',
        title: wantLocalExtras ? '从本机客户端提取核心与扩展资源（含动态立绘/特效）' : '从本机客户端提取场景 / 小人 / UI',
        cmd: nodeExec,
        args: setupArgs,
        displayCmd: `node ${setupArgs.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`,
        env,
      });
    }
  }

  commands.push({
    id: 'verify',
    title: '校验资源完整性',
    cmd: nodeExec,
    args: ['tools/verify-local-assets.mjs'],
    displayCmd: 'node tools/verify-local-assets.mjs',
    env: {},
    optional: true,
  });

  return { sourceMode: resolvedMode, mirror, selected: validIds, commands };
}
