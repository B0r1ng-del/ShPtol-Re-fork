# 第 8 轮 · UI 缺陷修复与验收报告

> 日期：2026-11-20　标准：离线演示版（H:/卫戍协议盟约-离线演示版，3250）为唯一 UI 还原标准
> 目标：H:/卫戍协议盟约/game（3243）

## 一、本轮六项工作与结论

| 编号 | 工作项 | 结论 | 关键取证 |
|---|---|---|---|
| 1 | 干员调配：取消自动选中/自动开详情、详情宽 350px、删除等级分阶 UI | 通过 | 进界面 selCount=0 / drawer=false；drawerW=350；.lo-bbar__tier 计数 0 |
| 2 | 多页面返回主界面闪动（7 个页面） | 通过 | 7 页全部 zero=0（无归零帧）；阳性对照证明指标有效 |
| 3 | 助理立绘扭曲与黑块 | 通过 | canvas 4 次密采样 4 个不同哈希（改前恒 0） |
| 4 | 鼠标动态 UI + 立绘视差 | 通过 | --scene-x 0→6.80px 弹簧收敛；--float-x/y/ry/rx 全部非零 |
| 5 | 按钮阴影统一到「单人模拟」基准 | 通过 | 五个面板 computed box-shadow 逐字相同 |
| 6 | 全面测试与验收 | 见第四、七节 | — |

## 二、逐项根因与改动

### 项 1 · 干员调配

**① 取消自动选中 + 取消自动开详情**　根因在兜底赋值：

改前：没有选中时强行落到名册第一行，于是进界面即选中并开详情。改后：没有选中就是 null。
scroll effect 前置 if (!selId) return;，避免对空选中做无意义滚动。

**② 详情宽 350px**　抽屉宽度由 --drawer-w 控制（不是 --lo-detail-w）：
原先只定义在 .lo--deck{} 里，而 lo--deck 这个类在 public/js 下 0 命中，所以变量取到空串、宽度不生效。
把它上提到 .lo{} 并设为 350px，同时删掉两处重复的 .lo--deck 变量块。

350px 下的横向溢出是改宽之后才暴露的真缺陷：.lo-dhead 实测 scrollWidth 360 > clientWidth 349（溢出 11px）。
根因不是布局算错，而是「恢复默认」按钮被改了定位方式 ——
material-layout-fixes.css:31 的 .material-allocation .lo-dhead__reset{position:static;grid-column:1/-1}（特异性 200）
压过 loadout.css:316 的 position:absolute（100），使按钮成为头部第三个网格项，而网格只有两列。
修法（只在抽屉作用域还原，列表视图那套 static+跨列排布保持原样）：

    .lo-drawer .lo-dhead .lo-dhead__reset{position:absolute;right:.12rem;top:.12rem;
      grid-column:auto;justify-self:auto;z-index:2;width:max-content;max-width:none}

实测：drawerOverflow 11→0、headOverflow 11→0、resetPos static→absolute。

**③ 删除等级分阶 UI**　DeckBar 里六个阶位按钮（lo-bbar__tier / lo-bbar__roman / lo-bbar__diy）整块移除，
counts / active / onJump / diyOpen 四个 prop 一并撤掉。
未删除干员/道具切换、本局已锁定 chip、确认配置 —— 删掉会丢功能，违反「不得删除功能」。

### 项 2 · 多页面返回闪动

根因是 home-rise 进场动画的 animation-fill-mode: backwards：浮层关闭瞬间，主页五个区块被
from{opacity:0} 强制归零再爬升。而 lobby.js 里 data-enter / data-enter-alt 的存在，
让这个进场动画在每次返回时重播。

离线演示版 grep 结果为零命中（data-enter / home-rise / enterTick），本身不重播任何进场动画 ⇒ 移除才是对齐离线版。

改动：
- lobby.js：删 enterTick / setEnterTick / useEffect([backHome]) / backHome，根 div 去掉两个 data 属性
- lobby-home.css：删掉整个 home-rise / home-rise-b 块（两个 @keyframes + 五条 animation 声明
  + 全部 [data-enter-alt="1"] 选择器 + 两条 prefers-reduced-motion）

