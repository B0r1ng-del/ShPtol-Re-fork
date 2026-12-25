# 版本化资源分发

图形启动器识别与代码一同发布的 `distribution/index.json`，在版本号旁显示分片版本，并默认首选索引主源（如魔搭 ModelScope）高速分片下载，免除本机客户端提取与 GitHub 逐文件拉取；需要旧方式时，可在启动器「02 下载方式」向下展开菜单切换为「本机提取 + GitHub 补全」，此时才会显示客户端路径检测、GitHub 镜像源测速与上游解包仓库。没有索引时自动回退原有下载流程。只有本地索引决定文件路径、内容摘要和节点，远端不提供安装脚本。请只使用可信任的索引，并只发布拥有分发权的文件。

## 发布

1. 可使用 `npm run resources:plan -- --version <v> --source <https-url> [--scope public|full] [--part-mib 128] [--out .cache/release-plan.json]` 从本机清单自动生成发布计划，也可参考 [plan.example.json](plan.example.json) 手写。`--scope public` 扫描 `data/assets.json` 与 `public/fonts/`；`--scope full` 额外纳入精确白名单的 `data/local-assets.json`（归 `maps`）与 `data/local-fx.json`（归 `local_fx_lobby`），以及 `public/assets/local/`、`public/assets/ui/`、`public/assets/lobby/`、`public/assets/regulation-ui-20261110/`、`public/assets/prof/class/`、`public/assets/briefing/`、`public/css/battle-shop-ui/20261030-r1/resources/assets/`、`public/startup/login-rebuild-20261102/`、`public/assets/audio/bgm/`、`public/assets/audio/sfx/`、`public/assets/char/`、`public/assets/spine/` 与 `public/assets/skins/`（归可选分组 `skins`）。除上述两份精确 `data/` 清单外，其余路径均相对于 `public/`，使用正斜杠，每个文件显式指定分组（`ui`、`maps`、`chibis`、`sfx_bgm`、`voice_cn`、`voice_jp`、`voice_all`、`local_fx_lobby`、`skins`）。只接受资源文件，不包含程序、凭据、脚本或样式（例如统计模板生成的 `assets/ui/statistics/title-mask.svg` 与 `assets/ui/statistics/fonts.css` 会被扩展名白名单跳过并记录在汇总中）。示例域名与示例文件均为占位符。
2. 在项目根目录执行 `npm run resources:build -- plan.json`。默认输出到 `.cache/release-assets/`。也可以在命令末尾指定独立的输出目录。分片按组和文件名排序，以未压缩大小 128 MiB 为默认目标，单文件上限 256 MiB。分片是连续文件内容的 gzip 流，解包边界和每个文件的 SHA-256 保存在索引中。
3. 将索引列出的 `<sha256>.gz` 放到计划中各 HTTPS 目录下，允许 GET 和 Range。服务器应当按原始字节发送，避免给 .gz 附加 Content-Encoding。旧版本仍在使用的分片需要保留。索引中的 URL 会公开，不得放入令牌。
4. 确认节点可用后，将生成的 `index.json` 放入本目录随项目发布。不要把缓存目录或分片提交到 Git。此工具不会自动上传或推送。

## 安装和更新

图形启动器按勾选项下载，并在选择 GitHub 镜像源时自动向分片安装传入 `--proxy-prefix=<url>`（或通过 `SP_ASSET_SOURCE=mirror` 与 `SP_GITHUB_PROXY` 环境变量透传）；仅对 GitHub Releases 等 GitHub 域名 URL 前置代理并保留直连回退，非 GitHub 或本机回环地址保持原样。命令行 `npm run resources:install` 校验全部分组，`npm run resources:install -- ui,maps [--proxy-prefix=<url>]` 只更新指定分组。启动器在公共清单仍缺文件时保留逐文件补充流程。直接运行安装命令只处理版本分片。部署在本机的测试服务也可用 HTTP 回环地址。

- 默认最多并发 3 个分片；大于 4 MiB 的分片自动按 4 MiB 分块启用多路 Range 并发下载（默认每片 3 路，`--range-concurrency=<1..6>`、`--chunk-mib=<n>`），避免跨境单连接传至 ~10 MiB 断流挂死。不支持 Range 的源自动回退为单流下载。
- 内置 15 秒无新字节卡死检测（`--stall-sec=<5..120>`），超时立即中止并通过 Range 续传重试，不再傻等 10 分钟；失败或慢节点自动降级并切换备用 GitHub 代理（`--fallback-proxies=<csv>`），非 GitHub 源（如 ModelScope）保持直连。
- 下载期间每 2 秒输出一行 `[progress] <已下>/<总量> MiB (<百分比>%) · <速度> MiB/s · 分片 <完成>/<总数> · 并发流 <数量>`。
- 切换或追加多源节点（如将 ModelScope 数据集设为高速主源、GitHub Releases 留作兜底）可执行：
  `npm run resources:sources -- https://www.modelscope.cn/datasets/<owner>/<dataset>/resolve/master/assets-v0.3.2/ https://github.com/B0r1ng-del/ShPtol-Re-fork/releases/download/assets-v0.3.2/`
- 每个文件先核对大小和摘要。分片中只要有一个文件不符，就需要整个分片，但只替换不符的文件。索引内的文件会按版本覆盖，本地定制请另行备份。不会删除未列入索引的文件。
- 断点在 `.cache/distribution/`（分块断点元数据位于同名 `.part.json`），重新运行会跳过已完成分块并请求剩余区间。节点不支持 Range 时重下该分片。下载完成后校验整片 SHA-256，再流式解压校验单个文件并逐个原子替换。中断后重新运行即可继续。避免同时开启多个安装器。
- 导出的缺失清单中 `planned` 表示在线候选，`localOnly` 表示计划分流到本地模型，`outsidePlan` 表示未被当次逐文件计划覆盖，`unclassified` 表示没有对应报告。候选不代表请求成功，分流也不代表文件已存在。若公开清单和分片索引都没有正确覆盖项目所需文件，反复重试无法修复。
