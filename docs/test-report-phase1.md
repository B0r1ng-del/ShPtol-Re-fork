# 第一阶段：测试基线

执行时间：2026-11-17
项目：`H:\卫戍协议盟约\game`（ShPtol-Re-fork 卫戍协议盟约）

## 一、测试结构盘点

- 测试文件总数：**1185** 个 `*.test.js`
| 目录 | 文件数 |
|---|---|
| test/ui | 254 |
| test/ | 223 |
| test/content | 193 |
| test/match | 175 |
| test/sim | 143 |
| test/render | 126 |
| test/plugins | 50 |
| test/studio | 18 |
| test/e2e | 2 |
| test/tools | 1 |

测试运行器是自研的 `tools/test-run.mjs`（不是 jest/vitest），用 `node --test` 底层。
分片契约见 `docs/CI.md`：4 片，最大最小负载比 ≤ 1.3，`ci-shards.json` 保存权重。

## 二、执行结果

| 命令 | 结果 | 说明 |
|---|---|---|
| `npm run test:guards` | **28 pass / 0 fail / 0 skip** | 分片、工作流接线、运行器守卫 |
| `npm test`（全量） | **12496 tests / 12318 pass / 102 fail / 76 skipped** | 墙钟 511.8s |
| `npm run golden` | **全通过**：roster 49 / bonds 46 / fields 22 / matches 23 / standins 10 / diy 113 = 263 场景，135.6s | 基线未被破坏 |
| `npm run lint`（eslint 全量） | **12 errors / 342 warnings** → 已修复为 **0 errors** | 见下 |

## 三、102 个失败的归因（区分原有问题与环境限制）

### A. 环境限制（非代码缺陷）—— 共 4 类

1. **`data/` 离线重建 OOM**（1 个：`offline rebuild reproduces data/ byte-for-byte`）
   报错原文：`<--- Last few GCs ---> ... 396.2 (419.0) -> 385.3 (421.3) MB ... allocation failure`
   → Node 默认堆不够，不是数据陈旧。可用 `NODE_OPTIONS=--max-old-space-size=4096` 重试。

2. **stdio 传输测试**（3 个：`stdio example is long-lived...` 等，error: `transport`）
   → 当前环境不支持该 stdio 传输路径。

3. **缺少 Chrome 的浏览器 E2E**（SKIP，非失败）
   `needs Chrome + public/assets`、`set SP_E2E=1 and run on a machine with Chrome (this box has none)`

4. **缺少官方数据缓存**（SKIP：`official data not cached` / `no .cache/gamedata@.../excel/activity_table.json`）
   涉及 `act1autochess` / `act1autochess-v1_1` / `act2autochess-v2_1` 各版本的离线重建校验。

### B. 真实代码问题（已定位）

**B1. `public/js/ui/assetUrls.js` 有 9 处 `no-undef`（最严重的一类：必定抛 ReferenceError）**

- 位置：`:293, :300, :311, :313(×2), :326, :341(×2), :345`（修复前行号）
- 根因：这 5 个函数（`chessForAvatar` / `skinAvatarId` / `installedAvatarChoices` / `avatarSrc`）
  是从离线演示版**整段搬过来的**，但它们的两个依赖 `data`（全局数据源）与 `avatarCatalogues`（模块级缓存）
  在 game 版 `assetUrls.js` 里**根本不存在**。本文件的设计原则是「每个函数收 manifest `m` 当参数」
  （见文件头第 4–6 行注释），没有全局数据源。
- 影响：`installedAvatarChoices()` 与 `avatarSrc()` 一旦被调用即抛 `ReferenceError`。
  实测全仓当前**暂无外部调用方**（只互相调用），所以还没炸；但离线演示版的 loadout 一旦接上就是必崩。
- 级别：**较高**（潜伏型，触发即崩）

**B2. 3 个干员 kit 违反导入边界（`no-restricted-imports`）**

- 文件：`chess_char_4_99-bgsnow.js:13`、`chess_char_6_98-headb2.js:28`、`chess_char_6_99-poca.js:28`
- 根因：都写 `import { hasHp } from '../../../attack/helpers.js'`，深入了 `attack/` 的私有实现。
  而 `attack.js:13` 已经公开导出 `hasHp`，`server/sim/AGENTS.md` 明确要求
  「import helpers from attack.js, never attack/ internals」。
  讽刺的是这三个文件自己的注释还写着「the shared `hasHp`, not a local copy (DESIGN §20)」。
- 级别：**一般**（规则违反，运行时无影响但会漂移）

### C. i18n 相关失败（既有问题，与本次改动无关）

- `public/i18n/en.json:3701` → `"{name}分队": ""` **翻译为空字符串**
- 连带 5 个测试失败：`zh and English output of t()...`、`public/i18n/en.json: valid...`、
  `the whole client... no Chinese literal left unwrapped`、`tools/i18n.mjs: a ternary inside t()...`、`i18n: merging into an existing language`
- 这条与我的改动无关（我未触碰 i18n 文件），是仓库既有状态。

## 四、本次已修复（第一阶段）

| # | 文件 | 问题 | 修法 | 级别 |
|---|---|---|---|---|
| 1 | `public/js/ui/assetUrls.js` | 9 处 `no-undef`，调用即崩 | 补 `const avatarCatalogues = new WeakMap();`；`chessForAvatar(id, data)` / `installedAvatarChoices(m)` / `avatarSrc(id, m)` 改为收 manifest 参数，与文件其余函数一致 | 较高 |
| 2 | `chess_char_4_99-bgsnow.js` | 私入 `attack/helpers.js` | 改 `from '../../../attack.js'` | 一般 |
| 3 | `chess_char_6_98-headb2.js` | 同上 | 同上 | 一般 |
| 4 | `chess_char_6_99-poca.js` | 同上 | 同上 | 一般 |

**验证**：
- `npx eslint . --quiet` → **exit 0，0 errors**
- `node --check` 全部 SYNTAX_OK
- `node --test test/content/op_siege.test.js` → **8 pass / 0 fail**
- `npm run golden` → 见下方（对 sim 改动的安全性验证）

## 五、未修复 / 待第二阶段处理

- 102 个失败中的其余项（golden.test.js / lobby-*.test.js / plugins/* / package / setup-assets 等）
  需逐个看是否由 B1/B2 修复后连带解决，或属独立问题。
- `en.json` 的 `{name}分队` 空翻译（既有）。
- `data/` OOM 需提高堆上限后重跑才能判定。
