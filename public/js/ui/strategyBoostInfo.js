import {h} from '../../vendor/preact.module.js';
import {RichText} from './gameComponents.js';
import {highlightBondRows} from './richText.js';
import {data} from '../data.js';
import {boostedStrategy, boostedStrategyAtScore, boostTierAtScore, boostTierList, boostTierTextAtScore, STRATEGY_BOOST_SCORE} from '../../../shared/strategyBoost.js';
import {t} from '../../../shared/i18n.js';

/**
 * 策略的「合约加强」区块。
 *
 * 2026-11-15 用户要求：不要逐条列「20分加强 xxx / 30分加强 xxx」，而是**按当前危机合约分数**
 * 把已达成各档叠加后的结果直接显示出来。所以：
 *   · 给了 `score`（当前合约分）→ 用 `boostedStrategyAtScore` 取叠加视图，标题写成「合约加强（当前 N 分）」
 *   · 没给 `score` → 退化成旧行为（只看是否达到 20 分门槛），标题保持「合约加强（20分起）」
 *
 * @param {{band:any, active?:boolean, compact?:boolean, score?:number}} props
 */
export function StrategyBoostInfo({band,active=false,compact=false,score}){
 if(!band)return null;
 const base=data.lookup('bands',band.bandId)||band;
 const hasScore=Number.isFinite(score);
 const strong=hasScore?boostedStrategyAtScore(base,score):boostedStrategy(base,true);
 const changed=!!strong&&strong!==base&&(hasScore?score>=STRATEGY_BOOST_SCORE:true);
 const tier=hasScore?boostTierAtScore(base.bandId,score):null;
 const on=hasScore?changed&&score>=STRATEGY_BOOST_SCORE:active&&changed;
 const head=hasScore?t('合约加强（当前 {n} 分）',{n:Math.max(0,Math.round(score))}):t('合约加强（20分起）');
 /*
  * 2026-11-16 用户反馈：24 分时这块把 50 分档的内容也写出来了（「其他玩家获得削弱版…」）。
  * 有分档的策略只显示**已达成档的增量文案**；没有分档的才退回整段描述。
  * 只改生命值的档已经有单独一行，别再贴整段描述（否则会写出旧的 45 点这类过期数值）。
  */
 const achieved=hasScore?boostTierTextAtScore(base.bandId,score):null;
 const hpShown=changed&&Number.isFinite(tier?.hp)&&tier.hp!==base.totalHp;
 const body=achieved||(hpShown?'':(strong.descPrts||strong.descRaw||strong.desc));
 return h(compact?'details':'section',{class:'strategy-upgrade'+(on?' is-active':'')+(compact?' is-compact':''),'data-strategy-upgrade':base.bandId,'data-boost-score':hasScore?Math.round(score):null},
  h(compact?'summary':'div',{class:'strategy-upgrade__head'},h('strong',null,head),h('span',null,on?t('已生效'):t('未生效'))),
  hpShown?h('p',null,t('初始生命值：{hp}（基础{base}）',{hp:tier.hp,base:base.totalHp})):null,
  changed?(body?h(RichText,{as:'p',text:body}):null):h('p',null,t('此策略没有额外的合约加强。')),
 );
}

/** S.W.E.E.P. shows each contract score above the corresponding effect. @param {{band:any}} props */
export function StrategyBoostTiers({ band }) {
  if (!band) return null;
  const base = data.lookup('bands', band.bandId) || band;
  const tiers = boostTierList(base.bandId);
  const name = base.effectName || base.name || '';
  const baseDesc = (base.descPrts || base.descRaw || base.desc || '').replace(/\s+/g, ' ').trim();
  const rows = [];
  let lastHp = Number.isFinite(base.totalHp) ? base.totalHp : null;

  for (const tier of tiers) {
    // 只取这一档自己的增量文案；没有文案的档就是「只有生命值变化」，不再拿整篇描述来凑
    const raw = String(tier.text || '').trim();
    const desc = raw.replace(/\s+/g, ' ') === baseDesc ? '' : raw;
    const label = /^【([^】]*)】[：:]?[ \t]*/.exec(desc);
    const effectName = label?.[1] || name;
    const body = desc.slice(label?.[0].length ?? 0).trim();
    const text = body === '。' ? '' : body;
    const hpChanged = Number.isFinite(tier.hp) && tier.hp !== lastHp;
    const hp = hpChanged && !/初始(?:目标)?生命值/.test(text) ? tier.hp : null;
    if (Number.isFinite(tier.hp)) lastHp = tier.hp;
    if (!text && hp === null) continue;
    const previous = rows.at(-1);
    if (!tier.text && previous?.effectName === effectName && previous.text === text && hp === null) continue;
    rows.push({ score: tier.score, effectName, text, hp });
  }
  if (!rows.length) return null;

  return h('section', { class: 'strategy-upgrade-tiers', 'data-strategy-upgrade-tiers': base.bandId },
    rows.map(row => h('div', { class: 'strategy-upgrade-tiers__row', key: row.score, 'data-boost-tier': row.score },
      // 版式（用户 2026-11-16）：标题「合约加强效果20分」→ 生命值单独一行 → 【效果名】:正文 另起一行
      h('h5', { class: 'strategy-upgrade-tiers__head' }, t('合约加强效果{n}分', { n: row.score })),
      row.hp !== null ? h('p', { class: 'strategy-upgrade-tiers__hp' }, t('初始生命值变为{n}', { n: row.hp })) : null,
      row.text ? h('p', null,
        row.effectName ? h('b', null, `【${row.effectName}】:`) : null,
        h(RichText, { as: 'span', text: highlightBondRows(row.text) }),
      ) : null,
    )),
  );
}