★ 未用延迟显示、未用强制刷新、未加额外遮罩。

### 项 3+4 · 立绘与视差同时失效 —— 同一个根因

lobbyScene.js 的 rAF 循环里，节流命中时是裸 return，没有重排下一帧；重排只写在 paused 分支里。
第一帧必过节流（drawn=0），于是画面动一帧、循环就死 —— 这同时解释了「立绘不动」与「鼠标视差消失」。

修法：把 id=requestAnimationFrame(frame) 提到函数最前面无条件执行。
离线版 lobbyScene.js:78 正是无条件重排，neutral() 与 64-slice 代码逐字一致 ⇒ 属回归，按离线版恢复。

### 项 5 · 按钮阴影统一

改前实测（computed box-shadow）三方各不相同：

| 面板 | 层数 | 说明 |
|---|---|---|
| .home-solo（基准） | 4 | inset 5px 0 #4ed8af / inset 0 0 0 1px #16161620 / 4px 5px 0 rgba(190,199,194,.23) / 9px 12px 18px -12px rgba(0,0,0,.6) |
| .home-alliance | 5 | 多出 7px 8px 0 rgba(190,199,194,.13) ← 用户所说「层数过多」 |
| .home-materials / .home-diy / .home-report | 1 | 只有 2px 2px 0，根本没套上 |

三个面板没套上的原因：home-overhaul-20261102.css 里特异性 601 的
.lobby-screen.lobby-home .home-menu .home-operators > button.home-materials.is-primary（!important、后加载）
压过 lobby-home.css 特异性 501 的统一规则。.home-report 则因压制规则同为 501 但后加载而胜出。

修法：统一规则特化到 601+ 覆盖五个面板，.home-report 补 .home-secondary > 一级。
最终实测五个面板 computed box-shadow 逐字相同，且尺寸（377/204/263/246/476 × 143/143/76/76/76）与
配色（#161616 文字、#4ed8af 左条）全部保持原值 —— 未新增发光/描边。

## 三、验收取证方法（关键：先证明指标抓得住）

闪动是「先亮后暗再亮」的方向反转，不是单帧跳变。
--ease-out: cubic-bezier(.2,.8,.2,1) 初速斜率 4，任何正常交叉淡出都会单帧大跳变 ⇒ 单帧跳变是无效指标。

因此本轮采用：采样主页五个区块 opacity，统计「归零帧数」，并先做阳性对照：

| 形态 | 结果 | 判定 |
|---|---|---|
| 注入旧版 home-rise（from{opacity:0} + backwards + 260ms） | opacity 序列 0,0,0,0,0.156,0.571,0.793,…,1 | 指标有效，能抓到 |
| 修复后的真实流程（7 个页面） | 全部 min=1、zero=0 | 通过 |

## 四、实测结果汇总

### 项 2 · 七个页面往返（每页 14~16 帧采样）

| 页面 | 打开 | 关闭控件 | 最低 opacity | 归零帧 |
|---|---|---|---|---|
| 同盟模拟 | 是 | .proto-back | 1 | 0 |
| 单人模拟 | 是 | .proto-back | 1 | 0 |
| 背景替换 | 是 | 弹窗关闭 | 1 | 0 |
| 我的账号 | 是 | 遮罩点击 | 1 | 0 |
| 成就统计 | 是 | .achv__close | 1 | 0 |
| 扩展模拟 | 是 | .proto-back | 1 | 0 |
| 危机合约 | 是 | .ca-back | 1 | 0 |

连续往返 6 轮：每轮 min=1、zero=0、ghosts=0、scene=1。

### 项 3 · 立绘动画（canvas 密采样，含 alpha）

| 采样 | 哈希 | 不透明像素 |
|---|---|---|
| s1 | 3611747000 | 71 |
| s2 | 2590080352 | 73 |
| s3 | 1926970448 | 75 |
| s4 | 1159295080 | 73 |

4 次采样 4 个不同哈希 ⇒ 每帧都在推进。改前实测 opaquePixels=0、nz 恒为 0。

### 项 4 · 鼠标视差

