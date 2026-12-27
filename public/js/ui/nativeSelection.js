import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { Img } from './gameComponents.js';
import { NativeNode, nativeFind } from './nativeAutocheUi.js';
import { NativeNumber } from './nativeNumber.js';
import { data, localAsset } from '../data.js';
import { useStore } from '../store.js';
import { assetsFor } from './skinModel.js';
import { skillRecordIconUrl } from './assetUrls.js';
import { selectionLayout, SELECTION_FRAME_SIZE } from './selectionGeometry.js';
import { selectionSkill } from './selectionInfo.js';
import { hotkeyLabelOf } from './settings.js';
import { t } from '../../../shared/i18n.js';
import { reducedMotion } from './device.js';
import { getLogicalViewport } from './viewportScale.js';

let manifest, pending;
function loadMenu() {
  if (!pending) pending = fetch('/assets/ui/native-selection/layouts.json', { cache: 'no-store', headers: { 'X-SP-Download': '1' } })
    .then(r => { if (!r.ok) throw Error('Selection UI ' + r.status); return r.json(); })
    .then(m => (manifest = m)).catch(error => { pending = null; throw error; });
  return pending;
}

const cleanYellowSellCache = new Map();
const cleanYellowSellPending = new Map();

/** Remove the 2px black horizontal artifact line (y=145..146) baked into btn_bg_yellow.png via its 18px stripe period. */
function cleanYellowSellBg(url) {
  if (!url) return Promise.resolve(url);
  if (cleanYellowSellCache.has(url)) return Promise.resolve(cleanYellowSellCache.get(url));
  if (typeof Image === 'undefined' || typeof document === 'undefined') return Promise.resolve(url);
  if (cleanYellowSellPending.has(url)) return cleanYellowSellPending.get(url);
  const promise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (w > 60 && h > 155) {
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            ctx.clearRect(30, 143, w - 30, 7);
            ctx.drawImage(img, 30, 125, w - 30, 7, 30, 143, w - 30, 7);
            const cleaned = canvas.toDataURL('image/png');
            cleanYellowSellCache.set(url, cleaned);
            resolve(cleaned);
            return;
          }
        }
      } catch { /* fall back to original URL */ }
      resolve(url);
    };
    img.onerror = () => resolve(url);
    img.src = url;
  }).finally(() => { cleanYellowSellPending.delete(url); });
  cleanYellowSellPending.set(url, promise);
  return promise;
}

