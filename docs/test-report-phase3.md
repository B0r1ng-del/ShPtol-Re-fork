# 第 6 轮 · 第 3 阶段报告（分级修复）

> 执行时间：2026-11-17。所有修复均有「修复前/修复后」实测数字。
> 未改任何测试预期；未隐藏错误、未延迟显示、未强制刷新；未改玩法规则；未动纹章。

## 严重度定义（本轮采用）

| 级别 | 含义 |
|---|---|
| 严重 | 无法运行 / 对局中断 / 数据丢失 |
| 较高 | 核心功能失效 / 页面不可用 |
| 一般 | 动画缺失 / 显示错误 / 交互不自然 |
| 轻微 | 视觉细节 / 偶发闪烁 / 性能小问题 |

## 本轮修复清单（3 个，全部有实测）

### Bug #1 · 较高 · 窄屏主页三对面板重叠

| 项 | 内容 |
|---|---|
| 现象 | 820x396（手机横屏）下 ``.home-solo`` x ``.home-materials`` 重叠 42px、``.home-solo`` x ``.home-diy`` 30px、``.home-diy`` x ``.home-report`` 15px |
| 根因 | ``home-overhaul-20261102.css:2379`` 的 ``grid-auto-rows:auto`` —— 在**固定高度**（332px）的 grid 里，``auto`` 行会**均分剩余空间**：三个内容行各得 72.5px，而内容实际需要 150px / 90px |
| 修法 | ``auto`` -> ``max-content``（行高严格按内容，不再被拉伸） |
| 修复后 | 重叠 **3 -> 0**；``.home-simulation`` 72->**160px**（scrollH 160）；``.home-operators`` 72->**90px**（scrollH 90）；``.home-menu`` ``canScroll:true``；无横向滚动 |
| 为什么前 4 次尝试失败 | 改行高 / 改容器 height / 改 ``auto auto auto`` / 改 ``grid-row`` —— 都在跟「平均分配」这个行为较劲，没换到语义上 |
| 影响面 | 只在 ``@media (max-width:1099px),(max-height:649px)`` 块内；宽屏走 ``grid-template-rows:24px 1.45fr 1fr 0.9fr 1.05fr 42px``，**不走 grid-auto-rows**，无影响 |

### Bug #2 · 较高 · 主页浮层不互斥（「按钮点不动」的真因）

| 项 | 内容 |
|---|---|
| 现象 | 连续点两个主页入口，两个弹窗并存互相遮盖，用户表现为「按钮没反应」 |
| 根因 | 七个浮层状态（``allyOpen`` / ``protoOpen`` / ``crisisEntry`` / ``crisisSkin`` / ``sweepOpen`` / ``achOpen`` / ``acctOpen``，``lobby.js:829-875``）各自独立；入口有四个（``openMode`` + 三个绕开它的直连 ``onClick``），**没有任何一处负责先关掉别的** |
| 修法 | 新增 ``closeLayers()`` 一次清零七态；``openMode`` 开头调用；三个直连入口改走 ``openSweep / openAch / openAcct``（内部同样先 ``closeLayers()``）。**关键是「收敛到单一入口」而非「在每个点击处散写 setXxx(false)」** —— 散写正是最初漏掉的原因 |
| 修复后 | 同盟->单人：2 个 modal -> **1 个**；SWEEP->成就：1 个，``ghosts: 0`` |
| 新增测试 | ``test/ui/lobby-layer-exclusive.test.js``（5 项，全通过） |

### Bug #3 · 一般 · 窄屏弹窗横向溢出（通用 Modal 缺陷）

| 项 | 内容 |
|---|---|
| 现象 | 492x921 下账号弹窗宽 **520 > 视口 492**，``left:12 / right:532``，左右各被裁 14px |
| 根因 | ``components.css:452`` 本有 ``.modal__box{width:min(6.4rem,94vw)}`` 视口上限，但 ``components.js:625`` 把调用方传的 ``width`` **原样写进内联样式**，内联优先级更高 => 上限被绕过 |
| 修法 | ``width:${width}`` -> ``width:min(${width}, 94vw)`` —— 修在**组件层**，一处覆盖全部 38 个 Modal 调用方，且与 :452 的约束**同源同值** |
| 修复后 | 窄屏 520->**462**（94vw），``left:15 / right:477``，溢出 **false**；宽屏仍 **520**，**无回归** |
| 全仓影响面 | 只有两处传 ``width``：``account.js:46``（520px，会溢出）与 ``codex.js:100``（6.4rem≈102px，不会溢出） |

## 排查后判定为「非缺陷」的三项（记录以免重复怀疑）

| # | 疑似现象 | 复核结论 |
|---|---|---|
| a | 加 AI 队友后仍显示「空位」 | **测试脚本错**：用了 ``.rseat__ad``，真实类名 ``.rseat__add``，CSS 前缀匹配不到完整类名。正确选择器下 3 个 AI 全部进场（P2 华法琳 / P3 阿米娅 / P4 惊蛰） |
| b | draft 策略 tile 无选中标记 | **不是缺陷**：选中状态在外层 ``.dband``（``bandDraft.js:423-426``），45 个中恰好 1 个 ``is-sel`` + ``aria-selected="true"``；``NativeStrategyTile`` 的 selected 走原生节点 ``selected_self`` 显隐，**本就没有 CSS 类** |
| c | 主页按钮被 ``.lo`` 全屏遮挡（疑似严重） | **测试脚本错**：SWEEP 全屏浮层还开着时又点 ``.lo-back``，搅出混合状态。**真实鼠标** ``page.mouse.click`` 走「开->返回」一次成功，五按钮命中**全部 ok**。判据：看 ``is-leaving`` + ``sp-loadout-open`` 类 + 真实命中测试，不能只看 DOM 里有没有该元素 |

## 性能与长时间运行（实测，全部通过）

| 指标 | 结果 |
|---|---|
| 基线 | 堆 58.5MB / DOM 403 / canvas 2 |
| 30 轮 SWEEP 开关 | 64.5->71->**70.8MB**（后 20 轮仅 +0.2，已收敛）；DOM 403->594 后**恒定** |
| 静置后 | ghosts **0** / modals **0** / DOM 回落 **381** / 内存 77.1MB |
| 20 轮快速开关（180ms/步，不等动画） | DOM **381 不变** / ghosts 0 / 内存 77.1->**77.2MB** / 正确回主页 |
| 空闲 rAF | 60 帧 / 199ms，中位 **3.3ms**，p95 5.9ms，max 7.3ms |
| 切换中 rAF | 90 帧，中位 **3.3ms**，p95 6.1ms，max 9.2ms，**>33ms 帧 0 个** |

结论：**无内存泄漏、无 DOM 泄漏、无掉帧**。

## 运行时报错扫描

页面内安装 ``error`` + ``unhandledrejection`` + ``console.error`` 三重收集器，
遍历 干员调配 / 自选编队 / SWEEP / 同盟 / 单人 五个界面进出：**0 条报错**。

## 改动文件汇总

| 文件 | 改动 |
|---|---|
| ``public/css/screens/home-overhaul-20261102.css`` | ``grid-auto-rows:auto`` -> ``max-content``（1 行 + 根因注释） |
| ``public/index.html`` | CSS 版本号 -> ``v=20261117test4`` |
| ``public/js/screens/lobby.js`` | 新增 ``closeLayers()`` + 三个入口包装 + 4 处调用点 |
| ``public/js/ui/components.js`` | ``width:${width}`` -> ``width:min(${width}, 94vw)``（1 行） |
| ``test/ui/lobby-layer-exclusive.test.js`` | **新增**，5 项测试 |
