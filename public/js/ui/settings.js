// Player settings (BGM/SFX/voice volume, the voice dub 语音语言, mute, damage numbers, the optional 弹药数量 under an ammo
// skill's bar — not in the official HUD, off by default, PR #552 —, the optional 作战统计 panel — off by default,
// PR #618 —, render quality, 文字大小, the
// shortcut keys): a tiny observable store persisted in localStorage (`sp.pref.settings`), applied to the audio manager
// and to the document on every change, plus the settings modal — which also holds the language switch (ui/lang.js; kept
// apart in `sp.pref.lang`; under it a note while the current language's pack is a machine translation,
// `_meta.machineTranslated`) and the 快捷键 section that rebinds the in-match shortcuts (the key map:
// ui/gameLogic/shortcuts.js; the community request 「快捷键可不可以自己设置」, the owner's decision of 2026-10-07) and
// 问题反馈, which copies the diagnostics of this page for a bug report (diag.js: the error log, this browser, optionally
// the battle on screen; nothing is uploaded). 素材存储 asks the browser to keep this site's storage, where an imported asset
// pack lives (assetCache.js), and 清理旧版本素材 deletes the imported copies this server's version no longer uses
// (assetPack.js pruneImportedAssets; both the maintainer's requests of 2026-10-17). The lobby and the room open it from a 设置 button next to 玩法说明
// (SettingsButton, GitHub #238); the title screen and the match have their own gear.
// 外观插件 (DESIGN §32 P1a, the design study's §7.5): a switch for each cosmetic plugin of scope `personal` the server's
// catalogue lists (content.js) — kept in this browser (`sp.pref.cosmetics`), never sent, seen by this player alone and
// never part of a battle; the section is left out when the server has none. The switched-on ones form a set like a
// room's (content.js personalSet): one another needs is on as 「自动」 and cannot be switched off alone, a switch that
// would make a conflict is refused with the room's message, and a chosen one left out (it conflicts now) says so.
//
// 文字大小 (textSize, applied by applyTextSize): the interface text root `--t` of css/theme.css — a phone clamps the
// layout root `1rem` at 40 px (theme.css), which left the .18rem body text at 7.2 CSS px while the browser's own font
// settings only inflate the glyphs inside fixed boxes (and page zoom is off: index.html's viewport, ui/device.js).
// Only font-size declarations read `--t`, so the board, the HUD bands the prep camera keeps clear and the detail
// card's side do not move — the field is sized from the host element's clientWidth (render/app.js).
// 异形屏适配 (ui/screenFit.js): imported here, ahead of main.js's first render, so the stored offsets are on at boot.

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Modal, Portal, Button, Icon, MicroLabel, Tooltip, confirmDialog, NumberStepper } from './components.js';
import { GIcon } from './gameComponents.js';
import { useStore, savePref, store } from '../store.js';
import { memoryBudget } from '../memoryBudget.js';
import { settingsStore } from './settingsStore.js';
export { settingsStore } from './settingsStore.js';
import { sanitizeSettings, HOTKEY_ACTIONS, DEFAULT_HOTKEYS, hotkeyLabel, rebindHotkey, isDefaultHotkeys, captureHotkey, VOICE_LANGS, TEXT_SIZES, DEFAULT_SETTINGS, HOME_UI_SCALE_RANGE, sanitizeHomeUiScale } from './gameLogic.js';
import { audio } from '../audio.js';
import { VOICE_CHAR_ID_RE, VOICE_OVERRIDE_MAX, VOICE_PICKS } from '../voicePrefs.js';
// 工坊外观的门控（「设置 → 工坊外观」这条线**唯一**的写入面）：立绘 / 头像解析链的模块级开关，
// `setAppearanceFirst(false)` = 一律走官方图（与「没有时装」逐字节相同）。
import { setAppearanceFirst } from './portraitChain.js';
import { openGuide } from './guide.js';
import { detectFeatures, isIOS } from './device.js';
import { LangToggle, machineTranslationNote } from './lang.js';
import { t, tc, tParts, N_ } from '../../../shared/i18n.js';
import { errorCount, currentBattle, diagnosticsText } from '../diag.js';
import { copyText } from './clipboard.js';
import { catalog, loadCatalog, cosmeticPlugins, installedCount, isPersonalCosmetic, personal, personalApplied, personalSet, pluginName, setPersonalPlugin } from '../content.js';
import { resolveThemeVars, themeVarsOf } from '../../../shared/plugins/theme.js';
import { setUiPlugin, uiPluginEntries, uiPlugins } from './uiPlugins.js';
import { UI_LIMITS } from '../../../shared/plugins/ui.js';
import { toast, describeError } from './toasts.js';
import { pluginMicro } from './pluginTag.js';
// 皮肤 (docs/SKINS.md): the global display rule the 显示其他玩家的皮肤 switch follows. ui/skins.js costs nothing new here:
// it is already on the boot path (main.js → screens/loadout.js / ui/loadoutSync.js) and imports only store.js and
// data.js, both of which settings.js reaches through content.js — no cycle, no asset store (it must NOT load assets.js:
// test/ui/plugins.e2e.test.js pins that a server without plugins never fetches it).
import { hasAnySkinChoices } from './skins.js';
import { fxAvailable } from '../render/vfx/available.js';
import { resolveOfficialFx } from '../render/vfx/tier.js';
import { ScreenFitSection } from './screenFit.js';
import { askPersistStorage, importSupport, storagePersisted } from '../assetCache.js';
import { assetImport, pruneImportedAssets } from '../assetPack.js';
import { cosmetics } from '../cosmetics.js';
// ★ fork 的彩蛋球开关（`ui/cheats.js`）：`-X theirs` 删了这一行 import，两处引用还在。
import { setCheatBall, useCheatBall } from './cheats.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 设置 →「文字大小」: put the step on <html data-text> — css/theme.css turns it into the text root `--t`
 * (`:root[data-text="md"] { --t: … }`), which every readable font-size reads; no layout value does. The attribute
 * (not an inline style) keeps the default in the stylesheet: without it — no JavaScript, an old saved profile, a
 * value a future version dropped — the page is the design's own sizes. Values outside TEXT_SIZES fall back to 小.
 * @param {'sm'|'md'|'lg'|'xl'} v
 */
export function applyTextSize(v) {
  const el = globalThis.document?.documentElement;
  if (el) el.dataset.text = TEXT_SIZES.includes(v) ? v : 'sm';
}

/**
 * 主界面 UI 缩放 (settings 主界面 UI 缩放 → `homeUiScale`).
 *
 * Writes the ratio onto the document element; css/settings-notices.css consumes it on .home-top / .home-menu /
 * .home-identity / .home-footer / .assistant-dialogue (`scale: var(--home-ui-scale, 1)`). The assistant and the
 * battlefield keep their own scale — only the home screen's chrome grows.
 *
 * The fallback stays 1 rather than none: the stylesheet is the single source of the default, and 100% must paint
 * exactly as no scale at all. A `position: fixed` descendant is therefore never inside a transformed ancestor here —
 * Modal renders through <Portal> onto <body> (ui/components.js), which is what keeps the veil full-screen.
 * @param {number} v percentage, HOME_UI_SCALE_RANGE
 */
