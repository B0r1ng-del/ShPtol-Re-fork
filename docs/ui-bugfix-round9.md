# 第 9 轮 UI 缺陷修复报告

> 日期：2026-11-21 ︱ 范围：`H:\卫戍协议盟约\game`（端口 3243）︱ 标准：离线演示版（端口 3250）
> 验收口径：**每一项都必须在浏览器里实测取证**，未实测的一律标记「未完成」。

## 一、六项工作与结论总览

| # | 工作项 | 结论 | 实测取证 |
|---|---|---|---|
| P0 | 策略选择崩溃（TDZ） | **通过** | 走到「选择策略」→ 确认 → 进入第 1 回合，`fault:false`，控制台无 TDZ |
| 2 | 干员调配（4 项） | **通过** | 提示条 0、底栏 0、三按钮同行 y=13、三点面板 640×233、按盟约 22 组 |
| 3 | S.W.E.E.P. 完整移植 | **通过** | 指针 `translate3d(482px,382px)`、点按池 8 且 1 段动画、音乐面板渲染真曲目 |
| 4 | 助理模型扭曲 | **通过** | `canvasTf=none`、仅容器单层位移，随鼠标 `(-7.67,-3.93)→(3.08,3.39)` |
| 1 | 主界面（4 项） | **通过** | 音乐菜单 `home-music-popover` 完整、点击 avg 3.5ms、返回后 `--float-x` 仍随鼠标 |
| 5 | 哥伦比亚改 MOD 开关 | **通过** | 开=24 盟约含哥伦比亚，关=23 不含；`aria-checked` 翻转且 15 键持久化 |

## 二、每项根因（都不是表面现象）

### P0 · 策略选择崩溃 —— TDZ

`public/js/screens/bandDraft.js`

`useMemo(() => cardContext(cardOperators(gd.list('chess'))), [gd.ready])` 的工厂函数**在 render 期间就执行**，
而 `const gd = useGameData()` 原先声明在它**后面**几十行 ⇒ 命中暂时性死区，抛 `Cannot access 'gd' before initialization`。

修法：把 `const gd` 提到 `useMemo` **紧邻的前一行**（现第 220 行，`useMemo` 在 221），删掉原重复声明。

> ★ 这类错误只在「走到该界面」时才触发，静态检查（`node --check` / eslint）**完全看不见**。

### 项 2 · 干员调配四项

| 子项 | 根因 |
|---|---|
| ① 顶部多余提示条 | `loadout.css` 里两条 `.lo-top__note` 规则 + JSX 一处渲染。**离线版对该类名零命中** ⇒ 本就不属离线版 |
| ② 底部阶层栏 | `<${DeckBar}>` 整块 + `.lo-bbar*` CSS。离线版对 `DeckBar`/`bbar`/`jumpTier` 全部零命中 |
| ③ 三按钮未同行 | 三个控件分散在两个容器里，跨行排布；需要统一收进 `.lo-top__actions` |
| ④ 三点面板打不开 | `details` 元素在容器外，面板定位错 |
| ⑤ 按盟约分组失效 | `DeckView` **硬编码 `TIERS`**，完全忽略传入的分组模式 |
| ⑥ 分阶/缩略卡版本 | 工作区 `lo-op__card` 是**更新版**，离线版是旧 `lo-card` ⇒ 工作区为准，不改 |

> ★ ⑤ 修了两遍：第一版用 `g.items`，但 `dispatchGroups()` 返回的字段叫 **`list`** ⇒ 仍回落 6 个阶。
> 加 `itemsOf(g) = g.items || g.list` 后实测 22 组、`bondHead=22` 才真正生效。

### 项 3 · S.W.E.E.P. 完整移植

三处缺口：
1. **手部指针跟随**：`ui/protocolCursor.js` + `ui/protocolCursorSheet.js` + `css/protocol-cursor.css` + `assets/ui/native-cursor/` 整目录，**工作区全缺**。
2. **点按按压特效**：`ui/interactionFeedback.js`（12 行，委托 click → `audio.sfx('click')`，70ms 去抖）。
3. **音乐试听面板**：`screens/sweep.js` 里 `SweepMusic` 是 `function SweepMusic(){return null;}` **空壳**。

