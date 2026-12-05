// 启动脚本用的镜像选源（scripts/start-windows.bat / .ps1 / start.sh 调用，也可单独运行）。
//
// 本机实测（2026-12-04，见 docs/DEPLOY.md §国内镜像下载）：
//   npm  registry.npmjs.org 1230–4154 ms → registry.npmmirror.com 17–18 ms；冷缓存 npm ci 58 s → 3 s
//   pip  pypi.org 294–1076 ms → pypi.tuna.tsinghua.edu.cn 86–90 ms
//   GitHub 直连 4.87 MB/s，比任何前缀代理都快（gh-proxy.com 0.31 MB/s、ghfast.top 1.77 MB/s），
//          所以素材前缀代理只在直连探测失败（被墙）时才启用。
//
// 选不中镜像时打印空行、退出码始终为 0 —— 启动脚本据此退回官方源，绝不让下载失败卡住启动。
// SP_NO_MIRROR=1 关闭全部自动镜像；用户自己设的 npm_config_registry / PIP_INDEX_URL /
// SP_ASSET_SOURCE 一律优先，不被覆盖。

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** npm 镜像（淘宝源，与 registry.npmmirror.com 同源）。 */
export const MIRROR_NPM = 'https://registry.npmmirror.com';
/** PyPI 镜像（清华源）。 */
export const MIRROR_PYPI = 'https://pypi.tuna.tsinghua.edu.cn/simple';
/** PyPI 官方源：作为 pip 的额外索引兜底，镜像挂掉时 pip 会自动改用这里。 */
export const PYPI_OFFICIAL = 'https://pypi.org/simple';
/** 直连探针：一张最小的干员头像（约 56 KB），用来判断 GitHub 原始源通不通。 */
export const GITHUB_PROBE = 'https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/avatar/char_002_amiya.png';
/** 探测超时：镜像都该在 100 ms 内响应，4 s 足够区分「慢」和「不通」。 */
export const PROBE_TIMEOUT_MS = 4000;

/** SP_NO_MIRROR=1/true/yes ⇒ 用户要求全部走官方源。 */
export function mirrorDisabled(env = process.env) {
  return /^(1|true|yes)$/i.test(env.SP_NO_MIRROR || '');
}

/**
 * HEAD 一次 URL，2xx 即算通。任何异常（DNS、超时、证书、拒连）都折算成 false ——
 * 探测只用来选源，不能因为探测本身失败而中断启动。
 * @param {string} url @param {{ timeoutMs?: number, fetchImpl?: typeof fetch }} [opts] @returns {Promise<boolean>}
 */
export async function probe(url, { timeoutMs = PROBE_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/** 探测只用来选源：注入的实现（或任何意外异常）都不能让启动脚本崩掉。 */
async function reachable(url, probeImpl) {
  try { return await probeImpl(url); } catch { return false; }
}

/**
 * 该给 npm 设哪个 registry。返回 '' 表示「不设，交给 npm 的默认/用户配置」。
 * 用户已自己配了 registry，或明确 SP_NO_MIRROR，就不动他的选择。
 * @param {{ env?: object, probeImpl?: typeof probe }} [opts] @returns {Promise<string>}
 */
export async function pickNpmRegistry({ env = process.env, probeImpl = probe } = {}) {
  if (env.npm_config_registry || env.NPM_CONFIG_REGISTRY || mirrorDisabled(env)) return '';
  return (await reachable(`${MIRROR_NPM}/ws`, probeImpl)) ? MIRROR_NPM : '';
}

/**
 * 该给素材下载用哪个源（direct|mirror）。直连通就用直连（实测更快），不通才上前缀代理。
 * 用户显式设了 SP_ASSET_SOURCE 就以他为准。
 * @param {{ env?: object, probeImpl?: typeof probe }} [opts] @returns {Promise<string>}
 */
export async function pickAssetSource({ env = process.env, probeImpl = probe } = {}) {
  if (env.SP_ASSET_SOURCE) return env.SP_ASSET_SOURCE;
  if (mirrorDisabled(env)) return 'direct';
  return (await reachable(GITHUB_PROBE, probeImpl)) ? 'direct' : 'mirror';
}

/**
 * pip 的索引环境：镜像作主索引，官方源作额外索引 —— pip 自带「主索引失败就试额外索引」，
 * 所以不需要探测，也不会因为镜像挂掉而装不上。
 * 探测会拖慢 setup（--check 也不该联网），因此这里只给键值，不联网。
 * @param {object} [env] @returns {Record<string, string>}
 */
export function pipEnv(env = process.env) {
  if (env.PIP_INDEX_URL || mirrorDisabled(env)) return {};
  return { PIP_INDEX_URL: MIRROR_PYPI, PIP_EXTRA_INDEX_URL: PYPI_OFFICIAL };
}

/** 命令行入口：--npm-registry / --asset-source，各打印一行（可能为空），exit 0。 */
async function main(argv) {
  const want = argv[0];
  if (want === '--npm-registry') console.log(await pickNpmRegistry());
  else if (want === '--asset-source') console.log(await pickAssetSource());
  else if (want === '--help' || want === '-h') console.log('用法 / usage: node tools/assets/mirror.mjs [--npm-registry] [--asset-source]');
  else { console.error(`未知参数 / unknown option: ${want ?? '(none)'}（--help 查看用法）`); return 2; }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
