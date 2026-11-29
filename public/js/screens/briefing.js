// Briefing — INFO_CHECK "1/2 确认本局信息" (research 06 §4.1, D1): enemy leader (silhouette, name,
// abilities), stage (+ its pool: 战场固定 / 战场随机（共N张）), 特训敌人 factions (icon, name, description), the difficulty
// tag, the ready count x/N with person pips, the 准备就绪 button (g.infoReady) and the countdown. The 核心盟约 / 附加盟约
// rows of bond discs (disabled bonds greyed with the banned-member badge), the legend and the 本局禁用干员 avatars, with
// the player's own 自选 pieces out of the shop (m.private.diyBanned), are ui/matchInfo.js MatchBondRow / MatchLegend /
// BannedOperators, the blocks the strategy draft's 本局信息 dialog shows (screens/bandDraft.js). The enemy section is shared too:
// ui/matchEnemies.js MatchEnemies (GitHub #484, DESIGN §35.6).
// The event's layout (PR #643, video 6:29–7:51): one scrolling column of sections under grey header bars — 本局遭遇敌方
// (MatchEnemies: the leader's framed portrait over 敌方领袖, its text with the battlefield, the 特训敌人 as round icons
// with their names, the description in a tooltip — the maintainer's decision of 2026-10-22), 核心盟约, 附加盟约 (the legend
// under it), 本局禁用干员 — with 已就绪 x/N over the person pips (已就绪 2/4 as research 06 §4.1 reads it, no colon) and
// the big 准备就绪 in the bottom-right corner. The sections come in from the right one after another
// (css/screens/briefing.css 开局转场).

import { useState } from '../../vendor/hooks.module.js';
import { html, Button, Icon, Modal } from '../ui/components.js';
import { useGameData } from '../ui/gameComponents.js';
import { StepHeader, ExitModal } from '../ui/matchChrome.js';
import { MatchBondRow, MatchLegend, BannedOperators, matchInfoModel } from '../ui/matchInfo.js';
import { MatchInfoUiContext } from '../ui/matchInfo.js';
import { MatchEnemies } from '../ui/matchEnemies.js';
import { LoadoutButton } from './loadout.js';
import { UnofficialMark, VersionTag } from '../ui/pluginTag.js';
import { SetupReroll } from '../ui/setupReroll.js';
import { actions } from '../ui/gameActions.js';
import { sortedPlayers, phaseTotalSeconds } from '../ui/gameLogic.js';
import { useStore } from '../store.js';
import { RANDOM_MODE, RANDOM_MODE_NAME } from '../../../shared/randomMode.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * v024's battlefield plate files (ui-art .../hub/ac/maps) are map-NN-H.png: NN = the stage number in the official name
 * ("战场#03 活性源石" -> 3) and H = 1 for an (上半) stage / 2 for a (下半) one. The pack ships map-01..06 and 09..12, both
 * halves: 20 plates. Stages with no plate stay on the name card (never invent art for them).
 */
// ★ 编号来自"战场显示名"，不是 id 里的 mNN（2026-11-25 用户实测纠正）：
//   act2autochess_m01 显示 战场#05(下半) / m02 -> #06(下半) / m03 -> #07(下半) / m04 -> #08(下半)，
//   act1autochess_m01..m07 显示 #01..#07(上半)。旧实现直接拿 mNN 当图号，于是 act2autochess_m01
//   （战场#05下半）错用了 map-01-2、m03（战场#07下半）错用了 map-03-2 —— 图不对，用户看到的就是
//   "终极难度地图不显示/显示错图"。CDN 的 hub/ac/maps 只有 01-06 与 09-12 各上下半共 20 张，07/08 无图，
//   所以 07/08 的战场继续用名称卡，绝不拿别的图冒充。
const MAP_PLATE_NUMS = new Set([1, 2, 3, 4, 5, 6, 9, 10, 11, 12]);
/** 显示编号 + 半场 → 图名；表里没有就返回 null（调用方显示名称卡）。 */
const STAGE_PLATE = new Map([
  ['act1autochess_m01', [1, 1]], ['act1autochess_m02', [2, 1]], ['act1autochess_m03', [3, 1]],
  ['act1autochess_m04', [4, 1]], ['act1autochess_m05', [5, 1]], ['act1autochess_m06', [6, 1]],
  ['act1autochess_m07', [7, 1]],
  ['act2autochess_m01', [5, 2]], ['act2autochess_m02', [6, 2]],
  ['act2autochess_m03', [7, 2]], ['act2autochess_m04', [8, 2]],
]);
function stagePlateUrl(stage) {
  const id = String(stage?.id || '');
  const hit = STAGE_PLATE.get(id);
  if (!hit) return null;
  const [num, half] = hit;
  if (!MAP_PLATE_NUMS.has(num)) return null;
  return `/assets/briefing/maps/map-${String(num).padStart(2, '0')}-${half}.png`;
}

/**
 * The battlefield plate (a click-to-zoom map when the pack ships one for the stage, a name card otherwise).
 * Exported for the in-match 确认本局信息 screen (ui/enemyDrawer.js MatchInfoScreen), which shows the same right column.
 * @param {{ stage: any, pool?: string }} props
 */
