# 设置系统双版本合并对照表

> 生成依据：逐行读取两版 `public/js/ui/settings.js`、`ui/gameLogic/settings.js`、`ui/gameLogic/shortcuts.js`、
> `render/board3d/load.js` 与全部 import 链。**不是看截图**。
> 项目：demo = `卫戍协议盟约-离线演示版`，game = `卫戍协议盟约/game`。

## 0. 结论先行

| 判定 | 结论 |
|---|---|
| 能否 1:1 复刻 demo 设置界面 | **能**。上一轮白屏是「整文件覆盖」导致，可逐区块剥离解决 |
| 双方功能能否合并 | **能**。19 项共有功能的辅助组件两版同名同构，可直接复用 |
| 有无真正无法移植的功能 | 目前未发现；4 项 demo 独有里 2 项需连带底层链路，属工作量问题不是可行性问题 |

## 1. 架构差异（不是样式差异）

| | demo | game |
|---|---|---|
| 外壳 | **4 tab 单页**：`SETTINGS_TABS = [['game','游戏','gear'],['sound','声音','mic'],['controls','操作','key'],['other','其他','dots']]`（`settings.js:524`） | **无 tab**：所有 section 纵向堆在一个滚动区（`settings.js:505`） |
| 布局 | `.settings-toolbar` + `.settings-shell`（左 `.settings-tabs` 竖排 tablist + 右 `.settings-content`） | 直接 `.modal__body` 顺序堆放 |
| 面板 | `#settings-panel-{game,sound,controls,other}`，`role="tabpanel"`，非当前面板 `hidden` | 无 |
| 键盘 | `tabKeys()` 支持 ArrowUp/Down/Home/End 切换 tab | 无 |
| 窗口签名 | `SettingsModal({ open, onClose, onKickVote = null })` | `SettingsModal({ open, onClose })` |

## 2. demo 独有功能（4 项，必须移植并实现真功能）

| # | 选项 | demo 底层实现 | game 现状 | 移植难度 | 结论 |
|---|---|---|---|---|---|
| D1 | **主界面 UI 缩放** `homeUiScale` | `applyHomeUiScale()` → `documentElement.style.setProperty('--home-ui-scale', v/100)`；范围常量 `HOME_UI_SCALE_RANGE`、校验 `sanitizeHomeUiScale`（`gameLogic/settings.js`） | **game 的 CSS 已在消费**（`settings-notices.css` 6 处），但**无任何 JS 写入变量** ⇒ 功能等于死的 | 低 | **移植**：补常量 + 校验 + `applyHomeUiScale` + 订阅 |
| D2 | **战场亮度** `brightness` | `render/board3d/load.js:303-464` 整段 `--- fork: scene-brightness ---`：`SCENE_BRIGHTNESS_DEFAULT` / `normaliseBrightness` / `setPlayerBrightness` / `currentBrightness` / `sceneBrightness` / `onBrightnessChange` / 材质 `uBrightness` uniform；范围 `BRIGHTNESS_RANGE`、步长 `BRIGHTNESS_STEP=0.1` | **完全没有**（`load.js` 395 行 vs demo 530 行，0 处 brightness 符号） | 中高 | **移植**：需连带 render 材质链路 |
| D3 | 高攻速特效精简 `highAttackFx` | `render/vfx/highAttackFxBudget.js` + `highAttackFxController.js` + `gameLogic/settings.js` 三处消费 | **两个源文件均不存在**（game `render/vfx/` 22 个文件，demo 46 个） | 中 | **移植**：拷 2 个文件 + settings 字段 |
| D4 | 战斗主题 | 动态 import `./regulationBattleThemePicker20261110.js`（demo 独有） | **文件不存在**；连带依赖 `render/vfx/regulation*.js` 那批（game 也缺） | 高 | **待确认**：它绑定 demo 的 regulation 特效体系，移植等于连带一批 vfx 文件 |

> D1/D2 已确认是「game 侧完全没有实现」，不是「实现但没接线」。
> D3/D4 已确认源文件在 game 中不存在 —— 按用户要求，这属于**必须移植**而非跳过；
> 但 D4 的依赖链深度需要单独评估（可能牵出一整批 regulation vfx）。

### D1 附带风险（必须一并解决）

`--home-ui-scale` 一旦真正被写入，`.home-top{scale:var(--home-ui-scale)}` 会让 header 重新成为
`position:fixed` 后代的**包含块**；而 `SettingsButton` 把 `<SettingsModal>` 渲染在按钮内部（`settings.js:643`），
`.modal` 就落在 header 里 ⇒ `inset:0` 只铺满顶栏那 51px ⇒ **遮罩盖不住助理与右侧 UI**（用户已实拍复现）。

当前我用「兜底值 `1` → `none`」临时压住了，但 D1 一启用就会复发。
**根治方案（二选一，需拍板）**：
- A. 让 `Modal` 真正挂到 `body`（demo 用 `createPortal`；game 的 `portalLite` 因副作用顺序问题报过 `querySelector` null，需修）
- B. 把 `scale` 从 `.home-top` 移到内层包裹元素（`.home-top__inner`），header 本身不再有 scale ⇒ 不产生包含块

## 3. game 独有功能（必须保留，按 demo UI 重做）

