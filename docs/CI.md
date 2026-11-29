# CI（持续集成）

分片只分配测试文件，不减少全量测试集合。#835 和 #836 一起落地；`.github/workflows/ci.yml` 的配置为：

- `test (os, node, shard)`：Ubuntu / Windows × Node 22 × 片 0–3，共 8 个任务。每个任务做 setup 检查、自己一片的测试和服务器冒烟测试，超时 20 分钟。
- `node24`：Ubuntu / Node 24，只跑 `npm run test:guards`（分片、工作流接线、测试运行器），超时 15 分钟。维护者 #833 接受此范围，不代表 Node 24 全量套件已验证。
- `tooling`：Ubuntu / Node 22 跑 lint、导入边界和类型检查；lint 警告不失败。
- `golden`：独立 Ubuntu / Node 22，全量 `npm run golden`，有差异则失败，绝不更新期望。

本机 `npm run ci`（`node tools/ci.mjs`）依次复跑 setup、全量测试、冒烟、CI 守卫、lint、导入边界和类型检查。
`--only`、`--keep-going`、`--list` 见 [CONTRIBUTING.md](../CONTRIBUTING.md)。本地测试步骤清除继承的 `SHARD` 和 `JUNIT`，保证全量且不意外写报告；全量黄金另跑 `npm run golden`。本地不复制 CI 的系统或 Node 版本矩阵。

## 分片契约

`ci-shards.json` 保存四片的计权输入；`tools/ci-shards.mjs` 读取与 `tools/ci.mjs` 相同的 `TEST_FILES`，按权重降序依次放入最轻的一片，同权重按文件名、同负载按片号裁决。

1. 每个测试文件恰好出现一次，新增文件按 `defaultMs` 计权。
2. 最大与最小估计负载之比不超过 `MAX_IMBALANCE = 1.3`。
3. 分配不依赖时钟、网络或随机数。
4. workflow 必须列齐 `0..SHARD_COUNT-1`，每个片号一次；漏片、重复片或改变系统/Node 组合会让 `test/ci.test.js` 失败。

`test/ci-shards.test.js` 检查文件覆盖、陈旧键、未测量占比和负载；`test/test-run.test.js` 检查环境到执行文件的映射。

```bash
npm run shards -- --check
node tools/ci-shards.mjs --print 0
node tools/ci-shards.mjs --run 0
SHARD=2 npm test
```

`npm test` 未设 `SHARD` 时仍跑全量；手动设置才跑指定片。`JUNIT=report.xml npm test` 可额外输出 JUnit，reporter 参数必须位于测试文件之前。CI 没有启用 JUnit 上传。

## 权重来源与更新

采用 #836 的表，不使用 #835 的旧表。来源是作者评论所报的 CI run **39617468541**：`fullmatch-coop.test.js` 中位数 **235132 ms**，Windows 片 0 墙钟 **397 s**。本轮未独立复核 GitHub run；这些是计权出处，不是本机重新测出的性能结论。文件耗时相加是估计工作量，因文件并行而不等于任务墙钟；不要拿本机耗时替换 CI 权重。

新增文件通常无需重新计权；某文件明显变慢后，从可归属到文件的 CI 报告更新：

```bash
node tools/test-timings.mjs report.xml
node tools/ci-shards.mjs --write --timings report.xml
```

解析器只接受 `<testcase file="…" time="…">`，没有 `file` 的报告拒绝计权，不从用例名猜路径。部分 Node 版本的 JUnit 不提供 `file`；应先取得带文件信息的报告，路径按 test/ 或 plugins/ 归一到仓库。多个报告取每个文件的下中位数；未出现的文件保留原权重。每次改表后重新检查最慢任务墙钟，再决定超时；20 分钟保留 runner 机型差异和负载余量。

## 本机（Windows）跑测试：临时目录必须在可写卷上

Node 的 `os.tmpdir()` 跟随用户级 `TEMP`/`TMP`。某些 Windows 机器上 `TEMP` 指向的目录**只允许写文件、不允许 `copyFile`/`symlink`**，
这时测试夹具复制会抛 `EPERM: operation not permitted, copyfile`，表现为大批与代码无关的失败与取消。