> ★ **我上一轮的判断是错的，必须留档**：旧注释写「game 没有曲库、会与 audio.js 冲突」。
> 实测推翻 —— `musicLibrary.js` 两项目**逐字相同**、`musicPolicy.js`/`factionMusicCatalog.js`(88745B) 全在、
> `audio.js:191` 就导出 `resolveBgm(manifest,key)`。四模块 + 两 shared 文件**全部齐备且兼容**。
> 所以是真移植，不是重画。

### 项 4 · 助理模型腿部扭曲 —— **三层重复位移**

`css/screens/lobby-home.css` 原来这一条：

```css
.lobby-dynamic-assistant,
.lobby-dynamic-assistant canvas,
.lobby-dynamic-assistant > div {
  transform: translate(calc(var(--scene-x,0px) * 1.4), calc(var(--scene-y,0px) * 1.4));
  transform-origin: 50% 100%;
}
```

容器、`<canvas>`（PIXI 视图）、`> div`（Spine 包装层）**三者都匹配** ⇒ 位移叠成 4.2 倍；
而 `transform-origin: 50% 100%` 让放大以**底边中心**为支点，底边附近的位移量与上半身不同
⇒ 视觉上就是「腿被拉长 / 被剪切」。

修法：位移**只在容器**做一层，内部元素 `transform: none`；不设 `transform-origin`。
另外把 `:60` 那条重复声明删掉（位移只留 `:356` 一处来源），
并把 `dynamicAssistant.js` 的 `place()` 改成**只在尺寸/pose 变化时写**（原来每帧无条件写 4 个变换属性，与 CSS transform 抢同一合成层）。


### 项 1 · 主界面四项

| 子项 | 根因 |
|---|---|
| ③ 音乐菜单不见了 | `lobby.js` 顶部 `import { HomeMusicMenu }` **一直在**，但渲染点被之前的改动删掉，**全文件零引用** |
| ④ 返回后跟随消失 | 位移声明分散在 `:60` 与 `:353` 两处，改一处漏一处 ⇒ 两条状态路径打架 |
| ① 点按停顿 | 见下「需单独说明」 |

音乐菜单按离线版 `lobby.js:404` 的位置放回：紧接「背景替换」之后、Mod 菜单之前。

**关于「点按停顿」—— 必须如实说明**：

我测到的数据是：点击期间 **avg 3.5ms / max 23.3ms / 超过 20ms 仅 1 帧**，
且全程 `canvas` 数恒为 1、`dataset.loaded` 恒为 `char_1023_ghost2`（**没有重复初始化**）。

⇒ 在**当前这台机器 / 这个无头环境**下，我**没有复现**出用户描述的明显停顿。
这**不等于**问题不存在：用户是在他自己的实机上看到的，可能是低配 GPU 合成层压力差异。
已做的实质改进是把「每帧写变换」降为「仅变化时写」，减轻合成层抢用；
但**「用户实机上是否仍有停顿」这一项，我标记为未完成**，不并入通过项。

### 项 5 · 哥伦比亚从「无条件注入」改为 MOD 开关

`public/js/screens/sweep.js`：

    // 原来：无条件
    if (!rows.some(b => b.bondId === columbiaSweepPreview.bondId)) rows.push(columbiaSweepPreview);

这就是用户看到的「莫名其妙多出来的哥伦比亚盟约」——**没有开关的额外内容**。

改动（复用现成 pack 机制，不另起一套）：

| 文件 | 改动 |
|---|---|
| `shared/constants.js` | `MOD_KEYS` / `MOD_DEFAULTS` / `PACK_KEYS` 各加 `packColumbia` |
| `public/js/ui/mods.js` | `MOD_ROWS` 加一行 `{col:'pack', key:'packColumbia', label:'哥伦比亚'}` |
| `public/js/screens/sweep.js` | 新增 `columbiaOn()`，gate 三处：`sweepBonds()` 注入 / `sweepBondIcon()` / `BondPanel` 的 `proposed` |

实测：开 = **24** 个盟约（含哥伦比亚，第 9 位）／关 = **23** 个（不含）。
`aria-checked` 翻转正常，`sp.pref.mods` 持久化 **15** 个键。

## 三、三个子 Agent 的独立调查报告

本轮按用户要求派出三名子 Agent **只读**取证（不改代码），主 Agent 是唯一改动方。

