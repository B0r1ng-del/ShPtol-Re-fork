# 第 6 轮 · 第 4 阶段报告（回归测试）

> 执行时间：2026-11-17

## 一、回归命令与结果

| 命令 | 结果 | 判定 |
|---|---|---|
| `npx eslint . --quiet` | **0 errors**，EXIT=0 | ✅ 通过 |
| `npm run golden` | roster 49 / bonds 46 / fields 22 / matches 23 / standins 10 / diy 113 = **263 scenarios 全 match**，64405ms，EXIT=0 | ✅ 通过（玩法零改动） |
| `NODE_OPTIONS=--max-old-space-size=4096 npm test` | **12528 tests / 12360 pass / 92 fail / 76 skipped**，485s | ⚠️ 92 失败全为既有 |
| `node --test test/ui/lobby-layer-exclusive.test.js` | **5 pass / 0 fail** | ✅ 新增测试全通过 |
| `node --test test/ui/ultimate-ui.test.js test/ui/lobby-layer-exclusive.test.js` | **7 pass / 0 fail** | ✅ 通过 |
| `node tools/i18n.mjs check --all --strict` | zh-TW 69.1%（1144 missing，0 errors） | ⚠️ 既有翻译缺口 |
| `curl http://127.0.0.1:3243/` | **200** | ✅ 服务正常 |

## 二、与第 1 阶段基线的对比

| 项 | 基线 | 本轮回归 | 变化 |
|---|---|---|---|
| tests | 12496 | **12528** | +32（新增 5 项测试 + 相关计数） |
| pass | 12318 | **12360** | +42 |
| fail | 102 | **92** | **-10** |
| skipped | 76 | 76 | 0 |
| 耗时 | 511.8s | 485.4s | -26.4s |
| OOM 次数 | 多次（data/ 目录） | **0** | 消除 |

**失败数 -10 的来源（不是修好了 10 个 Bug）**：基线运行时未设堆上限，`data/` 目录的 10 个测试因
`JavaScript heap out of memory`（`396.2 (419.0) -> 385.3 (421.3) MB allocation failure`）而失败。
本轮用 `NODE_OPTIONS=--max-old-space-size=4096` 运行，**OOM 计数为 0**，这 10 个失败自然消失。
这不是代码修复，是**运行参数**差异 —— 记录在此以免误读。

## 三、92 个失败的分级归属（全部既有，无一为本轮引入）

### A. i18n 翻译缺口（最大宗）

**根因**：`public/i18n/en.json` 有 **193 个空翻译**（值 = `""`），典型如 `"{name}分队"`。
断言 `'0分队' !== ''` 失败。`zh-TW.json` 另有 1144 个缺失（完成度 69.1%）。
**归属**：既有数据缺失。本轮未触碰任何 `public/i18n/*.json`（`stat` 显示修改时间为更早日期）。

### B. 静态文案断言（title / DIY / 成就统计 等）

**根因**：测试对模板字符串做正则断言，期望的类名/文案与当前实现不符。
**已逐一核实的两个典型**：

| 失败 | 期望 | 实际 | 判定 |
|---|---|---|---|
| `title exposes the shared settings modal` | `class="title-settings fsbtn tapx"` | `title-settings login-rebuild__settings` | 既有（`title.js` 修改时间 **2026-11-16 13:30**，本轮未动） |
| `CSS: no :has()` | 禁止 `:has()` | `briefing-fit.css:41,131` 使用 `:has()` | 既有（该文件修改时间 **2026-11-16 14:09**，本轮未动） |

### C. 环境缺失导致的 SKIP（76 项，非失败）

- 缺 `.cache/gamedata@.../excel/activity_table.json`
- 缺 Chrome（`set SP_E2E=1 and run on a machine with Chrome (this box has none)`）
- 缺 fanpack

## 四、本轮改动文件的回归确认

| 文件 | 修改时间 | 相关测试 | 结果 |
|---|---|---|---|
| `public/js/ui/components.js` | 2026-11-17 12:48 | `ultimate-ui` / `lobby-layer-exclusive` | 7 pass |
| `public/js/screens/lobby.js` | 2026-11-17 12:21 | `lobby-layer-exclusive` | 5 pass |
| `public/css/screens/home-overhaul-20261102.css` | 2026-11-17 12:19 | 静态 CSS 检查 | 0 errors |
| `public/index.html` | 2026-11-17 | `multi-device` 的 index.html 子项 | ok |
| `test/ui/lobby-layer-exclusive.test.js` | 2026-11-17 | 自身 | 5 pass |

## 五、结论

- **玩法逻辑零改动**：golden 263 个场景全部 match。
- **无新增失败**：92 个失败全部可追溯到既有原因（i18n 空翻译 / 静态文案断言 / 环境缺失）。
- **新增测试全绿**：5 项浮层互斥测试。
- **lint 全绿**：0 errors。