本机实测（`E:\Temp` 受限，同一脚本在 `E:\probe-root`、`D:\`、`F:\`、`C:\Users\<你>\AppData\Local\Temp` 全部正常）：

| `TEMP` 指向 | `copyFile` | `symlink` |
|---|---|---|
| `E:\Temp`（受限样本） | EPERM | EPERM |
| `C:\Users\<你>\AppData\Local\Temp` | OK | OK |

跑测试前先确认临时目录能不能复制：

```bash
node -e "const fs=require('fs'),os=require('os'),p=require('path').join;const d=fs.mkdtempSync(p(os.tmpdir(),'t-'));fs.writeFileSync(p(d,'a'),'x');try{fs.copyFileSync(p(d,'a'),p(d,'b'));console.log('copyFile OK',os.tmpdir())}catch(e){console.log('copyFile FAIL',e.code,os.tmpdir())}"
```

报 `FAIL` 就换一个可写目录再跑（**`TEMP` 与 `TMP` 都要设**；输出重定向也别落到同一个受限卷上）：

```bash
TEMP="C:/Users/<你>/AppData/Local/Temp" TMP="C:/Users/<你>/AppData/Local/Temp" \
  node tools/test-run.mjs > /path/on/a/writable/volume/full.tap 2>&1; echo "exit=$?"
```

这一条**只影响本机怎么跑**，不改 CI：CI 的 runner 临时目录本来就可写，也不该为某台开发机的目录权限给测试运行器加分支。

## 本机（Windows）跑浏览器测试：用 Edge 代替 Chrome

浏览器测试（`test/**/*.browser.test.js`、`test/**/*.e2e.test.js`，共 141 个）默认关闭，开关是
`SP_E2E` / `RENDER_E2E` / `SIM_E2E` / `SP_REAL_E2E`。它们通过 `puppeteer-core` 的 `executablePath`
启动浏览器，**任何 Chromium 内核的浏览器都能用**，不必须是 Chrome。

本机没装 Chrome 但有 Edge，路径固定在：

```
C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe
```

用 Edge 跑（`CHROME_PATH` 就是 puppeteer 那边的 `executablePath`，名字是历史原因）：

```bash
export CHROME_PATH="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
TEMP="C:/Users/<你>/AppData/Local/Temp" TMP="C:/Users/<你>/AppData/Local/Temp"   RENDER_E2E=1 node --test test/render/board3d.browser.test.js
```

要点：

- **浏览器测试文件要一个一个跑**，不要传目录（`node --test test/render/` 只会跑 1 个）。
- Edge 与 Chrome 的 GPU / 字体渲染有差异，**像素级视觉基准不能跨浏览器交叉比对**；
  在同一台机器、同一个浏览器下前后对比才成立。
- 浏览器测试需要真实素材（`public/assets/`）；素材缺失时失败属于环境问题，不是代码问题。

## 六类专项测试（`npm run test:sweep`）

除了 `npm test` 的全量套件，仓库里还有一组**按维度划分**的专项测试，覆盖逻辑完整性、正常运行性、视觉、性能、
接口契约与资源完整性。它们同样被全量套件收录（`TEST_FILES` 的 glob 会展开），`test:sweep` 只是提供一个
**按类分别汇总**的入口，方便定位是哪一类出问题。

```bash
npm run test:sweep              # 六类全跑，每类各报一行 tests/pass/fail/skipped
npm run test:sweep -- --list    # 只列文件
npm run test:sweep contract perf   # 只跑指定类
```

| 类 | 目录 | 覆盖什么 |
|---|---|---|
| `contract` | `test/contract/` | sim 的线上格式与浏览器读端接缝：`b.snapshot()` 的九个位置槽、`drainEvents()` 的元组、`unitInfo`、`fieldMeta`、`interp.js` 的解包 |
| `logic` | `test/logic/` | 确定性种子契约（同种子同结果、种子确实进入战斗、rng 分布与无短周期） |
| `runtime` | `test/runtime/` | 同进程连开多局、快速重复操作、双次 drain、双次 forceEnd、未捕获拒绝 |
| `perf` | `test/perf/` | 实测 ms/tick 与堆增长，**数据落盘**到 `_backup/perf-report/` |
| `visual` | `test/visual/` | 视觉回归的**静态半**：`index.html` 加载的样式表是否存在、已验收模块的类是否有规则、`var(--x)` 是否都有定义 |
| `assets` | `test/assets/` | 代码里的 `/assets/…` 字面量对磁盘做存在性核对（可选资源降级为诊断） |

**两点必须知道：**

1. **`node --test <目录>` 在 Windows 上只跑一个文件**。`test-sweep.mjs` 因此自己遍历目录、显式传每个文件；
   不要把它改回传目录。
2. **`visual` 不含像素比对**。像素基准需要浏览器，而基准不能用另一台机器/另一个浏览器生成的图。本机用 Edge
   跑浏览器测试的办法见上一节；跨浏览器交叉比对不成立。

## 改工作流

先核对目标仓库的分支与工作流，不把 fork 的分支假设写进上游。分片数、矩阵和守卫需同时更新；保留独立 Golden 与 Python 3.8 语法检查。与改动无关的失败应在报告中说明来源，不能通过缩小测试集合隐藏。