import { data } from '../data.js';
import { html } from './components.js';

/**
 * 阶段页眉左侧的机器人徽记（离线演示版同款）。
 *
 * 离线版这一格跟着「战斗主题」换图：它订阅 regulationBattleThemePicker20261110，
 * runId 一变就换成该主题的 terminal 预览图。本项目没有那套主题系统，
 * 所以这里退一格：固定 terminal-ac_n_initial，图片与位置和离线版一致。
 *
 *   <BriefingTerminal />              // 默认主题
 *   <BriefingTerminal theme=... />    // 指定主题的预览图
 */
const FALLBACK_KEY = 'stagePreview/terminal-ac_n_initial';

export function BriefingTerminal({ theme = 'terminal-ac_n_initial' }) {
  const ui = data.get('assets')?.ui;
  const url = ui?.['stagePreview/' + theme] ?? ui?.[FALLBACK_KEY];
  if (!url) return null;
  return html`<span class="stephead__terminal" data-terminal=${theme} aria-hidden="true"><img src=${url} alt="" /></span>`;
}
