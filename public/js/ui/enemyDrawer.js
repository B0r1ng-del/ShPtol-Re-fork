// 局内顶栏左侧绿镜（官方 btn_check_player / autochess_hud_player_info_dialog，research 09 §2.1）打开的那一块。
//
// ★ 改造（用户要求 2026-11-26）：原版局内点绿镜进入的是**整屏的「确认本局信息」**界面 —— 布局与开局 briefing 的
//   1/2 确认本局信息完全一致，唯一差别是右上角多一个白色方框 X 用来返回战场。本项目此前弹出的是一小块 dialog
//   （本文件旧版 EnemyDrawer：本局信息 + 敌方情报 两个 tab）。本次：
//     1) 绿镜 → 整屏 MatchInfoScreen（本文件），布局复刻 screens/briefing.js:110-146；
//     2) 右上角 .infocheck__close 白框 X = 返回战场；
//     3) 那一小块 dialog 删除；「敌方情报」tab 的渲染代码整段摘出，交给 ui/enemyInfoPanel.js（另一路接手），
//        本文件不再引用它 —— 绿镜不再打开任何敌方面板。
//
// ★ 复用而不是重写（AGENTS.md「Official first」，且不产生第二份实现）：
//   - 核心盟约 / 附加盟约 / 图例 / 本局禁用干员：ui/matchInfo.js 的 MatchBondRow / MatchLegend / BannedOperators；
//     数据模型 matchInfoModel，取值口径与 screens/briefing.js:101 逐字一致（bonds / chess / mode / priv / diyData）；
//   - 右栏战场缩略图：screens/briefing.js 的 BriefingMap（含点击放大）；敌方领袖与特训敌人：ui/matchEnemies.js
//     的 MatchEnemies（briefing 与策略对话框共用的那一份，GitHub #484）。
//   - 外壳 .screen.brief.brief--split 与 .brief__main / .brief__cols / .brief__left / .brief__right / .brief-sec：
//     css/screens/briefing-v024.css 全部规则都以 .screen.brief.brief--split 为前缀，复用同一套 class 即零成本继承
//     v024 视觉，不需要复制任何 CSS。本屏自己的几条规则追加在该文件末尾，全部限定在 .infocheck 作用域内。
//
// ★ 与开局 briefing 的有意差别：
//   - 没有 .stephead（那是开局的步骤头：1/3、准备就绪倒计时、退出对局）→ 左上换成参考图那两行
//     STRONGHOLD PROTOCOL / COLLABORATIVE SYSTEM；
//   - 没有 .brief__foot —— 局内点绿镜**绝不允许**触发 ready；
//   - 右上角是白色方框 X（.infocheck__close），点它或用 Esc 都只调 onClose 返回战场。
//
// ★ 打开/关闭只动 screens/game.js 的本地 useState，不碰 store、不发请求、不暂停战斗：
//   本屏是 .gm__hud 里的绝对定位节点（z-index 盖过顶栏、低于 .modal），卸载即恢复，
//   顶栏其他按钮与其他 HUD 的 DOM 未被改动。

import { html, MicroLabel } from './components.js';
import { BandIcon, RichText, useGameData } from './gameComponents.js';
import { matchInfoModel, DiyBannedLine } from './matchInfo.js';
import { MatchBondRow, MatchLegend, BannedOperators } from './matchInfo.js';
import { MatchEnemies } from './matchEnemies.js';
import { BriefingMap } from '../screens/briefing.js';
import { data, getStage } from '../data.js';
import { t } from '../../../shared/i18n.js';

/**
 * 整屏「确认本局信息」（局内绿镜）。
 *
 * 两列布局与 screens/briefing.js:119-134 一一对应：
 *   左栏 核心盟约 → 附加盟约（+ 图例）→ 本局禁用干员；右栏 战场缩略图 + 敌方领袖 / 特训敌人。
 *
 * @param {{ pub: any, priv: any, onClose: Function, bandId?: string|null, bandOwner?: string|null }} props
 *   bandId / bandOwner：观望队友准备区时用对方的「策略」（user playtest #2 item 2）。这两个入参与旧 InfoTab 一致；
 *   bandOwner 非空时自己的自选禁用口径（m.private.diyBanned）不参与计算，因为看的不是自己的商店。
 */
export function MatchInfoScreen({ pub, priv, onClose, bandId = null, bandOwner = null }) {
  const info = matchInfoModel(pub, {
    bonds: data.list('bonds'), chess: (id) => data.lookup('chess', id), mode: data.get('config')?.modes?.[pub?.modeId],
    // the own 自选 pieces this match leaves out of the shop (m.private.diyBanned) — not while scouting a teammate
    priv: bandOwner ? null : priv, diyData: { chess: data.get('chess'), backups: data.get('backups') },
  });
  const gd = useGameData();
  const mode = gd.config?.modes?.[pub?.modeId];
  const stage = pub?.stageId ? getStage(pub.stageId) : null;
  const poolN = Array.isArray(mode?.stages) ? mode.stages.length : 0;
  const pool = poolN > 1 ? t('战场随机（共{poolN}张）', { poolN }) : poolN === 1 ? t('战场固定') : '';

  return html`<div class="screen brief brief--split infocheck" role="dialog" aria-modal="true"
      aria-label=${t('本局信息')} data-testid="match-info-screen">
    <div class="brief__bg" aria-hidden="true"></div>
    <header class="infocheck__top">
      <div class="infocheck__titles" aria-hidden="true">
        <span class="infocheck__line">STRONGHOLD PROTOCOL</span>
        <span class="infocheck__line infocheck__line--sub">COLLABORATIVE SYSTEM</span>
      </div>
      <button type="button" class="infocheck__close" aria-label=${t('返回战场')} title=${t('返回战场')}
        data-testid="match-info-close" onClick=${onClose}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M6 6 L18 18 M18 6 L6 18" stroke="currentColor" stroke-width="3.4" stroke-linecap="square" fill="none" />
        </svg>
      </button>
    </header>
    <main class="brief__main">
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
            <${ScoutBand} priv=${priv} bandId=${bandId} bandOwner=${bandOwner} />
            <${BriefingMap} stage=${stage} pool=${pool} />
            <${MatchEnemies} pub=${pub} gd=${gd} />
          </section>
        </section>
      </div>
    </main>
  </div>`;
}

/**
 * 观望队友准备区时，用被观察者的「策略」替换自己的那一块（user playtest #2 item 2）。
 * bandId / bandOwner 由 screens/game.js 的 scoutBandId / scoutBandOwner 传入，含义与旧 InfoTab 完全一致。
 * 不观望时返回 null，整屏界面上不出现这一块（与官方布局一致）。
 * @param {{ priv: any, bandId?: string|null, bandOwner?: string|null }} props
 */
function ScoutBand({ priv, bandId = null, bandOwner = null }) {
  if (!bandOwner) return null;
  const band = (bandId || priv?.bandId) ? data.lookup('bands', bandId || priv.bandId) : null;
  if (!band) return null;
  return html`<div class="iband infocheck__band" data-testid="infocheck-band">
    <${BandIcon} bandId=${band.bandId} size="md" />
    <div><${MicroLabel} tone="mint">STRATEGY // ${bandOwner ? t('{bandOwner} 的策略', { bandOwner }) : t('我的策略')}</${MicroLabel}><b>${band.name} <small class="t-lo">${band.effectName}</small></b>
      <${RichText} text=${band.descRaw || band.desc} class="iband__desc" /></div>
  </div>`;
}