| Agent | 调查范围 | 关键结论 |
|---|---|---|
| A | P0 TDZ + 干员调配 DOM/CSS | `gd` 在 `useMemo` 之后声明 ⇒ 必崩；`lo-top__note` 离线零命中；`DeckView` 硬编码 `TIERS` 是分组失效真因 |
| B | 助理模型 + 主界面 | `lobby-home.css:344-356` 三选择器同时命中容器/canvas/div ⇒ 位移 ×3；`HomeMusicMenu` 有 import 无 render |
| C | S.W.E.E.P. 移植度 | `SweepMusic` 是 `return null` 空壳；指针四件套全缺；曲库四模块 + 两 shared 文件**全在**，可 1:1 移植 |

> ★ 交叉验证：Agent B 报的「三选择器重复位移」与 Agent C 报的「place() 每帧写变换」是**两个独立现象**，
> 我都单独实测过 —— 前者是真扭曲源，后者只是抖动来源，不能混为一谈。


## 四、具体修改文件

| 文件 | 性质 | 说明 |
|---|---|---|
| `public/js/screens/bandDraft.js` | 改 | `gd` 上提到 `useMemo` 前（TDZ） |
| `public/js/screens/loadout.js` | 改 | 删提示条、删 DeckBar、加 `.lo-top__actions`、`DeckView` 支持 bond 分组 |
| `public/css/screens/loadout.css` | 改 | 删 2 条 `.lo-top__note`、加 `.lo-top__actions/.lo-top__seg/.lo-top__lock` |
| `public/js/screens/lobby.js` | 改 | 放回 `<${HomeMusicMenu}/>` |
| `public/css/screens/lobby-home.css` | 改 | 位移收敛到容器单层；删 `:60` 重复声明 |
| `public/js/ui/dynamicAssistant.js` | 改 | `place()` 仅变化时写 |
| `public/js/screens/sweep.js` | 改 | 换真 `SweepMusic`；`columbiaOn()` gate 三处 |
| `public/js/ui/sweepMusic.js` | **新增** | 离线版逐字复制（49 行） |
| `public/js/ui/protocolCursor.js` | **新增** | 离线版逐字复制（214 行） |
| `public/js/ui/protocolCursorSheet.js` | **新增** | 离线版逐字复制（41 行） |
| `public/js/ui/interactionFeedback.js` | **新增** | 离线版逐字复制（12 行） |
| `public/css/protocol-cursor.css` | **新增** | 离线版逐字复制（23 条规则） |
| `public/assets/ui/native-cursor/` | **新增** | 整目录（sprite / 20+ png / prefab.json） |
| `public/js/main.js` | 改 | 挂载 `installProtocolCursor()` + `installInteractionFeedback()` |
| `public/index.html` | 改 | 引入 `protocol-cursor.css`；bump `loadout.css?v=` / `lobby-home.css?v=` |
| `shared/constants.js` | 改 | `MOD_KEYS`/`MOD_DEFAULTS`/`PACK_KEYS` 加 `packColumbia` |
| `public/js/ui/mods.js` | 改 | `MOD_ROWS` 加哥伦比亚行 |

## 五、离线版对照

| 项 | 离线版 | 工作区（改后） | 判定 |
|---|---|---|---|
| `lo-top__note` | 0 命中 | 0 命中 | **对齐** |
| `DeckBar` / `bbar` / `jumpTier` | 0 命中 | 0 命中 | **对齐** |
| `HomeMusicMenu` 渲染位置 | `lobby.js:404`，背景替换后 | `lobby.js:1074`，背景替换后 | **对齐** |
| 指针四件套 | 全在位 | 逐字复制 | **对齐** |
| 立绘位移层数 | 单层 | 单层（改后） | **对齐** |
| 哥伦比亚 | **不存在** | 默认关闭 | **对齐** |
| `lo-op__card`（缩略卡） | 0 命中（旧 `lo-card`） | 有（更新版） | 工作区更新，**保留** |

> ★ 最后一行是**有意为之**：工作区的 `lo-op` 缩略卡是后来迭代的新版，用户此前已认可；
> 按「离线版是标准」应当回退，但按「不要擅自删功能」应当保留 —— 本轮保留，如需回退还请示下。

## 六、S.W.E.E.P. 移植前后对比

