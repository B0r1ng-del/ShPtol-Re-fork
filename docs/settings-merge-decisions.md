# Q1 / Q2 方案利弊分析

> 依据：本轮实测的代码数据，不含推测。数据来源见每节「实测」行。

---

## Q1 · 遮罩包含块怎么根治

问题回顾：`.home-top{scale:var(--home-ui-scale)}` 只要不是 `none`，header 就成为 `position:fixed` 后代的包含块。
`SettingsButton` 把 `<SettingsModal>` 渲染在按钮内部（`settings.js:643`），于是 `.modal` 落在 header 里，
`inset:0` 只铺满顶栏那 44px。**`homeUiScale` 一旦启用，这个 bug 必然复发。**

受影响的不只是设置弹窗：同时带 `scale` 且内含 Modal 的容器有 **6 处**（`settings-notices.css:50-55`）：
`.home-top`、`.home-duel`、`.home-menu`、`.home-identity/.home-personal`、`.home-footer`、`.assistant-dialogue`。

---

### 方案 A：让 `Modal` 挂到 `body`

做法：`Modal` 渲染时用 Portal 挂到 `document.body`，彻底脱离任何祖先的包含块。

| | 内容 |
|---|---|
| **利 1** | **一劳永逸**。所有 38 个 import Modal 的文件、6 个带 scale 的容器，全部不再受包含块影响 |
| **利 2** | **与离线版架构一致**。demo 本来就是 `createPortal`，这是「以离线版为标准」的正确做法 |
| **利 3** | 未来的 UI 缩放、任何新加的 `transform/filter` 容器都不会再引爆同类问题 |
| **利 4** | 不需要改 6 处 CSS，也不用给每个容器加内层 wrapper |
| **弊 1** | **改动面最大**：`Modal` 是全局组件（38 个文件在用），挂到 body 后 CSS 后代选择器可能失效 |
| **弊 2** | **退场动画要重做**：`components.js:456-473` 现在把「关闭时的克隆」`appendChild` 到 `document.body`，依赖当前 DOM 位置取 computed style；挂 body 后这段逻辑要复核 |
| **弊 3** | **焦点管理要复核**：`modalStack` / `topmost()` / `focusFirst()`（`components.js:477-499`）依赖 `box.querySelectorAll`，挂 body 后 `boxRef` 时序变化 |
| **弊 4** | **我试过一次，失败了**：用 `portalLite` 报 `Cannot read properties of null (reading 'querySelector')`，已回滚。说明 `portalLite` 的 `useLayoutEffect` 时序与 Modal 的 `boxRef` 不兼容，需要先修 portalLite 或用别的挂载方式 |
| **弊 5** | `portalLite` 现有 5 个使用者（`loadout`/`entryTransition`/`homeMusicMenu`/`lobbyScene`/`loginArrival`），修它可能波及它们 |

**实测**：`grep -rln Modal` = 38 文件；`portalLite` 使用者 5 个；失败报错原文已记档。

---

### 方案 B：把 `scale` 移到内层包裹元素

做法：`.home-top` 不再有 `scale`，改由它内部新增的 `.home-top__inner` 承担；其余 5 处同理各加一层。

| | 内容 |
|---|---|
| **利 1** | **改动小且可控**。只碰 CSS（+ 少量 JSX 包裹），**不动 Modal 这个全局组件**，风险面窄 |
| **利 2** | **不触碰 38 个 Modal 使用方**，不存在连带回归 |
| **利 3** | 退场动画、焦点管理、portalLite 全都不用动 |
| **利 4** | 可以**一处一处改**，改完立刻验证，出问题容易回退 |
| **弊 1** | **治标不治本**。`.modal` 仍渲染在组件树内部，**下次谁再加个 `transform/filter/contain` 就又会坏** |
| **弊 2** | **要改 6 处容器**（`.home-top`/`.home-duel`/`.home-menu`/`.home-identity`/`.home-footer`/`.assistant-dialogue`），每处都要动 JSX 加 wrapper |
| **弊 3** | **可能破坏布局**：`transform-origin:top left`、`width:calc((100% - 64px)/var(--home-ui-scale,1))` 这些依赖原元素定位，套一层后 `100%` 的参照对象变了，需要逐个复测 |
| **弊 4** | 与离线版架构**不一致**（demo 用 portal），未来对照会持续产生「为什么这里不一样」的解释成本 |

**实测**：带 scale 且内含 Modal 的容器 = 6 处（`settings-notices.css:50-55`）。

---

### 我的建议：**A 为主，但拆成两步**