| # | 选项 | game 底层实现 | 归位到 |
|---|---|---|---|
| G1 | **盟约效果剩余时间** `bondTimers` | `screens/game.js:1669` + `ui/bondTimers.js` + `shared/bondTimers.js` | 游戏面板 |
| G2 | **显示作弊菜单** `cheat` | `ui/cheats.js` `setCheatBall` / `useCheatBall` / `setCheatBallPos` | 其他面板 |
| G3 | 全屏时保持屏幕常亮 | game 独有 | 游戏面板 |
| G4 | 帧率上限 | game 独有 | 游戏面板 |
| G5 | 激活码 | game 独有 | 其他面板 |
| G6 | 工坊外观 | game 独有（`content.js` 体系） | 其他面板 |

## 4. 双方共有功能（19 项，统一到 demo UI）

| 选项 | demo 字段 | game 字段 | 一致性 |
|---|---|---|---|
| 画面质量 | `quality` | `quality` | ✅ 同名 |
| 文字大小 | `textSize` | `textSize` | ✅ |
| 显示伤害数字 | `damageNumbers` | `damageNumbers` | ✅ |
| 官方伤害数字 | `officialDamageNumbers` | `officialDamageNumbers` | ✅ |
| 显示弹药与能量数量 | `ammoEnergyCount` | `ammoEnergyCount` | ✅ |
| 作战统计 | `combatMetrics` | `combatMetrics` | ✅ |
| 部署时收起商店 | `prepDeployFold` | `prepDeployFold` | ✅ |
| 背景音乐 | `bgm` | `bgm` | ✅ |
| 干员语音 | `voice` | `voice` | ✅ |
| 音效 | `sfx` | `sfx` | ✅ |
| 静音 | `muted` | `muted` | ✅ |
| 配音语言 | UI 文案「配音语言」 | UI 文案「**语音语言**」 | ⚠️ **文案不同需统一**，字段同为 `voiceLang` |
| 优先本土配音 | `voiceNative` | `voiceNative` | ✅ |
| 显示其他玩家的皮肤 | `skins` | `skins` | ✅ |
| 附上本场战斗 | 诊断开关 | 诊断开关 | ✅ |
| 快捷键 | `keys` | `keys` | ⚠️ **条目集不同**，见 §5 |
| 问题反馈 | `DiagSection` | `DiagSection` | ✅ 组件同名 |
| 外观插件 / 界面插件 | `CosmeticSection` / `UiPluginSection` | 同名 | ✅ |
| 素材存储 | `StorageSection` | `StorageSection` | ✅ |
| 官方特效 | `officialFx` | `officialFx` | ✅ |
| 语言 | `LangToggle` | `LangToggle` | ✅ |

**可复用组件（两版同名同构，直接拿 game 的用）**：
`Toggle` / `Slider` / `HotkeySection` / `DiagSection` / `CosmeticSection` / `UiPluginSection` / `StorageSection` / `ScreenFitSection`。

## 5. 底层模块差距（关键约束）

| 模块 | demo | game | 差距 |
|---|---|---|---|
| `ui/gameLogic/settings.js` | 103 行 | 100 行 | demo 多 `HOME_UI_SCALE_RANGE` / `sanitizeHomeUiScale` / `BRIGHTNESS_RANGE` / `HOTKEY_SLOTS` / `primaryHotkey` / `clearHotkey` |
| `ui/gameLogic/shortcuts.js` | **374 行** | **227 行** | demo 有槽位分组、主/副键、清除键；game 只有单键绑定 |
| `render/board3d/load.js` | 530 行 | 395 行 | demo 多整段 scene-brightness fork |

⇒ 「快捷键」若要对齐 demo，**需连带移植 shortcuts 体系**，并保证 game 对局快捷键绑定不被破坏。

## 6. 上一轮白屏的真实根因（不是「无法移植」）

demo `settings.js` 顶部 import 两个 game **不存在**的模块：

- `import { requestCacheClear } from './cacheClearConfirm.js'` — 文件不存在
- `import { ResourceDownloads } from './resourceDownloads.js'` — 文件不存在，且它依赖 `ui/gameLogic/resourceDownloads.js`（也不存在）

这两个属「本地资源包」子系统（分批下载 / 校验 / 离线缓存），game 没有该子系统。
**整文件覆盖 ⇒ import 解析失败 ⇒ 整个模块不执行 ⇒ 白屏**（报错 `Cannot find module ... gameLogic/resourceDownloads.js`）。

**正解：逐区块剥离。** 把这两个 import 与引用它们的区块单独处理（剔除或用 game 已有存储设置等价实现），
其余代码照常移植。我上一轮「整页回滚」是判断失误。

## 7. 实施顺序（建议）

1. **地基**：先解决 §2-D1 的包含块问题（方案 A 或 B），否则 UI 缩放一启用遮罩就坏。
2. **外壳**：按 demo 的 `settings-toolbar` + `settings-shell` + 4 tab 重写 `SettingsModal`，复用 game 现有辅助组件。
3. **归位**：19 项共有 + 6 项 game 独有按语义分到 4 个面板，统一「配音语言」文案，消除重复项。
4. **补真功能**：D1 `homeUiScale`（最易，回报最大）→ D2 `brightness`（连带 render 链路）→ D3/D4 核验后定。
5. **剥离**：`resourceDownloads` / `cacheClearConfirm` 两个缺失模块，逐区块处理。
6. **验收**：逐项点一遍、改一个值、刷新页面看是否保持、确认无空按钮。

## 8. 待用户拍板的两个决策

| 编号 | 决策 | 选项 |
|---|---|---|
| Q1 | 遮罩包含块根治方案 | **A** = Modal 挂 body（需修 portalLite）；**B** = 把 scale 移到 `.home-top__inner` |
| Q2 | 快捷键是否完整对齐 demo | **是** = 连带移植 374 行 shortcuts 体系；**否** = 保留 game 227 行体系，仅 UI 换成 demo 样式 |