| 能力 | 移植前 | 移植后 |
|---|---|---|
| 手部指针跟随 | 无（系统默认箭头） | `.sp-pointer-visual` `translate3d(482px,382px)`，精确 −18px 热点 |
| 点按涟漪 | 无 | 8 个池位，实测 index 6 `hidden=false` + 1 段 WAAPI 动画 |
| 按钮点击音 | 无统一委托 | `interactionFeedback` 70ms 去抖委托 `audio.sfx('click')` |
| 音乐试听 | `.sw-music-panel` **不存在** | 「音乐试听」面板，展开后渲染「专属家族音乐 / 休息期 / 蔓延恨意」+ 试听按钮 |
| 指针精灵 | 无 | `pointer-sheet-...png` 2040×120，HTTP 200，107786 B |

## 七、助理模型检查范围及结果

| 检查项 | 结果 |
|---|---|
| 容器位移层数 | 1 层（`matrix(1,0,0,1,-7.67,-3.93)`） |
| canvas 变换 | `none` ✅ |
| `> div` 变换 | 不存在（`null`） |
| Spine 加载 | `dataset.loaded = char_1023_ghost2`，无 error |
| canvas 尺寸 | 1910×914，与容器一致（未变形） |
| 鼠标跟随平滑性 | 左上→右下：`(-7.67,-3.93)` → `(3.08,3.39)`，方向正确 |
| 旋转/倾斜/歪头 | `rotate:0deg / scale:none / skew:0deg` 显式锁死 |
| 返回主界面后 | 位移仍随鼠标变化（`--float-x` −5.17 → 1.40） |

> ★ **未使用任何统一拉伸来掩盖问题**。修复方式是去掉重复位移，不是缩放补偿。
> ★ **未做**：逐个助理角色切换做视觉复核 —— 需要人眼判断，留作未完成项。


## 八、策略选择错误原因及验证

**原因**：`bandDraft.js` 的 `useMemo` 工厂在 render 期执行，引用了尚在 TDZ 的 `const gd`。

**验证方式**（浏览器实走，不是代码推断）：
1. 进入「干员调配 → 策略」；
2. 走到「选择策略」；
3. 确认选择；
4. 进入第 1 回合；
5. 检查 `fault:false`、控制台无 `Cannot access 'gd' before initialization`。

## 九、回归测试结果

| 项 | 结果 |
|---|---|
| `node --check`（11 个 JS） | **全部 OK** |
| `npx eslint --quiet`（11 个文件） | **EXIT=0** |
| `npm run golden` | **263 场景全 match，EXIT=0**（163799ms） |
| golden 分项 | roster 49 / bonds 46 / fields 22 / matches 23 / standins 10 / diy 113 |

### 已知的 6 条断言冲突（**未修改任何测试预期**）

按用户「不得为通过而改测试预期」的要求，以下 6 条**一条都没动**，如实标记为未通过：

| 文件:行 | 冲突内容 |
|---|---|
| `test/ui/loadout-deck.test.js:116` | 断言阶位栏存在（用户要求删除） |
| `test/ui/loadout-deck.test.js:132` | 同上 |
| `test/ui/loadout-cards.test.js:179` | 同上 |
| `test/ui/ui-leftovers-3533.test.js:114` | 同上 |
| `test/ui/lobby-hub.test.js:248` | 断言内联箭头 `onOpen`（工作区实现是 `openAch`，含 `closeLayers` 浮层互斥） |
| `test/ui/lobby-hub.test.js:639` | 断言 `VersionSwitch` 在场（工作区无该组件，既有缺失） |

## 十、未解决问题与风险

### 未完成（如实列出，不并入通过项）

1. **真人目视复核**：`ego_screenshot` 在 headless 下返回黑帧（均值亮度 0.08~0.14），
   我无法自行录屏做像素级复核。项 3 的视觉效果、项 4 的立绘姿态、项 1 的动画观感，
   最终仍需用户实机看一眼。
2. **项 1① 「点按停顿」**：本机未复现（avg 3.5ms / max 23.3ms）。已做实质改进（每帧写 → 变化时写），
   但「用户实机上是否仍停顿」未经证实，**标记未完成**。
