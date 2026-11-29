# S.W.E.E.P. 返回主界面闪动 · 三名专项 Agent 结论汇总

> 三名 Agent 只在**第 1 阶段独立取证、不写一行代码**；主 Agent 是唯一整合与改动方。
> 以下均为**代码行号级**取证，且三名 Agent 与主 Agent 的运行时实测互相交叉验证。

## 一、交叉验证对照

| 维度 | Agent A（生命周期/DOM） | Agent B（动画/CSS） | Agent C（状态/异步） | 主 Agent 运行时实测 |
|---|---|---|---|---|
| 闪动主因 | backHome 在 sweepOpen 翻转当帧就连锁 enterTick | home-rise ... backwards 把 5 个区块强制回到 opacity:0 | sweepOpen（即刻 false）与 sweepLeave.show（延迟 200ms）不同步 | 逐帧采样：alt 翻转与遮罩退场同帧发生 |
| 两层面板叠加 | lobby.js:1159 的 200ms 留场导致 DOM 同时存在 | — | 同 A | sweep=true 贯穿全部 40 帧 |
| 整体压暗 | Modal 卸载时 .modal-ghost 克隆（components.js:501-559） | **独立定位到 components.js:545 的 gbox.style.opacity='1'** | 同 B | 抓到 box 由 0.00 跳回 1.00、lum 由 0.650 跳至 1.100 |
| 资源重载 | — | — | **否**：Spine/纹理/catalog/视频/BGM 全部复用 | 与实测一致（无重新请求） |

## 二、三名 Agent 的关键发现

### Agent A · 生命周期与 DOM
- S.W.E.E.P. **不是路由**，是 lobby 内部的全屏 Modal：sweep.js:564 / 637
- 主界面 lobby 是**常驻** .screen，返回时 **DOM 完全复用、不销毁重建**（lobby.js:1031）
- 核心根因：lobby.js:1012-1015 的 overlayBusy/overlayFullscreen 只看 sweepOpen，而 DOM 卸载看 sweepLeave.show —— 两者相差 200ms
- lobby.js:1025-1028 → enterTick+1 → home-rise-b 阶梯最晚 240ms，比 200ms 退场更晚

### Agent B · 动画与 CSS
- 时长总表：**200 / 180 / 200 / 440**，四段没有任何一段对齐
- 骤暗来源 lobby-home.css:596-604 的 backwards 填充：delay 期间元素就是 opacity:0
- 面板淡出走**父子双层 opacity 相乘**（components.css:494 + sweep.css:21），曲线失真
- **ghost 克隆是 6.45s 那帧的真凶**：components.js:545 把已淡完的面板硬钉回 opacity:1
- 附：main.js:415-417 的 FLIP 对当前主页是死代码（只认 .lobby-hub）

### Agent C · 状态与异步资源
- **明确排除**「事件被触发多次」：全仓 keydown 只有 1 处且 cleanup 正确；Modal 走 modalStack 栈顶判定，不会双触发
- **明确排除**「资源重载」：Spine 立绘 / canvas 纹理 / catalog / 背景视频 / BGM 的 effect 依赖都不含返回动作 —— 「立绘卡顿」不是重载，是 neutral() 视差归零（第 4 轮已修）
- 指出 components.js:557 的 setTimeout(ghost.remove, 400) 是全仓唯一没有 clear 的定时器（无害）

## 三、为什么此前三轮修复都没成功

| 轮次 | 各自修了什么 | 为什么没有解决 |
|---|---|---|
| 第 4 轮 | 把 occluded 从 visibility:hidden 改成 opacity 过渡 | 只让**场景层**平滑了，主界面 5 个区块的 home-rise 仍然硬塌 |
| 第 5 轮 | 加 data-enter-alt 让进场动画可重播 | **反而放大了问题**：它让主界面在遮罩未卸时就开始从 opacity:0 爬升 |
| 第 6 轮 | 给 S.W.E.E.P. 补 useLeaving(200) 退场动画 | 退场有了，但**与 enterTick 并联**，等于多叠一层 |

★ 三轮都只改**单个环节的时长/曲线**，从未检查**三个量（sweepOpen / sweepLeave.show / backHome）是否同源**。
本轮是**结构性修正**（拆清口径 + 堵住 ghost 二次重现），不是调参。

## 四、本轮定稿改动（2 个文件）

### public/js/screens/lobby.js

```js
const sweepUp = sweepLeave.show;
const overlayBusy = bgOpen || allyOpen || !!protoOpen || !!crisisEntry || !!crisisSkin
  || acctOpen || achOpen || sweepUp;            // paused = show
const overlayFullscreen = ... || !!sweepOpen;   // occluded = open
```
- paused 用 show：退场 200ms 内场景仍停着，不会「动画在播但背景又跑起来」
- occluded 用 open：场景必须和遮罩同时回场（若也用 show，实测会露出 40~60ms 无背景空档，sample c47~c59 scene 恒为 0）
- enterTick 用 show（经 overlayBusy）：浮层真正卸完才轮到主页进场

### public/js/ui/components.js

```js
const seen = Number.parseFloat(globalThis.getComputedStyle?.(veil)?.opacity ?? '1');
if (Number.isFinite(seen) && seen < 0.02) return;   // 已淡完的浮层不再克隆
```
判据取**计算值**而非 leaving 参数 —— 任何调用方只要自己已经淡完，就不该再补一刀。

## 五、实测验证（浏览器运行时，非代码推断）

| 指标 | 修复前 | 修复后 |
|---|---|---|
| ghost 层出现的帧数 | 有（200ms 满屏重现） | **0 帧** |
| 最大单帧亮度跳变 | 0.4500（box 0→1.00） | **0.0477** |
| lum 曲线 | 先降后升再跳 | **单调 0.050 → 0.650** |
| 20 轮连续往返 | — | **20/20 通过**（ghost=0、残留=0、scene=1.00） |
| 其他弹窗（成就）ghost 行为 | 正常 | **仍正常**（ghostMax=1，未误伤） |

## 六、未解决 / 风险

1. components.js:557 的 setTimeout(ghost.remove, 400) 无 clear —— 无害但属技术债
2. main.js:415-417 的 FLIP 过渡对当前主页是死代码，未清理
3. sweep.css:21 + components.css:494 父子双层 opacity 相乘未拆（不造成闪动，仅曲线失真）
4. 全仓仍有 13 处真 :has() 违规（与本轮无关，未引入新的）