function SellArt({ m, value, board = false }) {
  const source = nativeFind(m.layouts.act2autochess_panel_character_menu, '/util_btn');
  const yellow = localAsset('ui/battle', 'btn_bg_yellow') || '/assets/local/ui/battle/btn_bg_yellow.png';
  const [yellowBg, setYellowBg] = useState(() => cleanYellowSellCache.get(yellow) || yellow);
  useEffect(() => {
    let alive = true;
    const cached = cleanYellowSellCache.get(yellow);
    if (cached) { setYellowBg(cached); return undefined; }
    cleanYellowSellBg(yellow).then((cleaned) => { if (alive && cleaned) setYellowBg(cleaned); });
    return () => { alive = false; };
  }, [yellow]);
  const bind = n => {
    if (['collider', 'coin_panel'].includes(n.name)) return { show: false };
    if (n.name === 'pc_key_holder') {
      const k = hotkeyLabelOf('sell');
      return k ? { style: { left: '-18px', top: '-36px', width: '100px', height: '100px', display: 'grid', placeItems: 'center' }, content: html`<span class="native-selection__hotkey native-selection__hotkey--sell">${k}</span>` } : { show: false };
    }
    if (n.name === 'btn') return {
      hideImage: true,
      content: html`<span class="native-selection__sell-background" style=${`background-image:url("${yellowBg}")`}></span>${(n.children || []).map(c => html`<${NativeNode} key=${c.path} node=${c} m=${m} bind=${bind}/>`)}`,
    };
    if (n.name === 'icon') return { style: { width: '58px', height: '58px', left: '151px', top: '12px', transform: 'none' } };
    if (n.name === 'btn_txt') return { text: t('出售'), style: { left: '101px', width: '158px', top: '78px', height: '38px', fontSize: '33px', lineHeight: '1', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' } };
    if (n.name === 'price_root') return { style: { transform: 'translate(2px, 8px) scale(1.18)' } };
    if (n.name === 'price_txt') return { content: html`<${NativeNumber} parts=${['+' + value]} width=${70.43} height=${40.72} size=${39} color="#eee7bf" />` };
    return null;
  };
  return html`<span class="native-selection__sell-art">${!board ? html`<span class="native-selection__sell-backing" aria-hidden="true"></span><span class="native-selection__sell-pointer" aria-hidden="true"></span>` : null}<span class="native-selection__sell-canvas"><${NativeNode} node=${source} m=${m} bind=${bind} root=${true}/></span></span>`;
}

function SkillArt({ m, info }) {
  if (!info) return null;
  const source = nativeFind(m.layouts.panel_character_menu, '/group_skill');
  const bind = n => {
    if (['skill_card_holder', 'slider_to_next', 'slider_casting', 'sprite_skill_ready', 'sprite_skill_ready_not_full', 'sprite_skill_stop',
      'sprite_skill_bullet', 'toggle_skill_range', 'panel_skill_retrigger', 'panel_skill_amount', 'text_auto_mark', 'anchor_btn_right'].includes(n.name)) return { show: false };
    if (n.name === 'btn_skill') return { content: html`<${Img} src=${skillRecordIconUrl(assetsFor(), info.skill, { empty: false })} class="native-selection__skill-icon" fallback=${html`<span class="native-selection__skill-fallback">${info.index == null ? '' : 'S' + info.index}</span>`}/>`,
      style: { background: '#071e27', boxSizing: 'border-box', border: '2px solid rgba(190,198,205,.72)' } };
    if (n.name === 'sprite_skill_notready') return { show: info.hasSp, style: { left: '-7.5px', width: '229px', top: '206px', height: '94px' } };
    if (n.name === 'text_sp_progress') return { show: info.hasSp, text: `${info.sp}/${info.cost}`, style: { left: '54px', width: '140px', top: '206px', height: '48px', fontSize: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center' } };
    return null;
  };
  return html`<${NativeNode} node=${source} m=${m} bind=${bind} root=${true}/>`;
}

export function NativeSelectionMenu({ g, uid, actions, name, busy, onRetreat, onSell, fallback }) {
  const [m, setManifest] = useState(manifest);
  const priv = useStore(s => s.match?.private);
  const animRef = useRef(null);
  useEffect(() => { let alive = true; loadMenu().then(value => { if (alive) setManifest(value); }).catch(() => {}); return () => { alive = false; }; }, []);
  useEffect(() => {
    const el = animRef.current;
    if (!m || !el || reducedMotion() || typeof el.animate !== 'function') return undefined;
    const anim = el.animate(
      [
        { opacity: 0, transform: 'scale(0.88)' },
        { opacity: 1, transform: 'scale(1)' },
      ],
      { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
    );
    return () => { try { anim.cancel(); } catch { /* ignore */ } };
  }, [uid, !!m]);
  if (!m || actions.destroy) return fallback;
  const board = !!actions.retreat;
  const { width: vw, height: vh } = getLogicalViewport();
  const layout = selectionLayout(g, { board, vw, vh });
  if (!layout) return null;
  const info = board ? selectionSkill(priv, uid, { chess: data.get('chess'), backups: data.get('backups'), effects: data.get('effects') }) : null;
  const style = p => `left:${p.x}px;top:${p.y}px`;
  const stop = e => e.stopPropagation();
  const retreat = nativeFind(m.layouts.panel_character_menu, '/btn_withdraw_shadow/btn_withdraw');
  const retreatBind = n => {
    if (n.name === 'withdraw_card_holder') {
      const k = hotkeyLabelOf('retreat');
      return k ? { style: { left: '-40px', top: '-48px', width: '100px', height: '100px', display: 'grid', placeItems: 'center' }, content: html`<span class="native-selection__hotkey native-selection__hotkey--retreat">${k}</span>` } : { show: false };
    }
    return null;
  };
  const frame = m.sprites.sprite_character_menu_frame_6933798520532282872.url;
  return html`<div class=${`uframe uframe--native${board ? ' is-board' : ' is-bench'}`} data-uid=${uid} role="group" aria-label=${t('{name} 操作', { name: name || t('单位') })}>
    <div class="native-selection__plane" style=${layout.plane ? `left:0;top:0;transform:${layout.plane.css}` : `left:0;top:0;transform:translate(${layout.x}px,${layout.y}px) scale(${layout.scale})`}>
      <div ref=${animRef} class="native-selection__anim">
        ${board ? html`<img class="native-selection__frame" src=${frame} style=${`width:${SELECTION_FRAME_SIZE}px;height:${SELECTION_FRAME_SIZE}px`} alt="" aria-hidden="true"/>` : null}
        ${actions.retreat ? html`<button type="button" class="uframe__btn uframe__btn--retreat" style=${style(layout.retreat)} disabled=${busy} onPointerDown=${stop}
          onClick=${e => { stop(e); onRetreat?.(); }} title=${t('撤退至整备区（{key}）', { key: hotkeyLabelOf('retreat') })} aria-label=${t('撤退')} aria-keyshortcuts=${hotkeyLabelOf('retreat')}>
          <${NativeNode} node=${retreat} m=${m} bind=${retreatBind} root=${true}/>
        </button>` : null}
        ${actions.sell != null ? html`<button type="button" class="uframe__btn uframe__btn--sell" style=${style(layout.sell)} disabled=${busy} onPointerDown=${stop}
          onClick=${e => { stop(e); onSell?.(); }} title=${t('出售（+{sell} 资金，{key}）', { sell: actions.sell, key: hotkeyLabelOf('sell') })} aria-label=${t('出售，获得 {sell} 资金', { sell: actions.sell })} aria-keyshortcuts=${hotkeyLabelOf('sell')}>
          <${SellArt} m=${m} value=${actions.sell} board=${board}/>
        </button>` : null}
        ${info ? html`<div class="native-selection__skill" style=${style(layout.skill)} role="img" aria-label=${`${info.skill.name || ''}${info.hasSp ? ' ' + info.sp + '/' + info.cost : ''}`} data-skill=${info.skill.skillId || ''} data-sp=${info.hasSp ? info.sp + '/' + info.cost : ''}>
          <${SkillArt} m=${m} info=${info}/>
        </div>` : null}
      </div>
    </div>
  </div>`;
}