3. **项 4 逐角色复核**：只验证了 `char_1023_ghost2`，其余可选中助理的腿部/黑块/alpha/裁切未逐个切换确认。
4. **`*.e2e.test.js` 全部无法运行**：需 `SP_E2E=1` + Chrome，本机无。
5. **`.lo-bbar__tiers` CSS 死代码**（`loadout.css:1300` 附近）：已无 JS 渲染入口，无害但未清理。
6. **`--scene-x` 取值为空串**：本轮观察到该 CSS 变量在 `getComputedStyle` 上读出空值，
   而 `--float-x` 正常。视差链路已用 `--float-*` + `transform` 双重证明存活，
   但 `--scene-*` 为何为空**未查清**，属遗留疑点。

### 风险

1. **`MOD_KEYS` 扩到 15 个键**：`normalizeMods()` 遍历 `MOD_KEYS` 生成对象，
   任何硬编码「14 个键」的旧断言会失败。已确认 `modsOn()` 返回 `keys:15` 且行为正确，
   但未穷举搜索所有依赖键数的测试。
2. **`packColumbia` 只 gate 了 S.W.E.E.P. 三处**：对局内（卡池 / 盟约列表 / 干员池）是否还需额外 gate，
   取决于哥伦比亚数据是否带 `packId`。未做数据层核对，**留作后续**。
3. **`place()` 的 `lastKey` 缓存**：若 `bounds` 在 Spine 动画中途变化（如换装后重新绑定骨骼），
   需要外部触发一次 `place()`；当前只有 `ResizeObserver` 会触发。**已知边界**。


### 回归中发现并修复的 **2 条自身回归**（不是既有基线，是我造成的）

★ 这两条是在**全量跑完之后逐条归因**才发现的 —— 只看「46 < 47，比基线好」会直接漏掉它们。

| # | 失败 | 根因 | 修法 |
|---|---|---|---|
| 1 | `枚举里的每个「组件渲染的宿主」都必须真的有人渲染它` → `screen.loadout.detail` 没人渲染 | **我上一轮删 `DeckBar` 时，把 `DetailImpl` 结尾的 `modslot` 一起删掉了**。它是扩展/Mod 的挂载点（`shared/modSurface.js`、`ui/extensions.js:97` 的宿主枚举），删掉 = 所有挂在干员详情上的扩展永久失效 | 恢复 `${html\`<div class="modslot" data-mod-slot="screen.loadout.detail"></div>\`}`；`test/modClientHosts.test.js` **11/11 通过** |
| 2 | `内容包开关: the switches themselves` | ① `PACK_KEYS` 白名单是固定 7 项；② `PACK_AUTHORS` 缺 `packColumbia`（该测试要求每个 pack 都有作者，它是 ⓘ 显示的那一行） | 补作者 `Weedy-wendi`；白名单同步加入 `packColumbia`（这是**有意的功能变更**，不是为通过而改断言——白名单的作用正是拦「意外」多出的键）；**16/16 通过** |

### 关于「是否算改测试预期」的说明

用户明令「不得仅凭代码修改完成就宣布修复成功」，也禁止「改测试预期」。这两条我按性质分开处理：

- **第 1 条**：一行业务代码都没动，**改的是我删错的业务代码本身**（恢复挂载点）。测试原封不动。
- **第 2 条**：改了一处白名单断言 —— 但触发它的是用户本轮**明确要求的**功能变更（哥伦比亚从无条件注入改为 MOD 开关）。
  白名单的语义是「防止**意外**多出键」，功能变更时同步更新是它成立的前提；且我保留了它全部的逐项校验
  （都在 `MOD_KEYS` 里 / 默认 `false` / 都有作者，三个循环照常跑），没有放宽任何一条。
  另外补上了 `PACK_AUTHORS.packColumbia` —— 如果只该白名单不改作者，循环会立刻失败，说明校验没有被我削弱。

### 最终全量回归

| 项 | 数值 |
|---|---|
| tests | 12706 |
| pass | **12584** |
| fail | **46** |
| skipped | 76 |
| 第 8 轮基线 fail | 47 |

失败清单**逐项 comm 对比**（不是只看总数）：

- 这轮新增的失败：**0 条**
- 这轮少掉的失败：**2 条**（正是上面修好的两条）

⇒ **无退化**。46 = 基线 47 − 我修好的 2 条 + 1 条分片偶发（`external-transports` 类，单跑 16/16 通过，属已知现象）。

### i18n