export function applyHomeUiScale(v) {
  const el = globalThis.document?.documentElement;
  if (el) el.style.setProperty('--home-ui-scale', String(sanitizeHomeUiScale(v) / 100));
}

settingsStore.subscribe((s) => {
  savePref('settings', sanitizeSettings(s));
  audio.setVolumes(s);
  audio.setVoiceLang(s.voiceLang, s.voiceOverrides);
  audio.setVoiceNative(s.voiceNative);
  applyTextSize(s.textSize);
  applyHomeUiScale(s.homeUiScale);
  setAppearanceFirst(s.workshopSkins);
  memoryBudget.setTier(s.memoryTier);
});
audio.setVolumes(settingsStore.get());
audio.setVoiceLang(settingsStore.get().voiceLang, settingsStore.get().voiceOverrides);
audio.setVoiceNative(settingsStore.get().voiceNative);
// before the first render (main.js boot renders after its imports ran): the stored step is on screen without a flash
applyTextSize(settingsStore.get().textSize);
applyHomeUiScale(settingsStore.get().homeUiScale);
// 与 applyTextSize 同一条纪律：**第一帧之前**把工坊外观的门控同步好。否则首帧用的是链的默认值、
// 下一帧才改成玩家的选择（那一下闪动就是「装了时装却先画官方图」）。
setAppearanceFirst(settingsStore.get().workshopSkins);
memoryBudget.setTier(settingsStore.get().memoryTier);

/** @param {Partial<ReturnType<typeof sanitizeSettings>>} patch */
export function updateSettings(patch) {
  settingsStore.set(sanitizeSettings({ ...settingsStore.get(), ...patch }));
}

/** Preact hook: current settings. */
export const useSettings = () => useStore((s) => s, Object.is, settingsStore);

/**
 * 某个干员的配音覆盖（`settings.voiceOverrides`）的**唯一写口**：面板注入面（C 层 `ctx.session.setVoiceLang`）与干员
 * 详情里那个切换都调它。三条边界：
 *   * 只写 `voiceOverrides` 的**这一格**，其它设置一个字节都不动（落盘走既有那条订阅）；
 *   * `lang` 只收 `VOICE_PICKS` 的成员，或 `''` / `null` = 清掉这一格（回到跟随全局）；
 *   * 键的形状与上限（`VOICE_OVERRIDE_MAX`）由 `voicePrefs.js` 那一份判据说，这里只是用它。
 * **被拒 = 一个字节都不写**，并返回 `false`（让调用方点名，而不是让作者以为写成功了）。
 * @param {string} charId @param {'cn'|'jp'|'en'|'kr'|'native'|''|null} lang
 * @returns {boolean} 是否写入了
 */
export function setVoiceLangByChar(charId, lang) {
  if (typeof charId !== 'string' || !VOICE_CHAR_ID_RE.test(charId)) return false;
  const cur = { ...(settingsStore.get().voiceOverrides || {}) };
  if (lang === '' || lang === null) {
    if (!(charId in cur)) return true; // 清一个本来就没有的：没有要写的东西，但也谈不上失败
    delete cur[charId];
    updateSettings({ voiceOverrides: cur });
    return true;
  }
  if (!VOICE_PICKS.includes(lang)) return false;
  if (!(charId in cur) && Object.keys(cur).length >= VOICE_OVERRIDE_MAX) return false;
  cur[charId] = lang;
  updateSettings({ voiceOverrides: cur });
  return true;
}

/**
 * The label of the key a rebindable shortcut has right now ('R', 'Space' …) — the HUD's key hints (shop bar, ready /
 * pause, underframe). Read at render: the game screen re-renders when the settings dialog closes.
 * @param {'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready'} action
 */
export const hotkeyLabelOf = (action) => hotkeyLabel(settingsStore.get().keys?.[action]);

function Slider({ label, micro, value, onInput, icon }) {
  const pct = Math.round(value * 100);
  return html`<div class="set-row">
    <span class="set-row__label"><${Icon} name=${icon} />${label}<${MicroLabel}>${micro}<//></span>
    <input class="set-range" type="range" min="0" max="100" step="5" value=${pct} style=${`--pct:${pct}%`}
      aria-label=${label}
      onInput=${(e) => onInput(Number(e.currentTarget.value) / 100)} />
    <${NumberStepper} value=${pct} min=${0} max=${100} step=${5} decimals=${0} label=${label}
      testId=${`stepper-${icon}`}
      onCommit=${(v) => onInput(v / 100)} />
  </div>`;
}

function Toggle({ label, micro, value, onChange, icon }) {
  return html`<div class="set-row">
    <span class="set-row__label">${icon ? html`<${Icon} name=${icon} />` : null}${label}<${MicroLabel}>${micro}<//></span>
    <button type="button" class=${`set-toggle${value ? ' is-on' : ''}`} role="switch" aria-checked=${value ? 'true' : 'false'}
      onClick=${() => onChange(!value)}><i></i><span>${value ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
  </div>`;
}

/** Display order only: 低 / 中 / 高, the same direction as 官方特效 关 / 精简 / 完整. Stored values stay high | medium | low. */
const SETTINGS_TABS = [['game', N_('游戏'), 'gear'], ['sound', N_('声音'), 'mic'], ['controls', N_('操作'), 'key'], ['other', N_('其他'), 'dots']];

const QUALITY = [['low', N_('低')], ['medium', N_('中')], ['high', N_('高')]];
const MEMORY_TIER_OPTS = [['low', N_('省内存')], ['balanced', N_('均衡')], ['high', N_('高清')]];
/** 战斗 HUD 样式: 'web' = 网页版样式, 'official' = 原版样式 (default). Live-switched via fieldView.setSettings. */
const BATTLE_HUD_STYLE_OPTS = [['web', N_('网页版样式')], ['official', N_('原版样式')]];
/** 帧率上限: stored values are FRAME_RATES ('off' = no limit); shown lowest first, the same direction as 画面质量. */
const FRAME_RATE = [['60', N_('60')], ['120', N_('120')], ['240', N_('240')], ['off', N_('无上限')]];
/**
 * 官方特效 (0.3.0, render/vfx): the official battle effects the server's owner extracted from their own client (the
 * server serves them: every player of that server sees the owner's extraction) — normal attacks, projectiles, hits,
 * statuses, deaths, deploys, the operators' skills and a 秘术师's stored energies; 关 / 精简 / 完整. The stored default
 * 'auto' shows as the tier it resolves to (完整 on a desktop, 精简 on a touch device, render/vfx/tier.js); the row is
 * left out when no effects were extracted (data/local-fx.json lists none).
 */