export function BriefingMap({ stage, pool }) {
  const [open, setOpen] = useState(false);
  const plate = stagePlateUrl(stage);
  const known = !!plate;
  return html`<section class="brief-map" aria-label=${t('战场')}>
    <button type="button" class="brief-map__preview" data-stage=${stage?.id || ''} disabled=${!known} onClick=${known ? () => setOpen(true) : undefined}
      title=${known ? t('点击放大查看战场') : (stage?.name || t('战场'))}>
      ${known ? html`<img class="brief-map__art" src=${plate} alt=${stage?.name || t('战场')} draggable=${false} decoding="sync" />
        <span class="brief-map__zoom" aria-hidden="true"><${Icon} name="search" /></span>`
        : html`<div class="brief-map__empty"><span>${stage?.name || t('未知战场')}</span>${pool ? html`<small>${pool}</small>` : null}</div>`}
    </button>
    <div class="brief-map__caption"><b>${stage?.name || '—'}</b>${pool ? html`<span>${pool}</span>` : null}</div>
    ${known ? html`<${Modal} open=${open} onClose=${() => setOpen(false)} title=${stage?.name || t('战场')} micro="BATTLEFIELD" class="brief-map-dialog">
      <img class="brief-map__full" src=${plate} alt=${stage?.name || t('战场')} draggable=${false} decoding="sync" />
    <//>` : null}
  </section>`;
}

/** INFO_CHECK screen. */
export function BriefingScreen() {
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const myId = useStore((s) => s.me.playerId);
  const solo = useStore((s) => s.room?.mode === 'solo') || String(pub?.modeId || '').includes('single');
  // gameplay plugins (DESIGN §32.6): the briefing says the match is unofficial
  const room = useStore((s) => s.room);
  const gd = useGameData();
  const [exit, setExit] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!pub) return null;

  const players = sortedPlayers(pub);
  const me = players.find((p) => p.playerId === myId);
  const readyN = players.filter((p) => p.ready).length;
  const mode = gd.config?.modes?.[pub.modeId];
  const poolN = Array.isArray(mode?.stages) ? mode.stages.length : 0;
  const pool = poolN > 1 ? t('战场随机（共{poolN}张）', { poolN }) : poolN === 1 ? t('战场固定') : '';
  // (+ the own 自选 pieces this match leaves out of the shop: m.private.diyBanned)
  const info = matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess, mode, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } });

  const ready = async () => {
    if (busy || me?.ready) return;
    setBusy(true);
    await actions.infoReady(pub.setupRevision ?? 0);
    setBusy(false);
  };

  return html`<div class="screen brief brief--split">
    <div class="brief__bg" aria-hidden="true"></div>
    <${StepHeader} step=${1} of=${3} title=${t('确认本局信息')} micro="BRIEFING // INFO CHECK" pub=${pub}
      total=${phaseTotalSeconds(pub, gd.config)} onExit=${() => setExit(true)} speaker=${true}
      status=${html`<${SetupReroll} pub=${pub} /><${LoadoutButton} from="briefing" size="sm" class="brief-loadout" />`} />
    <${UnofficialMark} room=${room} class="brief__modmark" /><${VersionTag} room=${room} class="brief__vertag" />
    <!-- 需求方 2026-11-01：布局回到上游 0.24 的两列，只换外壳，组件仍用新版的 MatchEnemies / MatchBondRow -->
    <main class="brief__main">
      <${MatchInfoUiContext.Provider} value=${{ split: true }}>
      <div class="brief__cols">
        <section class="brief__left">
          <section class="brief-sec brief-sec--core" style="--i:1"><${MatchBondRow} title=${t('核心盟约')} micro="CORE BONDS" bonds=${info.core} model=${info} /></section>
          <section class="brief-sec brief-sec--addon" style="--i:2">
            <${MatchBondRow} title=${t('附加盟约')} micro="ADD-ON BONDS" bonds=${info.addon} model=${info} />
            <${MatchLegend} model=${info} />
          </section>
          <section class="brief-sec brief-sec--banned" style="--i:3"><${BannedOperators} model=${info} /></section>
        </section>
        <section class="brief__right">
          <section class="brief-sec brief-sec--enemy" style="--i:4">
            <${BriefingMap} stage=${gd.stage(pub.stageId)} pool=${pool} />
            <${MatchEnemies} pub=${pub} gd=${gd} />
          </section>
        </section>
      </div>
      <//>
    </main>
    <footer class="brief__foot">
      <div class="brief-ready">
        <span class="brief-ready__txt">${t('已就绪')}<b class="num">${readyN}</b><span class="num">/${players.length}</span></span>
        <span class="brief-ready__pips">${players.map((p) => html`<i key=${p.playerId} class=${cx(p.ready && 'on', p.playerId === myId && 'me')} title=${p.name}><${Icon} name="user" /></i>`)}</span>
      </div>
      <${Button} variant="primary" size="xl" class="brief-go" icon=${me?.ready ? 'check' : me ? 'play' : 'eye'} active=${!!me?.ready} loading=${busy}
        disabled=${!!me?.ready || !me || !!pub.rerollVote} onClick=${ready}>${me?.ready ? t('已就绪') : me ? t('准备就绪') : t('观战中')}<//>
    </footer>
    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${solo} />
  </div>`;
}