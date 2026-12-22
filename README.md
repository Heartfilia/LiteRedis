# LiteRedis

**简体中文** · [English](README.en.md)

LiteRedis 是一款运行在 macOS、Windows 和 Linux 上的 Redis 桌面客户端。你可以在同一个窗口里找出没有过期时间的缓存、对比两个环境的配置，或在修改数据前核对服务器上的最新值。

[下载稳定版](https://github.com/Heartfilia/LiteRedis/releases/latest) · [所有版本与预览版](https://github.com/Heartfilia/LiteRedis/releases) · [反馈问题](https://github.com/Heartfilia/LiteRedis/issues)

## 从一个问题开始

### 哪些缓存占用大，却没有设置过期时间？

搜索 `cache:*`，按 `SCAN` 游标分页加载。打开**高级筛选**，点击「补充已加载 Key 的元数据」，选择「永久」，再按内存降序排列。可以先检查最大的几条，再决定是否批量设置 TTL。过期时间支持相对时长和本地指定时间。

筛选只覆盖**已加载的 Key**。看不到匹配项时，先检查加载范围和指标是否可用。要按前缀或类型分析整个 DB，使用「内存体检」；要追查延迟，结合慢查询和实时监控查看。

### 同一个 Key 在测试和生产环境里差在哪？

连接两个实例，打开测试环境的 `config:checkout`，点击编辑器中的**对比**，选定另一侧的连接、DB 和 Key。可以只看差异，也可以在 JSON 结构与原文间切换，核对长整型 ID 时不会丢失精度。

对比支持 String、Hash、List、Set、ZSet 和 Stream。它只读 Redis 中的值，不包含未保存的草稿，也不会切换当前 DB。两侧分别读取，每侧最多 1 MiB、5,000 项，数据可能在两次读取之间变化。

### 修改线上数据时，如何避免误操作？

| 场景 | LiteRedis 的处理方式 |
| --- | --- |
| 只需要排查问题 | 为连接开启「保护模式（只读）」。标记为「生产」会让高风险操作要求输入确认，但不会自动开启只读。 |
| 编辑期间有人改了值 | 保存 String 或单个 Hash 字段时检查冲突。发生冲突后保留草稿，可对照打开时的值、草稿和 Redis 最新值。 |
| 改名或删除列表项 | 改名遇到重名会停止；删除 List 元素前核对原索引和值，避免误删同值的另一项。 |
| 写入超时或断线 | 出现「结果未知」时，操作可能已经生效。客户端会阻止重复提交，请先核对目标数据，再明确确认。 |

**迁移数据时**，可以跨连接复制选中的 Key，或导出为保留二进制字节的 JSON。导入和复制会跳过已有 Key。导出上限高于回导上限，准备回导时请选择仅保留兼容项。取消任务不会回滚已完成的写入；需要一致性备份时请使用 Redis 原生备份工具。详见[导出格式与限制](docs/export-format.md)。

## 下载与连接

按机器架构选择 [Releases](https://github.com/Heartfilia/LiteRedis/releases) 中的文件。本文介绍 `main` 分支，稳定版可用的功能和安装包以对应发布页为准。

| 平台 | 下载文件 | 安装方式 |
| --- | --- | --- |
| macOS · Apple Silicon | `LiteRedis-macos-arm64.dmg` | 将应用拖入「应用程序」 |
| macOS · Intel | `LiteRedis-macos-amd64.dmg` | 将应用拖入「应用程序」 |
| Windows x64 · 安装版 | `LiteRedis-amd64-installer.exe` | 运行安装程序，后续在原目录升级 |
| Windows x64 · 便携版 | `LiteRedis.exe` | 放到有写入权限的目录，直接运行 |
| Linux x64 | `LiteRedis-linux-amd64.tar.gz` | 解压后运行 `./LiteRedis`，需 GTK 3 和 WebKitGTK 4.1 |

首次打开若被系统拦截，请核对下载来源和发布页的 `SHA256SUMS`。确认可信后，macOS 可在「系统设置 → 隐私与安全性」查看打开选项，Windows 可在 SmartScreen 中查看「更多信息」。后续在设置中点击版本号检查更新。

**自动升级**：更新包和校验文件下载到 `~/.literedis/updates/`（Windows 为 `%USERPROFILE%\.literedis\updates\`）。为支持跨盘更新，替换时会在程序所在目录短暂暂存文件。升级成功后自动清理本次下载和旧版程序；选择暂缓重启时，请保留更新所需的文件。

**首次连接**：选择单机或 Cluster，填写地址和认证信息。单机可切换 DB，Cluster 仅用 DB 0。支持 ACL、TLS，以及 SSH 隧道或 HTTP/SOCKS5 代理。连接失败时可运行分阶段诊断。使用 AnotherRedisDesktopManager 或 Tiny RDM 的用户可以在设置中预览并导入 `.ano` 或 `.zip` 连接配置。

**本地配置**：`~/.literedis/config/`（Windows 为 `%USERPROFILE%\.literedis\config\`）保存连接、SSH 账号、设置、更新日志查看记录、窗口位置、SSH 主机指纹和本地 API 令牌。调试日志在 `~/.literedis/logs/`。同一 Windows 用户的安装版和便携版可同时运行，共享配置，各自保留当前 DB 和编辑草稿。

**首次迁移**：先退出旧版，再启动新版。程序仅复制新目录缺少的文件，原件留作备份。旧目录为 macOS 的 `~/Library/Application Support/LiteRedis/`、Windows 的 `%APPDATA%\LiteRedis\`、Linux 的 `$XDG_CONFIG_HOME/LiteRedis/`（默认 `~/.config/LiteRedis/`）。迁移完成后只读写新目录；若安装版和便携版都在使用，请一起升级。SSH 私钥继续引用原路径。新旧配置可能包含明文凭据，请勿公开分享。

## 从源码运行

准备 Go 1.26.12+、Node.js 20 和 npm，并按 [Wails 平台指南](https://wails.io/docs/gettingstarted/installation/) 安装系统依赖。

```bash
git clone https://github.com/Heartfilia/LiteRedis.git
cd LiteRedis
go install github.com/wailsapp/wails/v2/cmd/wails@v2.12.0
wails doctor
wails dev
```

使用 `wails build` 构建当前平台的应用，产物在 `build/bin/`。Linux 使用 WebKitGTK 4.1 时，为 `wails dev` 和 `wails build` 加上 `-tags webkit2_41`。

[验收与测试](ACCEPTANCE.md) · [发布流程](.github/workflows/release.yml) · [Apache 2.0 许可证](LICENSE)