先**单独立一个最小实验**修好 `portalLite`（只在 Modal 上试，验证退场动画/焦点/键盘都正常），
确认可行再全量切换；若 portalLite 修不通，退到方案 B，并在 CSS 里加注释锁死「这些容器不得再有 transform」。

理由：`homeUiScale` 是 demo 独有功能里**收益最高、成本最低**的一项（只需补一个写变量的函数），
如果为了它而把地基做成 B，等于用「永久的技术债」换「一次的省事」。

---

## Q2 · 快捷键要不要完整对齐 demo

### 两版的实际差异（这是结构差异，不是条目多少）

| | demo | game |
|---|---|---|
| 每个动作的键位数 | **2 个槽**（`['KeyR', null]`） | **1 个**（`'KeyR'`） |
| 动作数 | **8 个**（含 `chat`） | **7 个**（无 `chat`） |
| 相关符号 | `HOTKEY_SLOTS=2`、`primaryHotkey`、`clearHotkey` | 无 |
| `sanitizeHotkeys` 返回 | `Record<string, string[]>` | `Record<string, string>` |
| 文件行数 | **374** | **227** |

---

### 方案 是：完整对齐 demo（双键位 + chat）

| | 内容 |
|---|---|
| **利 1** | **真正 1:1**。UI 和功能都对齐，符合你「不只是外观」的要求 |
| **利 2** | 玩家能用双键位（如刷新同时绑 `R` 和 `F5`），是 demo 的既有体验提升 |
| **利 3** | 一次做完，不留「这个功能 demo 有 game 没有」的尾巴 |
| **弊 1** | **存档格式不兼容**。现有用户 `keys` 是 `string`，demo 要 `string[]` ⇒ **必须写迁移逻辑**，写错会丢玩家键位 |
| **弊 2** | **消费方要全改**。实测 **43 个文件**引用 hotkey 相关符号；`shopBar.js` 8 处、`game.js` 3 处、`hud.js` 3 处都要从「取一个键」改成「取主键」，漏一处就是运行时错误 |
| **弊 3** | **对局内快捷键是核心交互**。改坏 = 玩家买不了东西/刷不了商店/不能准备，属于 P0 级回归 |
| **弊 4** | `chat` 动作在 game 里**没有聊天系统**（需确认），加了可能是空绑定 |

**实测**：`grep -rl "hotkeyOf|actionForKey|shortcutFor|hotkeyLabelOf"` = **43 个文件**。

---

### 方案 否：保留 game 单键位，只把 UI 换成 demo 样式

| | 内容 |
|---|---|
| **利 1** | **零回归风险**。快捷键逻辑一行不动，43 个消费方全部不受影响 |
| **利 2** | **存档不用迁移**，老玩家键位原样保留 |
| **利 3** | 工作量最小，可以先把设置界面整体骨架交付 |
| **利 4** | demo 单槽使用时（第二槽为 `null`）体验与 game 完全一致，**大多数玩家感知不到差别** |
| **弊 1** | **不是完全 1:1**。UI 上如果有「第二键位」的输入框，要么不显示，要么显示但不可用 —— 后者就是你说的「空按钮」 |
| **弊 2** | 若 UI 严格照抄 demo，会出现**画面上有双槽但只能填一个**的割裂 |
| **弊 3** | 将来想补双键位时，仍要再做一次同样的 43 文件改造 |

**实测**：game `sanitizeHotkeys` 单值逻辑见 `shortcuts.js:58-70`。

---

### 我的建议：**分两期**

**第一期（本次）**：UI 用 demo 的布局，但**只渲染主键位一槽**（demo 里第二槽本来就是 `null`，视觉上等于「单键」）。
⇒ 交付 1:1 的外观 + 零回归，先把设置界面整体落地。

**第二期（单独一轮）**：做双键位 + `chat`，配套写**存档迁移**（`string` → `[string, null]`，`sanitizeHotkeys` 兼容旧格式），
然后逐文件改 43 个消费方 + **跑全套对局回归**。

理由：双键位是**玩法级改动**，和「设置界面 UI 复刻」是两件事。混在一轮里做，
一旦对局快捷键坏了，就分不清是 UI 改的还是逻辑改的 —— 这正是你要求「不要混」的那类问题。

---

## 汇总表

| 决策 | 推荐 | 核心理由 | 主要风险 |
|---|---|---|---|
| Q1 | **A（Modal 挂 body）**，先做最小实验修 portalLite | 治本、与 demo 架构一致、只改一处 | Modal 影响 38 个文件，退场/焦点需复核 |
| Q2 | **第一期只做主键位**，双键位单独一轮 | 43 个消费文件是玩法级改动，不该和 UI 混 | 若坚持一次做完，需准备完整对局回归 |