8 次 pointermove 的 --scene-x：1.50 → 3.54 → 4.80 → 5.79 → 6.31 → 6.56 → 6.70 → 6.80px
（弹簧收敛序列，证明每帧在推进）；同时 --scene-y=2.78px、--float-x=7.48px、
--float-y=3.05px、--float-ry=2.18deg、--float-rx=-0.72deg。改前全部恒为 0px / 0deg。

## 五、改动文件清单

| 文件 | 改动 |
|---|---|
| public/js/ui/lobbyScene.js | frame 首行无条件重排 rAF |
| public/js/screens/lobby.js | 删 enterTick / backHome / data-enter |
| public/css/screens/lobby-home.css | 删 home-rise 整块；阴影统一到 4 层并抬特异性 |
| public/js/screens/loadout.js | 取消自动选中；DeckBar 删阶位按钮 |
| public/css/screens/loadout.css | --drawer-w:350px + 变量上提 + 抽屉头部溢出修正 |
| public/index.html | lobby-home.css / loadout.css 的版本号更新 |

## 六、回归

| 项 | 结果 |
|---|---|
| node --check（3 个 JS） | 全部 OK |
| npx eslint（3 个 JS，--quiet） | EXIT=0 |
| npm run golden | 263 场景全 match，EXIT=0（80370ms）⇒ 玩法零改动 |
| npm test 全量 | 12700 tests / 12577 pass / 47 fail / 76 skipped（623466ms） |

**全量 47 fail 的构成**：基线 35 + 本轮 6 条断言冲突（见第七节）+ 6 条 external-transports 分片偶发
（单跑该文件 16/16 全过，属已知现象，非本轮退化）。

## 七、测试套件实况（含 6 条无法通过项）

目标套件：loadout-rows 10/10、loadout-deck 6/8、loadout-cards 13/14、lobby-hub 23/25、ui-leftovers-3533 部分通过。

失败项如实标注为未完成（未改任何测试断言）：

| 测试 | 失败原因 | 为何不改 |
|---|---|---|
| loadout-deck.test.js:116（空阶位不可跳） | 断言 disabled 依赖 counts[tier]，阶位按钮已按用户要求删除 | 改断言等于伪造通过 |
| loadout-deck.test.js:132（底栏接 jumpTier） | 断言 onJump=jumpTier，同上 | 同上 |
| loadout-cards.test.js:179（底栏阶位） | 断言底栏存在 lo-bbar__tier 子元素，同上 | 同上 |
| ui-leftovers-3533.test.js:114 | 断言 .lo-bbar__tiers CSS 块存在；该块已无渲染入口 | 同上 |
| lobby-hub.test.js:248 | 断言 onOpen 是内联箭头函数，工作区实现是 openAch（含 closeLayers 互斥） | 改断言会删掉浮层互斥 |
| lobby-hub.test.js:639 | 断言 VersionSwitch 在场，工作区无该组件 | 既有缺失，非本轮引入 |

★ 离线版 public/js/screens/loadout.js 对 DeckBar / bbar / jumpTier / lo-bbar__tier 全部零命中，
证明阶位栏本就不属于离线版 —— 删除方向正确，这几条断言停留在旧实现上。

## 八、未完成 / 风险（如实列出）

1. 真人目视复核未完成：本机 ego_screenshot 在 headless 下返回黑帧（均值亮度 0.08~0.14），
   无法自行录屏做像素级复核。项 3/4 的「视觉观感」只能靠用户实机确认，客观指标已全过。
2. 6 个测试断言与本轮产品决策冲突（见第七节），未修改断言，标记为未通过。
3. *.e2e.test.js 全部无法运行：门控要求 SP_E2E=1 且存在 Chrome，本机无 Chrome。
4. .lo-bbar__tiers CSS 块仍在（loadout.css:1300），已无 JS 渲染入口，属无害死代码，未清理。

## 九、用户需知的一处判断

项 1③「删除等级分阶 UI」我理解为只删六个阶位按钮（I 1阶 … VI 6阶），
保留同一条底栏上的「干员/道具」切换、「本局已锁定」chip、「确认配置」按钮 ——
因为后三者删掉会实际丢失功能，违反「不得删除功能」。若用户原意是整条底栏都不要，请指出，我再删。
