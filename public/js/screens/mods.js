// Mod 菜单 (fork) — the 内容包 switches' own dialog, opened from the 选择模拟协议 screen.
//
// WHY IT IS HERE AND NOT IN 房主配置
// 2026-10-16 (owner): the Mod submenu's two columns went to different places. The five game-rule switches (关闭盟约禁用 …
// 解除叠层上限) are room rules and moved into 房主配置 → 「对局选项」. The three 内容包 switches (莱茵生命 / 谬因·并入莱茵 /
// 收藏品玩法) decide what CONTENT a room contains, and a player wants to see that before making the room — so they get
// their own button next to 干员调配, and the dialog the owner asked for.
//
// WHAT IT EDITS
// The lobby has no room yet, so this edits the DEVICE preference (ui/mods.js `modsOn` / `rememberMods`, the same
// localStorage entry the old submenu wrote) and `room.create` carries it in — exactly the path the previous Move kept.
// A host who wants to change them once the room exists uses 房主配置, which writes the room itself (room.setMods); the
// two surfaces edit the same MOD_KEYS, so neither can disagree with the other about what a switch means.

import { html, Fragment, Modal, Portal, Button, SwitchRow } from '../ui/components.js';
import { useState } from '../../vendor/hooks.module.js';
import { t } from '../../../shared/i18n.js';
import { PACK_AUTHORS } from '../../../shared/constants.js';
import { MOD_PACK_ROWS, modsOn, rememberMods, splitByLength } from '../ui/mods.js';

/**
 * The 「Mod 菜单」 dialog: one switch per ported 内容包 (MOD_PACK_ROWS), each with its author in the ⓘ beside it.
 *
 * The switches are a device preference, so there is no disabled/read-only state — nothing here is another player's to
 * set. That is the one real difference from the same rows in 房主配置, where only the host may flip them.
 *
 * @param {{ open: boolean, onClose: () => void }} props
 */
export function ModMenuDialog({ open, onClose }) {
  // seeded from the stored preference; the dialog owns the draft and writes it through on every flip (so closing it
  // without a 保存 button still keeps the choice, like the submenu it replaces)
  const [mods, setMods] = useState(() => modsOn());
  const set = (key, on) => {
    const next = { ...mods, [key]: on };
    setMods(next);
    rememberMods(next);
  };
  return html`<${Modal} open=${open} onClose=${onClose} tone="mint" width="min(8.2rem, 96vw)" class="modmenu-modal"
      title=${t('Mod 菜单')} micro="MOD MENU"
      actions=${html`<${Button} variant="secondary" onClick=${onClose}>${t('完成')}<//>`}>
    <div class="modmenu" data-testid="mod-menu">
      <p class="modmenu__note">${t('这些内容包默认全部关闭。开启后创建的房间会包含它们，房间内的玩家同样生效。')}</p>
      <div class="mods mods--hostcfg modmenu__rows">
        <div class="mods__rows">
        ${splitByLength(MOD_PACK_ROWS).map((col) => html`<div class="mods__col">${col.map((r) => html`<${SwitchRow} key=${r.key}
          label=${t(r.label)} tip=${`${t(r.tip)}\n${t('原作者：{author}', { author: PACK_AUTHORS[r.key] })}`}
          on=${mods[r.key] === true}
          testid=${`modmenu-${r.key}`} infoTestid=${`modmenu-info-${r.key}`}
          onChange=${(v) => set(r.key, v)} />`)}</div>`)}
        </div>
      </div>
    </div>
  <//>`;
}

/** How many 内容包 switches are on (the lobby button's badge; 0 = no badge). */
export const modPackCount = (mods) => MOD_PACK_ROWS.reduce((k, r) => k + ((mods || modsOn())[r.key] === true ? 1 : 0), 0);

/**
 * The 选择模拟协议 screen's 「Mod 菜单」 button — 干员调配's own shape, sitting beside it in the top bar. The badge counts
 * the 内容包 switches that are on, so a player can see at a glance that the room they are about to make is not vanilla.
 *
 * ⚠️ The dialog is a **SIBLING** of the button, never a child. It shipped nested inside `<Button>`'s children, and a
 * `<button>` cannot contain another `<button>` (`Modal`'s own 完成 button and every switch): the HTML parser force-closes
 * the outer one, so the dialog was reparented, the close handler and the DOM structure disagreed, and 完成 re-opened the
 * dialog instead of dismissing it (需求方 2026-10-17: 「无法按完成退出，会反复弹出」). `ResumeMatchButton` (ui/resumeMatch.js)
 * is the same shape — button and `<Modal>` as siblings.
 *
 * @param {{ class?: string, variant?: string }} props
 */
export function ModMenuButton({ class: cls, variant = 'secondary' }) {
  const [open, setOpen] = useState(false);
  // re-read on open: another tab (or the room's own 房主配置) may have changed the preference since this button rendered
  const [n, setN] = useState(() => modPackCount());
  return html`<${Fragment}>
    <${Button} variant=${variant} size="md" icon="sliders" class=${cls} data-testid="mod-menu-open"
        title=${t('Mod 菜单：管理已安装的扩展内容')} aria-label=${t('Mod 菜单')}
        onClick=${() => { setN(modPackCount()); setOpen(true); }}>
      <span class="btn__label">${t('Mod 菜单')}</span>
      ${n ? html`<span class="lo-entry__n num" aria-label=${t('{n} 项已开启', { n })}>${n}</span>` : null}
    <//>
    ${/* ★ 2026-11-28（用户报「Mod 菜单和设置菜单被破坏，位置错位」）：弹窗必须走 Portal 挂到 body。
          与 ui/settings.js 的 SettingsButton 同一处缺陷：被渲染成 fragment 的第二个孩子 ⇒ 成为调用方
          DOM 位置的直接子节点。lobby.js:1082 的 <header class="home-top"> 是 display:flex + absolute，
          `.modal{position:fixed;inset:0}` 的元素在 flex 容器里仍参与排布，被压成 header 的高度 40px，
          内容整体溢出到屏幕外。实测把节点移到 body 后高度由 40 恢复为 914。 */''}
    <${ModMenuDialog} open=${open} onClose=${() => setOpen(false)} />
  <//>`;
}