const OFFICIAL_FX = [['off', N_('关')], ['lite', N_('精简')], ['full', N_('完整')]];
/**
 * 文字大小: one step of TEXT_SIZES (ui/gameLogic/settings.js) with its label — 小 is the design's own sizes, the others
 * raise the text root `--t` (css/theme.css) and with it every readable font-size; the board and the HUD's boxes stay.
 */
const TEXT_SCALES = [['sm', N_('小')], ['md', N_('中')], ['lg', N_('大')], ['xl', N_('特大')]];
/**
 * 语音语言: each dub named in its own language, like the interface language switch (ui/lang.js) — the owner's
 * 「中文 / 日本語 / English / 한국어」; VOICE_LANGS order. Each name is that language's own script.
 * The 本土语言 switch beside them is a separate boolean (voiceNative), not a fifth global dub.
 */
const VOICE_LANG_NAMES = { cn: '中文', jp: '日本語', en: 'English', kr: '한국어' }; // i18n-ignore
const VOICE_LANG_TAGS = { cn: 'zh', jp: 'ja', en: 'en', kr: 'ko' };
/** The rebindable shortcuts' names (msgids), by action. */
const HOTKEY_NAMES = { buy: N_('购买鼠标指向的商品'), refresh: N_('刷新商店'), freeze: N_('冻结 / 解冻商店'), levelUp: N_('升级调度中心'), retreat: N_('撤退干员（选中优先）'),
  sell: N_('出售干员（选中优先）'), ready: N_('准备就绪 / 暂停（独立模拟）') };

/**
 * 快捷键: each shortcut with its key. Click its key (or Enter / Space on it) and press the new one: Esc cancels (the
 * dialog stays open), Tab leaves, a key held with Ctrl / Alt / ⌘ or one the interface keeps is refused, a key another
 * shortcut has is swapped — the line under the list says what happened; 恢复默认 restores the keys of 0.1.4. Esc
 * (cancel / close) is fixed. On a touch-only device the section says the keys need a keyboard and folds the list (an
 * attached keyboard still uses it).
 * @param {{ keys: Record<string, string>, touchUi: boolean }} props
 */
function HotkeySection({ keys, touchUi }) {
  const [waiting, setWaiting] = useState(null); // the action waiting for its new key
  const [note, setNote] = useState(null);       // { text, warn }: the result line
  // a layout effect: the key listener is on as soon as the key shows that it waits (an Esc right after the click must
  // end the wait, never reach the dialog's own Esc)
  useLayoutEffect(() => {
    if (!waiting) return undefined;
    const name = t(HOTKEY_NAMES[waiting]);
    const onKey = (e) => {
      const r = captureHotkey(e);
      if (r.kind === 'leave') { setWaiting(null); return; } // Tab: the focus moves on
      // ahead of the dialog's own Esc (it stays open), a focused button's Enter / Space and every other key handler
      e.preventDefault();
      e.stopImmediatePropagation();
      if (r.kind === 'ignore') return;
      const cur = settingsStore.get().keys;
      if (r.kind === 'cancel') {
        setWaiting(null);
        setNote({ text: t('已取消，「{action}」仍是 {key}', { action: name, key: hotkeyLabel(cur[waiting]) }) });
        return;
      }
      if (r.kind === 'refuse') {
        setNote({ warn: true, text: r.reason === 'modifier' ? t('快捷键只能是单个按键，不能搭配 Ctrl、Alt 或 ⌘')
          : t('{key} 不能设为快捷键：Esc、Tab、Enter、方向键和功能键留给界面使用', { key: r.name }) });
        return;
      }
      const res = rebindHotkey(cur, waiting, r.code);
      updateSettings({ keys: res.keys });
      setWaiting(null);
      const key = hotkeyLabel(r.code);
      setNote({ text: res.swapped
        ? t('「{action}」已改为 {key}；「{other}」原来用 {key}，已换成 {old}', { action: name, key, other: t(HOTKEY_NAMES[res.swapped]), old: hotkeyLabel(res.keys[res.swapped]) })
        : t('「{action}」已改为 {key}', { action: name, key }) });
    };
    // a press anywhere but the waiting key ends the wait (another key starts its own)
    const onDown = (e) => { if (!(e.target instanceof Element) || !e.target.closest('.set-key.is-waiting')) setWaiting(null); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [waiting]);

  const status = note ? note.text : waiting ? t('请按下「{action}」的新按键（Esc 取消）', { action: t(HOTKEY_NAMES[waiting]) }) : '';
  const list = html`<ul class="set-keys__list">
    ${HOTKEY_ACTIONS.map((a) => {
      const on = waiting === a;
      const label = hotkeyLabel(keys?.[a]);
      return html`<li key=${a} class="set-keys__row">
        <span class="set-keys__name">${t(HOTKEY_NAMES[a])}</span>
        <button type="button" class=${cx('set-key', on && 'is-waiting')} data-action=${a} aria-pressed=${on ? 'true' : 'false'}
          aria-label=${t('更改「{action}」的快捷键（当前：{key}）', { action: t(HOTKEY_NAMES[a]), key: label })}
          onClick=${() => { setNote(null); setWaiting((w) => (w === a ? null : a)); }}>
          ${on ? html`<span class="set-key__wait">${t('按下新按键…')}</span>` : html`<kbd>${label}</kbd>`}
        </button>
      </li>`;
    })}
    <li class="set-keys__row is-fixed">
      <span class="set-keys__name">${t('取消 / 关闭')}</span>
      <span class="set-key is-fixed"><kbd>Esc</kbd><small>${t('不可更改')}</small></span>
    </li>
  </ul>
  <p class=${cx('set-keys__note', note?.warn && 'is-warn')} role="status" aria-live="polite">${status}</p>`;
  return html`<section class="set-keys" aria-labelledby="set-keys-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-keys-title">${t('快捷键')}<${MicroLabel}>HOTKEYS<//></span>
      <${Button} variant="ghost" size="sm" icon="refresh" class="set-keys__reset" disabled=${isDefaultHotkeys(keys)}
        onClick=${() => { setWaiting(null); updateSettings({ keys: DEFAULT_HOTKEYS }); setNote({ text: t('已恢复默认快捷键') }); }}>${t('恢复默认')}<//>
    </div>
    ${touchUi ? html`<p class="set-hint">${t('快捷键需要实体键盘；触屏设备连接键盘后可用')}</p>
      <details class="set-keys__more"><summary>${t('查看 / 更改快捷键')}</summary>${list}</details>` : list}
  </section>`;
}

/** Where a report goes: the upstream issue tracker (shown as text the player can select; a link may open nothing). */
export const ISSUES_URL = 'https://github.com/sganggs/Stronghold-Protocol/issues';

/**
 * 问题反馈: copy the diagnostics of this page (diag.js) for a GitHub issue — the errors recorded since the page opened,
 * this browser and device, where the player is, and, switched on by default while a battle is on screen, that battle's
 * spec (the dev tools replay it). Player names, the room code and the token are replaced; nothing is uploaded. Laid out
 * like 快捷键 above it (a head with its button, a hint, the result line); the battle switch is the settings' Toggle, and
 * when the clipboard refuses (some in-app browsers), the report is shown selected in a box styled like 干员调配's 导出.
 */
/** The result line of 复制诊断信息, by outcome (msgids: translated when shown, so a language switch reaches it). */
const DIAG_NOTES = { copied: N_('已复制诊断信息，可以粘贴到 GitHub issue 中'), refused: N_('无法写入剪贴板，请手动复制下面的内容') };

function DiagSection() {
  const [attach, setAttach] = useState(true);
  const [note, setNote] = useState(null);       // 'copied' | 'refused' | null: the result line
  const [manual, setManual] = useState(null);   // the report, when the clipboard refused it
  const boxRef = useRef(null);
  // the box opens selected for a manual copy, scrolled to its first line (select() leaves it at the end)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (manual && el) { el.focus(); el.select(); el.scrollTop = 0; }
  }, [manual]);
  const n = errorCount();
  const battle = currentBattle();
  const copy = async () => {
    const text = diagnosticsText({ state: store.get(), settings: settingsStore.get(), attachBattle: attach && !!battle, personal: personalApplied() });
    const ok = await copyText(text);
    setManual(ok ? null : text);
    setNote(ok ? 'copied' : 'refused');
  };
  return html`<section class="set-diag" aria-labelledby="set-diag-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-diag-title">${t('问题反馈')}<${MicroLabel}>DIAGNOSTICS<//></span>
      <${Button} variant="ghost" size="sm" icon="copy" class="set-diag__copy" data-testid="diag-copy" onClick=${copy}>${t('复制诊断信息')}<//>
    </div>
    <p class="set-hint">${t('遇到问题时，复制诊断信息并粘贴到 GitHub issue 中，开发者就能看到出错时的情况。诊断信息只在本机生成，不会自动上传；玩家名和房间号会被替换。')}</p>
    <div class="set-diag__meta">
      <span class="set-diag__stat">${t('已记录的错误')}<b class=${cx('set-diag__count num', n > 0 && 'is-warn')} data-testid="diag-count">${n}</b></span>
      <span class="set-diag__url">${ISSUES_URL.replace(/^https:\/\//, '')}</span>
    </div>
    ${battle ? html`<${Toggle} label=${t('附上本场战斗')} micro="BATTLE DATA" value=${attach} onChange=${setAttach} />
      <p class="set-hint set-diag__battle-hint">${t('开发者可以用附上的战斗数据重现这场战斗。')}</p>` : null}
    ${note ? html`<p class=${cx('set-keys__note', note === 'refused' && 'is-warn')} role="status" aria-live="polite">${t(DIAG_NOTES[note])}</p>` : null}
    ${manual ? html`<textarea ref=${boxRef} class="set-diag__text" data-testid="diag-text" spellcheck=${false} readOnly
      aria-label=${t('诊断信息')} value=${manual}></textarea>` : null}
  </section>`;
}