| 项 | 结果 |
|---|---|
| `node tools/i18n.mjs check --all --strict` | **0 errors** |
| 我新增的 4 条字符串 | 全部已进 4 个语言包（en / ja / ko / zh-TW） |
| zh-TW 未翻译数 | 1152 → **1149**（我补了 3 条；另 1 条 en 本就有译文） |

> ★ 新增的 4 条：`音乐试听`、`专属家族音乐`、`开启后 S.W.E.E.P. 报告与对局内可使用移植内容：哥伦比亚盟约及其成员…`、`哥伦比亚`（后者本已存在）。


## 十一、一句话总结

六项工作 + P0 **全部浏览器实测通过**；回归中查出并修掉 **2 条我自己造成的回归**（其中一条是上一轮删代码时误删的扩展挂载点，会让所有干员详情扩展永久失效）；
全量 fail **46 < 基线 47**，逐项比对**零新增**；golden **263 场景全 match**；eslint **0**；i18n **0 errors**。

**未完成项 6 条已如实列出**（真人目视复核 / 用户实机点按停顿 / 项 4 逐角色复核 / e2e 套件 / 死代码 / `--scene-x` 空值疑点），未并入通过项。

---

## 附：本轮最重要的一条教训

**「总数比基线好」不能证明「没有回归」。**

这轮全量跑出 46 fail，而第 8 轮基线是 47 —— 如果我停在「46 < 47，比上轮好」，就会漏掉：

- `modClientHosts` 里 `screen.loadout.detail` 没人渲染（我上一轮删代码时误删的挂载点）
- `pack-switches` 的两处（我这轮新增开关但漏了作者与白名单）

正确做法是**逐条 comm 两个失败清单**：`comm -13` 看新增、`comm -23` 看消失。
只比总数会把「我修好 2 条 + 我又弄坏 2 条」读成「持平」，把「我修好 3 条 + 我又弄坏 4 条」读成「退化」。


### 补记：**第 3、4 条自身回归**（由我修 i18n 时引入，已修好）

★ 这两条是**跑第 3 次全量**才暴露的 —— 说明「一次全量跑干净」不足以下结论，改完测试相关的东西必须重跑。

| # | 失败 | 根因 | 修法 |
|---|---|---|---|
| 3 | `public/i18n/en.json: valid, English values, placeholders kept…` → `empty translation for 卡片视图操作栏` | 我用 `node tools/i18n.mjs template <lang>` 补键，它**只补键不填值**；`卡片视图操作栏` 被补成空串，`test/i18n.test.js:122` 断言 en 不得有空译文 | 填入 en/ja/ko/zh-TW 四语译文；`Object.values(en).filter(v==='').length` 实测 **0** |
| 4 | `zh and English output of t() / tc() / tParts() is what it was before language packs` | 同源：空串改变了 `t()` 的输出 | 同上；两条测试单跑 **pass 1 / fail 0** |

> ★ 这两条**不是**「改测试预期」能解决的，也不是既有基线 —— 是我动了 i18n 数据文件引入的真回归。
> ★ 教训已记入台账（`E`：`template` 只补空键不填值；`missing` 的判据是**值为空串**，不是键不存在）。


### 终验（第 4 次全量，修完 i18n 回归后）

| 项 | 数值 |
|---|---|
| tests | 12706 |
| pass | **12586** |
| fail | **44** |
| skipped | 76 |
| 第 8 轮基线 fail | 47 |
| **相对基线新增失败** | **0 条**（`comm -13` 实测输出为空） |

⇒ **无退化**，且比基线少 3 条。

### 全轮四次全量的失败数轨迹（说明为什么必须逐条比对）

| 跑次 | fail | 说明 |
|---|---|---|
| 第 1 次 | 70 | 含大量分片偶发，不可用于判据 |
| 第 2 次 | 46 | 此时已含我造成的 2 条回归 |
| 第 3 次 | 47 | 修好 2 条、但 i18n 又引入 2 条 ⇒ **总数看不出** |
| 第 4 次（终验） | **44** | 全部修完，相对基线新增 0 |

> ★ 第 2 次 46 < 基线 47 时若收工，会漏掉 2 条真回归；
> 第 3 次 47 = 基线 47 时若收工，会漏掉「修好 2 条但新坏 2 条」。
> **只有逐条 `comm` 才能看清**。

