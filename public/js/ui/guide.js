// 协议数据库 (formerly 玩法说明): global trigger & host. Keeps GUIDE_CHAPTERS / guidePages / guideStage /
// guidePreloadUrl / guideStore / openGuide / closeGuide exports for compatibility while mounting ProtocolDatabase
// (with the fork's 收藏品图鉴 tab integrated).

import { useEffect } from '../../vendor/hooks.module.js';
import { html, Button } from './components.js';
import { createStore, useStore } from '../store.js';
import { data, artUrls, nextArtUrl } from '../data.js';
import { t, N_ } from '../../../shared/i18n.js';
import { installRelicJournal } from './relicJournal.js';
import { ProtocolDatabase } from '../screens/protocolDb.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Page catalogue in reading order (titles transcribed from the pages). */
export const GUIDE_CHAPTERS = [
  { id: 'home', name: N_('基础规则'), micro: 'BASICS', pages: [
    ['autochess_home_1', N_('卫戍协议已运行')], ['autochess_home_2', N_('攻防战')], ['autochess_home_3', N_('休整期 · 区域')],
    ['autochess_home_4', N_('休整期 · 资金与调度')], ['autochess_home_5', N_('机变阶段')], ['autochess_home_6', N_('限时战斗')],
    ['autochess_home_7', N_('作战期')], ['autochess_home_8', N_('协同战斗')], ['autochess_home_9', N_('盟约')],
  ] },
  { id: 'shop', name: N_('调度手册'), micro: 'HANDBOOK', pages: [
    ['autochess_shop_1', N_('调度手册')], ['autochess_shop_2', N_('干员晋级')], ['autochess_shop_3', N_('加成情况')],
    ['autochess_shop_4', N_('卫戍能力')], ['autochess_shop_5', N_('盟约')], ['autochess_shop_6', N_('助战及自选编队')],
  ] },
  { id: 'handbook', name: N_('进阶图鉴'), micro: 'ADVANCED', pages: [
    ['autochess_handbook_1', N_('敌人类型')], ['autochess_handbook_2', N_('盟约激活与叠加')], ['autochess_handbook_3', N_('追加盟约')],
    ['autochess_handbook_4', N_('策略与轮选')],
  ] },
];

/**
 * Flat page list with URLs (only pages the local-art manifest or the asset manifest lists): `urls` best first (the
 * local file, then the mirror copy), `url` the first of them.
 * @returns {Array<{ key: string, title: string, chapter: number, url: string, urls: string[] }>}
 */
export function guidePages() {
  const out = [];
  GUIDE_CHAPTERS.forEach((ch, ci) => {
    for (const [key, title] of ch.pages) {
      const urls = artUrls('guide', key);
      if (urls.length) out.push({ key, title, chapter: ci, url: urls[0], urls });
    }
  });
  return out;
}

/**
 * What the viewer's stage shows for a page: `{ kind: 'image', src }` — the first of its URLs that has not failed to
 * load (the local file, then the downloaded copy) — or `{ kind: 'tips' }`, the official tips text, when none is left
 * (no page, or every copy failed to load).
 * @param {{ urls?: string[] }|null|undefined} page an entry of guidePages()
 * @param {Set<string>} [failed] URLs whose image fired an error
 * @returns {{ kind: 'image', src: string } | { kind: 'tips' }}
 */
export function guideStage(page, failed) {
  const src = page ? nextArtUrl(page.urls, failed) : null;
  return src ? { kind: 'image', src } : { kind: 'tips' };
}

/**
 * The one page the viewer preloads while page `i` is shown: the next one (wrapping around), its first URL that has not
 * failed — null without pages. The previous page is not preloaded (see the header).
 * @param {Array<{ urls?: string[] }>} pages guidePages()
 * @param {number} i
 * @param {Set<string>} [failed]
 */
export function guidePreloadUrl(pages, i, failed) {
  const n = Array.isArray(pages) ? pages.length : 0;
  if (!n || n < 2) return null;
  return nextArtUrl(pages[(((i + 1) % n) + n) % n]?.urls, failed);
}

/** Open/closed + current page / section. */
export const guideStore = createStore({ open: false, page: 0, section: 'pages' });

/** Open the viewer (optionally at a page index). */
export function openGuide(page = 0) {
  data.load('local');
  data.load('assets');
  data.load('config');
  guideStore.set({ open: true, page: Math.max(0, page | 0), section: 'pages' });
}
export const closeGuide = () => guideStore.set({ open: false });

/** Standard 协议数据库 trigger button. */
export function GuideButton({ class: cls, size = 'sm', variant = 'ghost', label = t('协议数据库'), square = false }) {
  return html`<${Button} variant=${variant} size=${size} icon="book" square=${square} class=${cx('guide-btn', cls)}
    onClick=${() => openGuide(0)}
    title=${t('协议数据库：查看卫戍百科、更新日志与收藏品图鉴')} aria-label=${t('协议数据库')}>${square ? null : label}<//>`;
}

/** The viewer (mounted once near the root). */
export function GuideHost() {
  const { open } = useStore((s) => s, Object.is, guideStore);
  useEffect(() => installRelicJournal(), []);
  if (!open) return null;
  return html`<${ProtocolDatabase} onClose=${closeGuide} />`;
}