/**
 * 外观插件 (see the header): the server's cosmetic plugins of scope `personal`, each with its switch; nothing when there
 * is none. The catalogue is fetched again when the section opens (a plugin dropped in meanwhile shows) — on a server that
 * has plugins only (content.js installedCount: a server without any is never asked for it).
 */
function CosmeticSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, personal);
  const installed = useStore(installedCount);
  const s = useSettings();
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const entries = installed ? cosmeticPlugins(cat.plugins, 'personal') : [];
  const list = entries.filter(isPersonalCosmetic);
  // The 显示其他玩家的皮肤 switch is on screen with or without a PERSONAL plugin — an appearance can also come from a
  // set the player is not in (a watched match's cosmetics are the watcher's own layers), and a switch that appears only
  // when the catalogue happens to have loaded would look like a bug. It follows the same GLOBAL rule the 皮肤 section
  // does (ui/skins.js hasAnySkinChoices: at least one operator of the composed manifest has a wear-able skin), so a
  // session with no such appearance draws nothing here — an installation without a cosmetic layer keeps exactly the
  // settings it had before this feature, the switch included (test/ui/plugins.e2e.test.js asserts the section is absent
  // on a server without plugins). The list below is NOT gated: it is where a switched-off plugin is switched back on.
  if (!list.length) {
    if (!hasAnySkinChoices()) return null;
    return html`<section class="set-plugins" aria-labelledby="set-skins-title" data-testid="personal-plugins">
      <div class="set-keys__head"><span class="set-row__label" id="set-skins-title">${t('外观插件')}<${MicroLabel}>COSMETIC PLUGINS<//></span></div>
      <${OtherSkinsRow} value=${s.otherSkins !== false} onSet=${(v) => updateSettings({ otherSkins: v })} />
      <${WorkshopSkinsRow} />
    </section>`;
  }
  const set = personalSet(ids, entries);
  const applied = new Set(set.order);
  const auto = new Set(set.auto);
  const winners = resolveThemeVars(set.order.map((id) => {
    const p = entries.find((x) => x.id === id);
    return { id, vars: themeVarsOf(p) };
  }));
  const flip = (id, on) => { const r = setPersonalPlugin(id, on); if ('error' in r) toast(describeError(r.error), 'warn'); };
  return html`<section class="set-plugins" aria-labelledby="set-plugins-title" data-testid="personal-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-plugins-title">${t('外观插件')}<${MicroLabel}>COSMETIC PLUGINS<//></span>
    </div>
    <p class="set-hint">${t('只改变你自己看到的画面和声音，不影响其他博士，也不影响战斗；插件为非官方制作。')}</p>
    <${OtherSkinsRow} value=${s.otherSkins !== false} onSet=${(v) => updateSettings({ otherSkins: v })} />
    ${winners.map((w) => html`<p key=${w.name} class="set-hint set-theme-win">${t('{token} 由「{name}」生效', { token: w.name, name: pluginName(list.find((p) => p.id === w.pluginId) || { id: w.pluginId }) })}</p>`)}
    ${list.map((p) => {
      // on: applied (chosen, or 「自动」: another one needs it) — or chosen but left out now (a conflict): switch it off
      const skipped = set.skipped.includes(p.id);
      const on = applied.has(p.id) || skipped;
      const isAuto = auto.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}${isAuto ? html` <span class="plugrow__badge">${t('自动')}</span>` : null}<${MicroLabel}>${pluginMicro(p)}<//>
          ${skipped ? html`<span class="set-hint is-warn">${t('与其他已开启的插件冲突或缺少所需插件，没有生效')}</span>` : null}</span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          disabled=${isAuto && !ids.includes(p.id)} onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * 设置「显示其他玩家的皮肤」 (docs/SKINS.md): whether this browser draws the appearance another player chose
 * (`UnitInfo.skin`, published by the match — `Match.publicView().players[].skins`).
 *
 * Pure client preference, never sent: turning it off makes every OTHER seat's piece draw the operator's own model,
 * 干员调配 its own choice alone. The asymmetry is deliberate and documented — their screen keeps showing their skin, so
 * a co-op's players may see different models for the same piece. On by default: the appearance is what its owner chose
 * it for, and this is the switch for a player who prefers the official model of everyone else.
 * @param {{ value: boolean, onSet: (v: boolean) => void }} props
 */
function OtherSkinsRow({ value, onSet }) {
  return html`<${Toggle} label=${t('显示其他玩家的皮肤')} micro="OTHER SKINS" icon="palette"
    value=${value} onChange=${(v) => onSet(v)} />`;
}

/**
 * 工坊外观（设置 → 工坊外观）：立绘 / 头像解析链的总开关。
 * 关掉 ⇒ 链的步骤 0 整段不存在，画面与「没装时装」逐字节相同（`portraitChain.js` 的 `setAppearanceFirst`）。
 * 这是这条线**唯一**的写入面 —— 与 `otherSkins` 同一条纪律：订阅里与首帧之前各同步一次。
 */
function WorkshopSkinsRow({ value }) {
  const s = useStore((x) => x, Object.is, settingsStore);
  return html`<${Toggle} label=${t('工坊外观')} micro="WORKSHOP SKINS" icon="palette"
    value=${s.workshopSkins} onChange=${(v) => updateSettings({ workshopSkins: v })} />`;
}

/**
 * 界面插件 (DESIGN §32.8): each loaded ui plugin of scope `personal`, switched on in this browser only
 * (`sp.pref.ui-plugins`). It cannot play the match and it does not change what anyone else sees.
 */
function UiPluginSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, uiPlugins);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const list = installed ? uiPluginEntries(cat.plugins) : [];
  if (!installed || (cat.status !== 'ready' && !list.length && !ids.length)) return null;
  if (!list.length && !ids.length) return null;
  const onIds = new Set(ids);
  const flip = (id, on) => {
    const r = setUiPlugin(id, on);
    if (!r.error) return;
    toast(r.error === 'PLUGIN_LIMIT' ? t('最多同时开启 {n} 个界面插件', { n: UI_LIMITS.maxPlugins }) : describeError(r.error), 'warn');
  };
  return html`<section class="set-plugins" aria-labelledby="set-ui-plugins-title" data-testid="ui-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-ui-plugins-title">${t('界面插件')}<${MicroLabel}>UI PLUGINS<//></span>
    </div>
    <p class="set-hint">${t('只改变这个浏览器里的界面，不能替你操作对局，也不影响其他博士；插件为非官方制作。')}</p>
    ${!list.length ? html`<p class="set-hint">${t('本服务器没有可开启的界面插件')}</p>` : list.map((p) => {
      const on = onIds.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}<${MicroLabel}>${pluginMicro(p)}<//></span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * Settings modal.
 * @param {{ open: boolean, onClose: Function }} props
 */
/**
 * 素材存储: the 导入素材包 dialog asks for persistent storage once, as an import ends (ui/assetImport.js); this button asks
 * again whenever the player wants, and the line under it says what the browser answers now (navigator.storage.persisted).
 * Chrome and Edge decide silently from their own signals, Firefox asks the player; neither answer outlives a manual clear
 * of the site's data. StorageManager exists only in a secure context: on plain http to a LAN IP the line says so and
 * there is no button. Laid out like 问题反馈 below it.
 */
const PERSIST_NOTES = {
  on: N_('已持久保存：存储空间不足时，浏览器不会自动清掉导入的素材。'),
  off: N_('未持久保存：存储空间不足时，浏览器可能清掉导入的素材。'),
  refused: N_('浏览器没有同意。Chrome 和 Edge 会根据本站的使用情况自行决定，常用或安装为应用后更容易同意，可以之后再试。'),
  insecure: N_('需要通过 https 或 localhost 打开本站，才能申请持久保存。'),
  unsupported: N_('这个浏览器不支持持久保存。'),
};
/** The result line of 清理旧版本素材 (msgids: translated when shown). */
const PRUNE_NOTES = {
  done: N_('已清理 {n} 个旧版本文件。'),
  none: N_('没有需要清理的旧版本文件。'),
  failed: N_('读不到服务器的素材清单，没有删除任何文件。'),
};

function StorageSection() {
  const [state, setState] = useState(null);  // a PERSIST_NOTES key, null while the browser is asked
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const unknown = () => (globalThis.isSecureContext ? 'unsupported' : 'insecure');
    storagePersisted().then((kept) => { if (live) setState(kept === null ? unknown() : kept ? 'on' : 'off'); });
    return () => { live = false; };
  }, []);
  const ask = async () => {
    setBusy(true);
    const kept = await askPersistStorage();
    setBusy(false);
    setState(kept === null ? 'unsupported' : kept ? 'on' : 'refused');
  };
  const askable = state === 'on' || state === 'off' || state === 'refused';
  // 清理旧版本素材: only where an import can exist (a secure context with Cache Storage), never while one runs
  const [importing, setImporting] = useState(() => ['reading', 'importing'].includes(assetImport.get().phase));
  useEffect(() => assetImport.subscribe((s) => setImporting(['reading', 'importing'].includes(s.phase))), []);
  const [pruning, setPruning] = useState(false);
  const [pruned, setPruned] = useState(null); // { kind: 'done' | 'none' | 'failed', n }
  const prune = async () => {
    const ok = await confirmDialog({ title: t('清理旧版本素材'), text: t('删除这台浏览器里、当前服务器版本已经用不到的导入素材；仍在使用的会保留。'), okText: t('清理') });
    if (!ok) return;
    setPruning(true);
    try {
      const r = await pruneImportedAssets();
      setPruned(r.removedFiles > 0 ? { kind: 'done', n: r.removedFiles } : { kind: 'none' });
    } catch {
      setPruned({ kind: 'failed' });
    } finally { setPruning(false); }
  };
  return html`<section class="set-storage" aria-labelledby="set-storage-title" data-testid="storage-section">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-storage-title">${t('素材存储')}<${MicroLabel}>STORAGE<//></span>
      <span class="set-storage__actions">
        ${importSupport().ok ? html`<${Button} variant="ghost" size="sm" icon="refresh" data-testid="storage-prune" disabled=${pruning || importing}
          loading=${pruning} onClick=${prune}>${t('清理旧版本素材')}<//>` : null}
        ${askable ? html`<${Button} variant="ghost" size="sm" icon="shield" data-testid="storage-persist" disabled=${state === 'on' || busy}
          loading=${busy} onClick=${ask}>${state === 'on' ? t('已持久保存') : t('申请持久保存')}<//>` : null}
      </span>
    </div>
    <p class="set-hint">${t('导入的素材包保存在这个浏览器里。手动清除网站数据会删除它们；Safari 约 7 天没打开本站也可能清除。')}</p>
    ${state ? html`<p class=${cx('set-keys__note', state !== 'on' && state !== 'off' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-note">${t(PERSIST_NOTES[state])}</p>` : null}
    ${pruned ? html`<p class=${cx('set-keys__note', pruned.kind === 'failed' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-prune-note">${t(PRUNE_NOTES[pruned.kind], { n: pruned.n })}</p>` : null}
  </section>`;
}

export function SettingsModal({ open, onClose }) {
  const s = useSettings();
  const [tested, setTested] = useState(false);
  const cheatBall = useCheatBall();
  const [tab, setTab] = useState('game');
  // 作弊菜单 activation code (需求方 2026-10-17): turning the ball on asks for it first; the code is only compared
  // locally (ui/cheats.js cheatCodeOk) and the typed text is never stored or logged.
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState('');
  const [codeWrong, setCodeWrong] = useState(false);
  const submitCode = () => {
    if (setCheatBall(true, code)) { setCodeOpen(false); setCode(''); setCodeWrong(false); }
    else { setCodeWrong(true); setCode(''); }
  };
  const [touchUi] = useState(() => detectFeatures().coarse && !detectFeatures().fine);
  const mtNote = machineTranslationNote(); // a pack marked as machine translation says so under the switch
  const [fxOk, setFxOk] = useState(false);  // effects extracted from the local client: the 官方特效 row shows
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const update = () => fxAvailable(null).then((ok) => { if (live) setFxOk(!!ok || Object.values(cosmetics.apply({}).fx || {}).some(e => Object.keys(e.config?.flipbooks || {}).length || e.index)); }, () => {});
    update();
    const off = cosmetics.subscribe(update);
    return () => { live = false; off(); };
  }, [open]);
  const fxTier = resolveOfficialFx(s.officialFx, true);
  const selectTab = (id, event) => {
    setTab(id);
    event?.currentTarget.closest('.settings-shell')?.querySelector('.settings-content')?.scrollTo(0, 0);
  };
  const tabKeys = (event, index) => {
    const key = event.key;
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const next = key === 'Home' ? 0 : key === 'End' ? SETTINGS_TABS.length - 1 : (index + (key === 'ArrowDown' ? 1 : -1) + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    selectTab(SETTINGS_TABS[next][0], event);
    event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next]?.focus();
  };
  return html`<${Modal} open=${open} onClose=${onClose} title=${t('设置')} class="settings-modal" veilClass="settings-veil" width="100%"
    actions=${html`<${Button} variant="secondary" icon="book" class="set-guide" onClick=${() => openGuide(0)}>${t('协议数据库')}<//>
    <${Button} variant="primary" icon="check" onClick=${onClose}>${t('完成')}<//>`}>
    <header class="settings-toolbar">
      <button type="button" class="settings-back" aria-label=${t('返回')} onClick=${onClose} data-autofocus><${Icon} name="chevronLeft" /></button>
      <h2><${Icon} name="gear" />${t('设置')}</h2>
      <button type="button" class="settings-reset" onClick=${() => updateSettings(DEFAULT_SETTINGS)}>${t('重置设置')}</button>
    </header>
    <div class="settings-shell">
      <nav class="settings-tabs" role="tablist" aria-label=${t('设置分类')} aria-orientation="vertical">
        ${SETTINGS_TABS.map(([id, label, icon], index) => html`<button key=${id} id=${'settings-tab-'+id} type="button" role="tab" aria-selected=${tab===id} aria-controls=${'settings-panel-'+id} tabindex=${tab===id?0:-1} class=${tab===id?'is-on':''} onClick=${event=>selectTab(id,event)} onKeyDown=${event=>tabKeys(event,index)}><${Icon} name=${icon} /><span>${t(label)}</span></button>`)}
      </nav>
      <div class="settings-content">
        <section id="settings-panel-game" class="set-list set-panel" role="tabpanel" aria-labelledby="settings-tab-game" hidden=${tab!=='game'}>

      <div class="set-row">
        <span class="set-row__label"><${Icon} name="monitor" />${t('画面质量')}<${MicroLabel}>QUALITY<//></span>
        <div class="set-seg" role="radiogroup">
          ${QUALITY.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.quality === id ? 'true' : 'false'}
            class=${s.quality === id ? 'is-on' : ''} onClick=${() => updateSettings({ quality: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <div class="set-row" data-testid="memory-tier">
        <span class="set-row__label"><${Icon} name="gauge" />${t('内存占用')}<${MicroLabel}>MEMORY<//></span>
        <div class="set-seg" role="radiogroup" aria-label=${t('内存占用')}>
          ${MEMORY_TIER_OPTS.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.memoryTier === id ? 'true' : 'false'}
            class=${s.memoryTier === id ? 'is-on' : ''} onClick=${() => updateSettings({ memoryTier: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint">${t('控制看板助理贴图精度、缓存上限与后台清理力度；「省内存」适合浏览器长时间游玩或低配设备。')}</p>
      <label class="set-row set-home-scale">
        <span class="set-row__label"><${Icon} name="expand" />${t('UI 缩放')}<${MicroLabel}>UI SCALE<//></span>
        <input class="set-range" type="range" id="set-home-ui-scale" name="home-ui-scale" min=${HOME_UI_SCALE_RANGE.min} max=${HOME_UI_SCALE_RANGE.max} step=${HOME_UI_SCALE_RANGE.step} value=${s.homeUiScale} style=${'--pct:'+((s.homeUiScale-75)/50*100)+'%'} onInput=${event=>updateSettings({ homeUiScale: Number(event.currentTarget.value) })} />
        <${NumberStepper} value=${s.homeUiScale} min=${HOME_UI_SCALE_RANGE.min} max=${HOME_UI_SCALE_RANGE.max} step=${HOME_UI_SCALE_RANGE.step} label=${t('UI 缩放')} testId="stepper-home-ui-scale" onCommit=${(v) => updateSettings({ homeUiScale: v })} />
        
      </label>
      <p class="set-hint">${t('数值越大，主界面按钮、面板和文字越大。助理与战场保持原比例。')}</p>
      <div class="set-row" data-testid="frame-rate">
        <span class="set-row__label"><${Icon} name="gauge" />${t('帧率上限')}<${MicroLabel}>FRAME RATE<//></span>
        <div class="set-seg" role="radiogroup" aria-label=${t('帧率上限')}>
          ${FRAME_RATE.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.frameRate === id ? 'true' : 'false'}
            class=${s.frameRate === id ? 'is-on' : ''} onClick=${() => updateSettings({ frameRate: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint">${t('限制每秒最多绘制多少帧，用来省电和降低显卡占用。只影响画面刷新，不影响战斗速度；显示器刷新率低于所选档位时，实际帧率仍以显示器为准。')}</p>
      <div class="set-row">
        <span class="set-row__label"><${Icon} name="layers" />${t('战斗 HUD 样式')}<${MicroLabel}>BATTLE HUD<//></span>
        <div class="set-seg" role="radiogroup" data-testid="battle-hud-style">
          ${BATTLE_HUD_STYLE_OPTS.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.battleHudStyle === id ? 'true' : 'false'}
            class=${s.battleHudStyle === id ? 'is-on' : ''} onClick=${() => updateSettings({ battleHudStyle: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint">${t('切换战斗中血条、技能条、损伤圆环与伤害数字的显示风格；默认使用原版样式，可随时切换并立即生效。')}</p>
      <${Toggle} label=${t('显示伤害数字')} micro="DAMAGE NUMBERS" icon="hash" value=${s.damageNumbers} onChange=${(v) => updateSettings({ damageNumbers: v })} />
      <${Toggle} label=${t('官方伤害数字')} micro="OFFICIAL NUMBERS" icon="hash" value=${s.officialDamageNumbers} onChange=${(v) => updateSettings({ officialDamageNumbers: v })} />
      <p class="set-hint">${t('只显示达到官方暴击条件的红色数字。关闭时仍显示每一次命中。')}</p>
      <${Toggle} label=${t('显示弹药与能量数量')} micro="AMMO & ENERGY" icon="layers" value=${s.ammoEnergyCount} onChange=${(v) => updateSettings({ ammoEnergyCount: v })} />
      <p class="set-hint">${t('弹药类技能开启时，在弹药条下方显示剩余弹药 / 总弹药数（如 13/14）；秘术师的血条下方显示储存的攻击能量 / 上限（如 2/3）。官方界面没有这些数字。')}</p>
      <${Toggle} label=${t('作战统计')} micro="COMBAT STATS" icon="chart" value=${s.combatMetrics} onChange=${(v) => updateSettings({ combatMetrics: v })} />
      <p class="set-hint">${t('打开后，对局左下角可以查看自己干员的伤害、治疗和 DPS / HPS。官方界面没有这个窗口。改变玩法的插件对局在 Worker 里演算，统计不到，按钮不显示。')}</p>
      <${Toggle} label=${t('盟约效果剩余时间')} micro="BOND TIMERS" icon="hourglass" value=${s.bondTimers} onChange=${(v) => updateSettings({ bondTimers: v })} />
      <p class="set-hint">${t('在选中单位的详情中显示叙拉古、萨尔贡效果的剩余时间；萨尔贡显示层数与下一层到期时间。官方界面没有这些数字。')}</p>
      <${Toggle} label=${t('部署时收起商店')} micro="DEPLOY FOLD" icon="package" value=${s.prepDeployFold} onChange=${(v) => updateSettings({ prepDeployFold: v })} />
      <p class="set-hint">${t('拖起干员、装备或召唤物，以及放下后选择朝向时，临时收起商店并放大棋盘。关闭后，拿起时既不改变商店的收起状态，也不缩放镜头。')}</p>
      <${Toggle} label=${t('开场动画')} micro="OPENING FILM" icon="play" value=${s.lobbyIntro} onChange=${(v) => updateSettings({ lobbyIntro: v })} />
      <p class="set-hint">${t('每次打开页面先播放开场动画（点击「点击进入」开始）。关闭后直接进入登录界面，不再播放。')}</p>
      <${Toggle} label=${t('全屏时保持屏幕常亮')} micro="SCREEN WAKE LOCK" icon="sun" value=${s.fullscreenWakeLock} onChange=${(v) => updateSettings({ fullscreenWakeLock: v })} />
      <p class="set-hint" data-testid="wake-lock-hint">${tParts(isIOS()
        ? N_('全屏期间始终保持屏幕常亮（{support}）；iOS低电量模式下可能不生效。')
        : N_('全屏期间始终保持屏幕常亮（{support}）。'), {
        support: html`<${Tooltip} tap=${true} id="wake-lock-requirements" placement="bottom"
          text=${t('需要 HTTPS 或可信的本地地址（如 localhost），浏览器支持 Screen Wake Lock API，且页面保持在前台。系统设置仍可能限制生效。')}>
          <button type="button" class="set-hint__help" aria-describedby="wake-lock-requirements">${t('需要环境支持')}<${Icon} name="info" /></button>
        <//>`,
      })}</p>
      ${fxOk ? html`<div class="set-row" data-testid="official-fx">
        <span class="set-row__label"><${Icon} name="play" />${t('官方特效')}<${MicroLabel}>OFFICIAL FX<//></span>
        <div class="set-seg" role="radiogroup" aria-label=${t('官方特效')}>
          ${OFFICIAL_FX.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${fxTier === id ? 'true' : 'false'}
            class=${fxTier === id ? 'is-on' : ''} onClick=${() => updateSettings({ officialFx: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint">${t('使用服主从自己的游戏客户端提取的官方战斗特效（普攻、弹道、命中、状态、阵亡、部署，干员、召唤物和敌人的技能与天赋，以及秘术师储存的能量），连到这台服务器的玩家看到的都是服主提取的这一份；提取里没有的或对战中没有时机的（如只在游戏内部条件下触发的天赋效果）仍为本作的特效。精简：半分辨率贴图、粒子减半，适合手机。只在 3D 棋盘上显示。')}</p>` : null}
      <div class="set-row">
        <span class="set-row__label"><${Icon} name="type" />${t('文字大小')}<${MicroLabel}>TEXT SIZE<//></span>
        <div class="set-seg set-textsize" role="radiogroup" aria-label=${t('文字大小')} data-testid="text-size">
          ${TEXT_SCALES.map(([id, label]) => html`<button key=${id} type="button" role="radio" aria-checked=${s.textSize === id ? 'true' : 'false'}
            class=${s.textSize === id ? 'is-on' : ''} onClick=${() => updateSettings({ textSize: id })}>${t(label)}</button>`)}
        </div>
      </div>
      <p class="set-hint set-textsize-note">${t('调整界面文字大小，棋盘保持原比例。')}</p>
        </section>
        <section id="settings-panel-sound" class="set-list set-panel" role="tabpanel" aria-labelledby="settings-tab-sound" hidden=${tab!=='sound'}>
      <${Slider} label=${t('背景音乐')} micro="BGM" icon="play" value=${s.bgm} onInput=${(v) => updateSettings({ bgm: v })} />
      <${Slider} label=${t('干员语音')} micro="VOICE" icon="mic" value=${s.voice} onInput=${(v) => updateSettings({ voice: v })} />
      <div class="set-row">
        <span class="set-row__label"><${Icon} name="globe" />${t('配音语言')}<${MicroLabel}>VOICE LANGUAGE<//></span>
        <div class="set-voice-controls">
          <div class="set-seg" role="radiogroup" aria-label=${t('配音语言')} data-testid="voice-lang">
            ${VOICE_LANGS.map((id) => html`<button key=${id} type="button" role="radio" aria-checked=${s.voiceLang === id ? 'true' : 'false'}
              lang=${VOICE_LANG_TAGS[id]} class=${s.voiceLang === id ? 'is-on' : ''} onClick=${() => updateSettings({ voiceLang: id })}>${VOICE_LANG_NAMES[id]}</button>`)}
          </div>
          <button type="button" data-voice-lang="alt" class=${s.voiceNative ? 'set-voice-btn set-voice-btn--alt is-on' : 'set-voice-btn set-voice-btn--alt'} data-testid="voice-native" aria-pressed=${s.voiceNative ? 'true' : 'false'}
            title=${t('有本土语言配音时使用')} onClick=${() => updateSettings({ voiceNative: !s.voiceNative })}>${tc('voice-lang', '本土语言')}</button>
        </div>
      </div>
      <p class="set-hint">${t('仅更改跟随设置的干员，单独设置的配音保持不变。')}</p>
      <${Toggle} label=${t('优先本土配音')} micro="NATIVE VOICE" icon="volume" testId="voice-native-switch" value=${s.voiceNative} onChange=${(v) => updateSettings({ voiceNative: v })} />
      <p class="set-hint">${t('有本土语言配音时使用')}</p>
      <${Slider} label=${t('音效')} micro="SFX" icon="signal" value=${s.sfx}
                 onInput=${(v) => { updateSettings({ sfx: v }); if (!tested) { setTested(true); setTimeout(() => setTested(false), 400); audio.sfx('click'); } }} />
      <${Toggle} label=${t('静音')} micro="MUTE" icon="volumeOff" value=${s.muted} onChange=${(v) => updateSettings({ muted: v })} />
        </section>
        <section id="settings-panel-controls" class="set-list set-panel" role="tabpanel" aria-labelledby="settings-tab-controls" hidden=${tab!=='controls'}>
      <${ScreenFitSection} />
      <${HotkeySection} keys=${s.keys} touchUi=${touchUi} />
        </section>
        <section id="settings-panel-other" class="set-list set-panel" role="tabpanel" aria-labelledby="settings-tab-other" hidden=${tab!=='other'}>
      <div class="set-row">
        <span class="set-row__label"><${Icon} name="globe" />${t('语言')}<${MicroLabel}>LANGUAGE<//></span>
        <${LangToggle} class="set-lang" />
      </div>
      ${mtNote ? html`<p class="set-hint set-lang-note" data-testid="lang-mt-note">${mtNote}</p>` : null}
      <${Toggle} label=${t('显示作弊菜单')} micro="CHEAT MENU" icon="terminal" value=${cheatBall}
                 onChange=${(v) => (v ? setCodeOpen(true) : setCheatBall(false))} />
      <p class="set-hint">${t('在备战阶段显示一个可拖动的悬浮球，用来开启仅对自己生效的作弊开关。默认关闭，开启需要激活码。')}</p>
      ${codeOpen ? html`<div class="set-row" data-testid="cheat-code-row">
        <span class="set-row__label">${t('激活码')}<${MicroLabel}>CODE<//></span>
        <input class="set-input" type="password" inputmode="numeric" autocomplete="off" maxlength="24"
          value=${code} placeholder=${t('输入激活码')} aria-label=${t('激活码')} data-testid="cheat-code"
          onInput=${(e) => setCode(e.currentTarget.value)}
          onKeyDown=${(e) => { if (e.key === 'Enter') submitCode(); }} />
        <${Button} variant="primary" onClick=${submitCode}>${t('确认')}<//>
      </div>` : null}
      ${codeWrong ? html`<p class="set-hint set-hint--warn" data-testid="cheat-code-wrong">${t('激活码不正确。')}</p>` : null}
      <${CosmeticSection} />
      <${UiPluginSection} />
      <${StorageSection} />
      <${DiagSection} />
      <p class="set-hint">${touchUi ? t('触屏操作：点击单位选中（撤退 / 出售）· 长按单位或卡牌查看详情 · 拖动部署后滑动选择朝向') : t('右键查看详情')}</p>
        </section>
      </div>
    </div>
  <//>`;
}

/**
 * The 设置 button of the lobby and the room (GitHub #238 — before it the settings were reachable only from the title
 * screen and a running match): the twin of the 玩法说明 button (ui/guide.js GuideButton), with the settings modal behind it
 * (mounted only while open). The same modal as the title screen's and the match's: nothing in it is match-only.
 * `square`: the gear alone (the lobby's top bar), the name stays title / aria-label — like GuideButton's.
 * @param {{ class?: string, size?: 'sm'|'md'|'lg'|'xl', variant?: string, label?: string, square?: boolean }} props
 */
export function SettingsButton({ class: cls, size = 'sm', variant = 'ghost', label = t('设置'), square = false }) {
  const [open, setOpen] = useState(false);
  // ★ 2026-11-28（用户报「设置菜单位置错位、弹出面板被压成一条」）：弹窗必须走 Portal 挂到 body。
  //
  //   原写法把 `<SettingsModal>` 作为 fragment 的第二个孩子，与 `<Button>` 并列 ⇒ 它成了
  //   调用方 DOM 位置的**直接子节点**。而调用点 lobby.js:1082 是 `<header class="home-top">`，
  //   那是 `display:flex` 且 `position:absolute`：`.modal{position:fixed;inset:0}` 的元素在 flex
  //   容器里仍参与主轴排布，`align-items` 把它压成 header 的高度。
  //   实测（1910×914 视口）：`.settings-veil` 的 getBoundingClientRect().height = **40**（= home-top 高度），
  //   而它的子元素 `.settings-modal` 是 914 ⇒ 内容整体溢出到 y=-411，弹出屏幕外。
  //   决定性对照：把同一节点 `document.body.appendChild(veil)` 后高度立刻变回 **914**，移回去又回到 40。
  //
  //   为什么用 components.js 的 Portal 而不是 ui/portalLite.js：后者是「手写 render 到独立 root」的老实现，
  //   子树拿不到发起方的 ref（boxRef.current 恒 null），Modal 会炸；Portal 底层是 createPortal，ref 正常。
  return html`<${Button} variant=${variant} size=${size} square=${square} class=${cx('settings-btn', cls)} onClick=${() => setOpen(true)}
      title=${t('设置')} aria-label=${t('设置')} data-testid="settings-btn"><${GIcon} name="gear" class="btn__icon" />${square ? null : label}<//>
    ${open ? html`<${SettingsModal} open=${true} onClose=${() => setOpen(false)} />` : null}`;
}