// public/js/screens/game/overlays.js — the match-ended plate and the solo pause plate.

import { Button, MicroLabel, html } from '../../ui/components.js';
import { emptyMatch, store } from '../../store.js';
import { localAsset } from '../../data.js';
import { t } from '../../../../shared/i18n.js';

/** The room went back to its lobby without a result (match aborted): offer the way back. */
export function MatchEnded() {
  return html`<div class="awayov" role="dialog" aria-label=${t('模拟已结束')}>
    <div class="awayov__box brackets">
      <${MicroLabel} tone="mint">SIMULATION CLOSED</${MicroLabel}>
      <h2>${t('本局模拟已结束')}</h2>
      <p class="t-lo">${t('同盟已返回等待室')}</p>
      <${Button} variant="primary" size="lg" icon="chevronLeft" onClick=${() => store.set({ match: emptyMatch() })}>${t('返回同盟')}<//>
    </div>
  </div>`;
}

/** Pause overlay (m.public.paused): dims the field under the 暂停中 plate; supports solo resume and co-op unanimous vote. */
export function PausedOverlay({ canResume, busy, vote = null, onResume, onExit }) {
  const plate = localAsset('ui/battle', 'matte_pause');
  const isMulti = vote && vote.total > 1;
  const resumeLabel = isMulti
    ? (vote.mine ? t('取消继续投票 ({count}/{total})', { count: vote.count, total: vote.total }) : t('投票继续'))
    : t('继续作战');
  return html`<div class="pauseov" role="dialog" aria-label=${t('暂停中')} data-testid="paused">
    <div class="pauseov__box">
      <div class="pauseov__plate" style=${plate ? `--pause-plate:url("${plate}")` : ''}>
        <span class="pauseov__micro">PAUSED</span>
        <h2>${t('暂停中')}</h2>
      </div>
      <p class="pauseov__note">${t('作战已暂停，计时与敌人行动均已停止')}</p>
      ${isMulti ? html`<div class="pauseov__vote" role="status">
        <span class="battle-ctl__dots" aria-hidden="true">
          ${Array.from({ length: vote.total }, (_, i) => html`<i key=${i} class=${`battle-ctl__dot${i < vote.count ? ' is-on' : ''}`}></i>`)}
        </span>
        <span>${t('继续投票 {count}/{total}', { count: vote.count, total: vote.total })}</span>
      </div>` : null}
      <div class="pauseov__btns">
        ${onExit ? html`<${Button} variant="secondary" size="lg" icon="exit" onClick=${onExit}>${t('放弃模拟')}<//>` : null}
        ${canResume ? html`<${Button} variant="primary" size="lg" icon="play" loading=${busy} onClick=${onResume} data-autofocus>${resumeLabel}<//>` : null}
      </div>
    </div>
  </div>`;
}
