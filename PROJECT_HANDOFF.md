# LiteRedis 项目交接说明

最后更新：2026-12-30

## 当前进度：P2-01 本地操作记录（待人工验收）

工程批次为当前工作区本地开发批次。设置页新增「本地操作记录」，读取独立的 `~/.literedis/config/operation-history.json`，最多保留 500 条。记录使用独立 0600 文件和跨进程锁，不修改 `connections.json` 或设置 revision。支持连接、DB、日期、操作类型、结果筛选、分页及清空。

记录范围包括单 Key 编辑、批量删除/TTL/改前缀、导入、复制、Console 数据写命令和发布订阅；不保存 Key 名、Value、命令文本、地址或凭据。读取、搜索、导出、连接测试以及 `SELECT`、`AUTH`、订阅等会话命令不记录。部分成功、停止、失败和写入结果未知分别保留状态。

### 隔离验证

- Go 全量测试通过，新增配置记录测试覆盖筛选、清空、敏感字段不落盘和 500 条上限；新增状态聚合及 Console 会话命令测试。
- 前端单测、ESLint、Vite 构建和 Chrome + Wails mock E2E 已通过；设置页专项覆盖记录展示、操作类型筛选和清空确认。Vite 仍提示主 JS 分块超过 500 kB。

### 人工验收重点

在临时模拟连接中执行一次编辑、一次批量操作和一次失败或取消操作，打开设置页核对连接、DB、操作类型、数量及最终状态。确认记录没有 Key 名、Value、地址或凭据，按日期和结果筛选有效，清空后列表为空。无需访问真实 Redis。

## 历史：中栏工具顺序与面板切换（已通过人工验收）

工程批次 `0.9.1-local.panels.20261229.143903`。中栏工具从左到右为「Value 搜索」「高级筛选」「刷新」。`KeyTree.vue` 统一保存当前展开的面板，`KeySearchBar.vue` 将其传给 `KeyFilterPanel.vue`。两个面板互斥，展开的按钮使用同一种高亮，再点一次回到列表。已应用的筛选条件和计数保留；切换时放弃面板内尚未应用的条件。关闭 Value 搜索时取消当前搜索并清除定位；收起高级筛选时停止后续元数据批次。刷新仍沿用原有搜索和筛选逻辑。

## 历史：P1-03 Stream 字段值 JSON 预览与定位（待人工验收）

工程批次 `0.9.1-local.streamjson.20261229.135149`。`StreamEditor.vue` 复用 `MemberLocation.vue`，仅对 `stream_value` 且内容已核对的 JSON 对象和数组提供「查看 JSON」。`valueLocation.js` 使用完整消息 ID、字段名和行校验值定位，兼容带分隔符、空名称及中栏已缩短的长字段名。路径相对于该字段内部 JSON，弹窗切换限定在该消息的该字段，关闭后可切换其他字段。原有整条消息复制保留。

Stream 编辑器按新到旧分页。命中尚未加载的消息时显示提示，手动点「加载更多」后沿用原游标，数据到达后核对当前命中。预览、复制和切换不请求 Redis。测试服务新增独立的 `events:stream`。六类 JSON 联动已实现，仍待人工验收；未扩大 Key 搜索范围，复制和导入增强继续后排。

## 历史：P1-03 集合内嵌 JSON 预览与定位（待人工验收）

工程批次 `0.9.1-local.members.20261229.114357`。点击 Value 搜索结果后，右侧已加载并核对的 Hash 字段值、List 元素、Set 或 ZSet 成员为 JSON 对象或数组时，定位条提供「查看 JSON」。选择后在 `ExpandModal.vue` 中展示只读预览，复用 JSON 树、原文高亮及 JSONPath 复制。原有编辑入口和写入校验仍独立执行。Hash 字段名、ZSet 分数、Stream 字段及无法核对的行不显示入口。集合预览不发起 Redis 请求。

`MemberLocation.vue` 通过 `memberJson.js` 取完整命中单元格，以行校验值、命中类型和位置筛选本成员在当前 Key 中保留的匹配序号。`ValueMatchNav.vue` 依此在弹窗内切换，联动中栏与右侧。切换成员需先关闭弹窗；切换目标或定位失效会清除预览。只使用已保留的片段，继续遵守每 Key 的 20 处和 4 KiB 限制，不自动加载其他页。`testdata/shared-sessions` 的 `members:*` 供人工验收。跨未加载页搜索、批量复制和导入增强仍后排。

## 历史：P1-03 Value 搜索与 JSON 树联动（待人工验收）

工程批次 `0.9.1-local.jsontree.20261229.111655`。范围为 Redis String 中的 JSON。新打开对象或数组的结果时，`StringEditor.vue` 先核对原文与命中位置，再决定是否自动进入树形视图。已有标签沿用所选视图。有草稿或树内筛选时保留输入，暂停树定位。`JsonTree.vue` 分开保存临时和手动展开状态，使用原有虚拟滚动定位。`ValueLocation.vue` 可复制当前 JSONPath。切换匹配、展开及复制均在前端完成。

`losslessJson.js` 可按原文顺序访问字段名和标量；`jsonTree.js` 中 `parseJsonTargets` 只记录本组保留的匹配，`jsonTargetFor` 映射到解码后的节点。自动展开限制：输入最多 131,072 个 UTF-16 单元、20 处匹配、单路径 4,096 个单元、沿目标路径累计最多 10,000 行，限制重复父路径的开销。重复属性、语法错误、跨节点或不完整转义等情况回到文本核对。`testdata/shared-sessions` 增加独立的 `json:profile` 示例。跨未加载页搜索及集合内嵌 JSON 的自动定位尚未开发，复制和导入增强继续后排。

## 历史：P1-03 同一 Key 多处匹配（待人工验收）

工程批次 `0.9.1-local.multi.20261229.110020`。`backend/redis/value_matches.go` 在原有读取结果上逐字段统计不重叠的字面匹配，沿用 Unicode 大小写折叠和从 1 开始的字符位置。`ValueSearchRow` 继续内联首处，`match_count` 含所有匹配，`additional` 只返回后续保留的位置。每个 Key 按顺序最多保留 20 处、片段数组序列化后最多 4 KiB（包含位置、校验值、JSON 转义，不含 Key 名与结果外层字段）。达到限制后继续计数，不增加 Redis 读取。

`frontend/src/utils/valueSearch.js` 校验各批并按 Key 分组。中栏与右侧 `ValueMatchNav.vue` 使用同一组的 `index`，在内存中切换；未打开的 Key 可先看其他片段再打开。打开 Key、显式查看 List 命中页是独立的编辑器读取。未保存草稿、成员筛选、分页、JSON 树和已有生产保护继续保留。JSON 树节点联动及跨未加载页搜索尚未开发，批量复制和导入增强继续后排。

## 历史：P1-03 Value 搜索结果定位（待人工验收）

工程批次 `0.9.1-local.locate.20261229.102632`。点击命中项后，`workspace.valueHit` 只关联当前标签 ID 和本次命中行。切换标签、刷新、修改查询、返回列表、连接和 DB 变化时清除。`frontend/src/utils/valueLocation.js` 按后端 `snapshotRows` 的字段、值、原始下标、成员或消息字段生成与 Go 一致的 CRC32，结合字符偏移和实际命中文本核对；该校验仅供显示。`useValueLocation.js` 负责区分已定位、未加载、草稿、成员筛选、内容不符及 JSON 树状态。编辑器已有草稿和成员搜索不被替换；文字高亮层不会修改 textarea 或焦点。JSON 树暂不自动展开节点。

`GetValue` 的 `list-window` 模式绕过顺序翻页缓存，直接读取对应页。`listStart` 非零时禁用列表编辑、右侧 Key 写操作及依赖原始连续下标的提取菜单。已有标签不自动翻页；可显式点击「查看命中页」或「从头查看」。其余集合仅在当前编辑器已加载行中定位。显式打开 Key 和翻页是单独的编辑器读取，不计入搜索预算。多处匹配与跨未加载页的搜索仍待开发；复制和导入增强继续后排。验证记录见 `ACCEPTANCE.md`。

## 历史：P1-03 Value 搜索性能保护（待人工验收）

本批 `0.9.1-local.budget.20261229.094859`。仍然只查当前已加载且通过筛选的 Key，不自动 SCAN。`ValueSearchPanel.vue` 显示范围、环境、单 Key 上限及累计读取量；生产环境每次提交都须确认。取消确认不请求搜索。旧连接未标环境时与测试环境同限。复制和导入增强继续后排。

`frontend/src/utils/valueSearch.js` 与 `backend/redis/value_budget.go` 中的环境限制应同步维护。开发、测试、生产每次上限依次为 1,000 / 500 / 100 个 Key、32 / 16 / 5 MiB，批大小 16 / 10 / 5，初始等待 80 / 150 / 300 ms，单 Key 内容上限 128 / 128 / 64 KiB。集合的 MEMORY USAGE 估算上限为对应内容上限的两倍。`total`、`offset` 只计可发送的 Key，面板进度还包含本地跳过的名称。每次新搜索使用新 ID。

`value_search.go` 校验保存的配置、环境、DB、确认标志、总量与批次顺序，后端也执行限速。单批耗时 ≥300 ms 加倍间隔，≥1 s 至少调至初始值四倍，最长 2 s；低于 150 ms 时减半，最低为初始值。每批单独使用可取消的连接池，单批超时上限 10 s。`read_bytes` 是整次搜索的累计值，不能按批再相加。按 TLS/SSH 解封装后的 Redis 回复计量，含初始化、元数据和协议开销，Cluster 各节点共享额度；无法约束服务端已经执行的工作和已发送的在途流量。中断批次不计为未命中。手动停止保留最近一次已回报的统计。详见 `ACCEPTANCE.md`。

## 历史：P1-03 跨 Key 的 Value 搜索（首批已加载范围，性能限制已由上文替代）

工程批次 `0.9.1-local.value.20261228.174930`。用户要求优先做 Value 内容搜索，批量复制和导入增强后排。中栏搜索框下方的「Value 搜索」打开 `ValueSearchPanel.vue`，依照当前查询和已应用的高级筛选取已加载 Key，可再按字面前缀、类型和大小写筛选。单击命中项预览、双击固定标签，不刷新已打开草稿。返回列表保留分页和滚动，搜索词、片段不写入历史。多选期间先退出多选再使用。

`frontend/src/utils/valueSearch.js` 去重后最多 1,000 个 Key，每批 16 个，批间暂停 80 ms。`value_search.go` 校验当前 DB、连接与配置版本，支持只读连接和按请求 ID 取消。`backend/redis/value_search.go` 按字面文本在 Go 中查找六种类型的第一处命中，逐项返回短片段、位置或跳过原因。集合先以 MEMORY USAGE 估算，再分页检查原始数据量和项数；估算无法保证单次回复大小。跨未加载页面的指定范围搜索仍待开发。回归中另修复命令台抢占模板输入焦点。详见 `ACCEPTANCE.md`。

## 历史：Esc 退出多选后清除按钮蓝框（已通过人工验收）

工程批次 `0.9.1-local.focus.20261228.170555`。上批退出多选时主动聚焦多选按钮，触发全局 `:focus-visible` 蓝色描边。本批 `KeyTree.vue` 仅在按钮自身持有焦点时让它失焦，保留列表原有焦点和后续 Tab 导航提示。「⋯」菜单与批量操作窗口的 Esc 规则不变。下一批仍为 P1-01 复制与导入预演增强。

## 历史：Esc 退出多选（本地验证）

工程批次 `0.9.1-local.esc.20261228.164812`。`KeyTree.vue` 在多选期间注册低优先级的 Esc 快捷键，复用多选按钮的退出逻辑，清空勾选和范围起点，焦点回到多选按钮。`shortcuts.js` 先处理已打开的浮层。「⋯」菜单展开时第一次 Esc 只收菜单，松开再按一次退出多选；批量操作窗口仍使用窗口内的按钮关闭。输入框、输入法组合输入和长按重复事件不会误退。后续仍为 P1-01 复制与导入预演增强。

## 历史：「⋯」一级快捷菜单（本地验证）

工程批次 `0.9.1-local.more.20261228.163316`。用户确认上一批其他界面正常，仅要求恢复「⋯」展开的快捷菜单。`KeyTree.vue` 将一级菜单与复制目标窗口分开：一级菜单无标题和关闭按钮，点击外部或按 Esc 收起并保留多选；底部「取消」退出多选。复制目标、删除、TTL、改前缀窗口继续使用窗口内的按钮关闭，保留原动效。下一批仍为 P1-01 复制与导入增强。

## 历史：TTL 指定时间与多选窗口交互

工程批次 `0.9.1-local.dialog.20261228.155900`。用户已确认上一批删除和 TTL 核心功能正常。`TTLEditor.vue` 使用日期控件与独立的时、分、秒输入，单 Key 和批量共用。`KeyTree.vue` 管理多选窗口的进出动效与关闭后的焦点；`BatchKeyDialog.vue` 和更多、复制目标菜单在外部点击、Esc 时保留状态。生产确认框可单独按 Esc 取消。后续复制与导入预演应沿用此交互。下一批仍为 P1-01 复制与导入增强。

## 历史：批量删除与 TTL 预检、执行报告（核心功能已通过人工验收）

工程批次 `0.9.1-local.batch.20261228.142617`。用户已确认改前缀执行报告测试正常。删除和 TTL 从多选栏直接打开 `BatchKeyDialog.vue`。`PreviewBatchKeys` 只读 TTL，`withBatchTarget` 复核连接、DB、配置版本和只读保护。`backend/redis/batch_keys.go` 按单个 Key 读取 `UNLINK`、`EXPIRE` 或 `PERSIST` 回执，整批均明确拒绝未知的 `UNLINK` 命令才兼容回退 `DEL`。预览不锁定同名 Key。`PERSIST` 回执 0 无法区分失效或已永久，报告合并提示。指定时间每批重新换算，过期后剩余项不提交。

三种操作共用 `frontend/src/utils/batchExecution.js`、`BatchResults.vue`、工作区 `_executeBatch` 和 `_batchRetry`。只有成功删除或改名才关闭原标签，TTL 只更新确认成功的倒计时并保留草稿。重查限定原操作及明确失败项；结果未知阻断后续批次与连接写入。验证及包摘要见 `ACCEPTANCE.md`。下一批按 P1-01 完善复制与导入预演。保留当前工作区和新增文件，未经用户另行授权不提交、推送、打标签、发版、替换已安装应用或使用真实 Redis。

## 历史：批量改前缀执行报告（已通过人工验收）

工程批次 `0.9.1-local.outcomes.20261225.142628`。`backend/redis/prefix_preview.go` 逐条解析 `RENAMENX` 响应，`frontend/src/utils/prefixExecution.js` 每批提交最多 200 项。停止时等待当前批次的响应，未提交的项目标为未执行。`PrefixResults.vue` 显示五种结果，可筛选并复制明确失败的清单。报告只在弹窗内保留。重新检查会沿用原连接、DB、前缀和明确失败的 Key，仍需预览和用户确认。出现未知结果时拦截重试。下一步按 P1-01 先扩展批量删除与 TTL。

## 历史：批量改前缀「检查并预览」（本地验证）

`0.9.1-local.preflight.20261225.110444`。在「多选 → ⋯ → 改前缀」中先填写前缀，点击右下角「检查并预览」。`PreviewRenamePrefix` 使用独立 DB 连接分批查询 `EXISTS`，逐项显示可执行、冲突、原 Key 不存在、不匹配和跨槽；修改输入后清空清单。明确点击「执行 N 项」才对可执行项目使用 `RENAMENX`，仍校验配置版本、DB、只读状态、生产确认和草稿。执行后的逐项明细仍待开发。

## 历史：刷新 Key 列表（本地验证）

`0.9.1-local.refresh.20261225.103604`。中栏「高级筛选」左侧增加刷新按钮。`workspace.refreshKeyList()` 保留搜索会话和筛选，重新读取各可见分组第一页，精确查询仍走 `GetKeyInfo`。列表刷新清空批量选区，不打开或重载编辑器。按内存或元素数筛选、排序时，刷新与翻页仅补充当页元数据。前缀操作有已确认的修改时，即使整批返回失败也刷新，并保留失败提示和结果未知保护。预演及逐项结果仍见 P1-01。

## 历史：多选改前缀弹窗（本地验证）

`0.9.1-local.prefix.20261225.094501`。`BatchPrefixDialog.vue` 提供添加和替换两种模式，`utils/keyPrefix.js` 计算默认前缀及匹配项。没有公共前缀时直接显示添加界面。`BatchRenamePrefix` 调用增加模式、DB 和连接版本，提交时校验保存的配置与会话目标。已刷新 Wails 绑定，旧安装包不包含此改动。名称预览仅依据已选 Key，实际执行使用 RENAMENX 跳过已有目标；P1-01 仍需实现服务端冲突和失效预检、逐项结果。

## 历史：P1-02 多 Key 标签工作区（本地验证）

`0.9.1-local.tabs.20261223.144925`，基于 `fc405c3` 和此前的日志、配置目录调整。右侧 `KeyTabs.vue` 与 `KeyTabPane.vue` 按 `stores/keyTabs.js` 分配的 ID 管理最多 10 个标签。已打开的编辑器在当前连接和 DB 内保留；切换连接只缓存标签顺序、名称与固定状态，重新激活时按需重读，避免旧快照覆盖已保存值。`editSafety.js` 负责限定关闭和刷新的草稿范围，写入中仍全局拦截。切库成功后清空旧标签。范围、测试与工程包见 `ACCEPTANCE.md`。

下一批 P1-01 先做批量改前缀预演。现有接口只返回实际改名数量，部分成功时不能假定每个原 Key 都已删除，应继续保留未命中、目标冲突和未确认结果的区别。更新说明继续维护双语 pending。

## 历史：固定使用 ~/.literedis（本地验证）

工程批次 `0.9.1-local.home.20261223.114448`。后续版本直接使用用户主目录的 `.literedis/config`、`.literedis/logs`、`.literedis/updates`，不再探测旧目录或检查迁移标记。存储路径见 `backend/config/storage.go`，新目录无配置时使用默认值，保留配置损坏和中断保存保护。下方首次迁移逻辑仅适用于之前的版本。验证见 `ACCEPTANCE.md`。

## 历史：连接调试日志自动清理（本地验证）

基于 `fc405c3`，工程批次 `0.9.1-local.logs.20261223.094704`。`backend/config/debuglog.go` 按 72 小时及单文件 5 MiB 清理当前日志与一份备份，启动与关闭入口见 `app.go`。中英文说明已进入待发布区，验证见 `ACCEPTANCE.md`。此前的发布授权只适用于 `v0.9.1`。

## 历史：v0.9.1 定版

本批基于 `v0.9.0`，已将配置迁移、自动更新清理、发布说明去重、macOS 图标和共享工作区修复定版到 `frontend/src/changelog.js` 的 `0.9.1` 中英文条目。用户授权此批推送 main 后打并推送 `v0.9.1`。发布状态以 GitHub Actions 和 Release 页面为准，以下为定版前的本地记录。

## 历史：v0.9.0 后可靠性修复、双开验收包和 P2-02

正式基线 `18be629`（`v0.9.0`）。保留工作区已有图标改动，新增可靠性修复、测试和手动试构建，全部仅在本地。先读 `AGENTS.md`、`ACCEPTANCE.md` 顶部及 `FEATURE_ROADMAP.md` 当前队列；以下旧记录只作历史参考。不要 reset、clean 或只复制已跟踪差异；图标生成脚本、摘要校验、双进程及双窗口测试、`testdata/shared-sessions/` 均有未跟踪内容。

- 共享配置：`SyncConnections(previousDB, versions)` 在同一快照内协调客户端并返回列表。`Connect(id, updatedAt, sessionDB)` 中 `-1` 表示默认 DB，已有会话直接建立指定 DB 的连接；`ImportKeysFromFile` 在选择文件后重读配置并检查原客户端和 DB。连接与 SSH 删除在短锁内比对原版本。Wails 三个绑定文件已重新核对。
- 最新工程包 `0.9.0-local.migration.20261222.163602`：首次启动按文件补齐 `~/.literedis/config/` 与 `~/.literedis/logs/`，已有文件优先，旧文件留存，完成后不再同步旧目录。保留 `backend/config/storage.go` 和 `storage_test.go`。Windows 使用 `%USERPROFILE%\.literedis\`，测试要同时隔离 `USERPROFILE`、`APPDATA`。Go 全量 513 通过、5 跳过，迁移专项 race 29 通过；前端单测 189、浏览器专项 36 通过。最新摘要见 `ACCEPTANCE.md`。
- `0.9.0-local.updates.20261222.151937`：自动升级下载目录迁到 `~/.literedis/updates/`，每次更新独立占用，成功清理旧程序及本批下载。`update_workspace.go` 及新增的两份更新测试文件需随工作区保留。Go 全量 504 通过、5 跳过，升级专项 race 16 通过，临时 DMG 替换和失败回滚已验证。测试入口与摘要见 `ACCEPTANCE.md`。
- 上一批 `0.9.0-local.notes.20261221.165458` 包含共享配置修复。更新日志按去掉 `v`/`V` 的完整版本号记录在 `settings.opened_release_notes`，兼容原 `last_seen_version`。日志可显示时即在短锁内判重、落盘，设置页仍可重看。Go 全量及 race 各 497 通过、5 跳过；前端 189 通过；更新日志、设置与双窗口浏览器专项 23 通过。
- 下一步：在干净 Windows 测试环境核验 `LockFileEx`、安装版与便携版 WebView2 双开。P2-02 需工作流在远程可用后才可试跑。未经明确授权不提交、推送、打标签、发布、覆盖安装、访问真实配置或 Redis。后续滚动顺序见路线图，先 P1-02。新增用户可见改动已记在双语 pending，未定下个正式版本号。

## 历史：v0.8.5 正式版定版，暂停新增功能

用户确认将 `v0.8.5-beta.4`（`3ae56f5`）和已本地验证的 P0-01～03 一起发布为 `v0.8.5`，先推送 main 再打标签。双语说明已并入 `frontend/src/changelog.js` 的 `0.8.5` 条目。后续工作以 `FEATURE_ROADMAP.md` 顶部队列与开发记录为准，等待用户恢复开发。下方历史进度与推送授权不适用于新一轮。

## 历史：2026-12-15 五项增量已整合，准备验证 main CI

基线 `b517e8d`，分支 `main`。用户已确认目标版本 `v0.8.5`，本次授权提交并推送 main 以查看 CI，后续发布操作待确认。先读 `AGENTS.md` 和 `ACCEPTANCE.md` 顶部本轮记录；下方原始交接中的「尚未运行」和「待补说明」仅反映接手前状态。

### 接手后修复与复核

- 写入安全：改名、删除在草稿确认前固定连接、DB、Key 与选择序号，复核上下文和切库状态。改名防重复提交、清理请求、忽略旧响应，就地更新搜索会话并保留分页。回归覆盖 RENAMENX 冲突与 TTL、无效 TTL 零请求、缺失 Key、重复 PERSIST 和未知写结果禁止重试。List 重复值按原索引删除，Hash 搜索与汇总同步，迁移取消、短 TTL 和目标文件保护测试已跑。
- 共享配置：存储读改写共用 sidecar 短锁。补两个独立目录的子进程并发测试和锁超时/异常退出测试。活动连接分别记默认 DB 与会话 DB，元数据变更保持当前 DB；传输变更、删除和默认 DB 变更时使旧请求及缓存失效，防止重连恢复旧目标。断连时保留草稿，涉及配置变化的重连、退出需确认。修复本地 API 端口占用时配置已保存但表单版本落后的问题。
- TTL 与筛选：确认后重新计算本地指定时间；批量写入前重新核实选区、筛选、只读、环境及请求代次。MEMORY 被拒绝仍保留长度，不能吞掉同一 pipeline 的后续传输错误。补充生产确认、只读、暗色和中英文 UI 验证。
- 对比：保持独立 DB 只读访问；Stream 同一消息字段稳定排序，测试覆盖多字段、重复字段拒绝和消息加字段的数量预算。对比不保证原子快照。
- `frontend/wailsjs/go/` 已刷新，`frontend/src/changelog.js` 已将本轮功能并入 `0.8.5` 中英文说明，覆盖自 `v0.8.4` 以来的变化。推送前校验命令：`node frontend/scripts/check-release-notes.mjs v0.8.5`。

### 下一步

当前主机 macOS arm64。Go 全量 489 通过、5 项需真实 Redis 的测试跳过，race、vet、前端 174 项单测、lint、Vite 构建通过。Playwright 全量 119 通过、5 项隐藏的收藏界面用例跳过，0 失败。macOS arm64 与 Windows x64 桌面程序均已编译到临时目录。详细验收记录、跳过原因及 Windows PowerShell 复验方式见 `ACCEPTANCE.md`。`.github/workflows/ci.yml` 新增 Windows 配置锁任务，仅本地编辑，尚未远程执行。

优先在隔离 Windows 测试账户执行原生 `LockFileEx` 回归，再做同一用户的安装版和便携版 WebView2 双开验收；两边都应是实现新锁协议的版本。其余待验证项：原生日期控件和导出确认对话框，真实 Redis 兼容性需另行授权。不要用交叉编译、浏览器 mock 或旧测试包替代原生结果。

## 原始交接：2026-12-15 接手前快照

**接手先读本节和 `AGENTS.md`。** 以下 2026-11-25 及更早记录只代表历史阶段，不代表当前构建、测试结果或发布授权。用户要求按优先级本地开发，随后要求先落盘、换 agent 接手。接手时先验证现有实现，不要从头重做或另开远期功能。

### 1. 工作区与边界

- 仓库为 LiteRedis 桌面客户端，Go + Wails v2，前端 Vue 3 / Pinia / Vite。分支 `main`，本轮开始时工作区干净，基线 `b517e8d`，当时与 `origin/main` 一致。所有本轮变更都在**当前本地工作区**，未提交、未推送。新克隆仓库不会带上这些变更。
- 先执行 `pwd`、`git status --short --branch --untracked-files=all`、`git log -1 --oneline`、`git diff --stat`、`git diff --check`。**不要 reset、clean、覆盖或只搬运 git diff**：新增的 Go 接口、文件锁、Vue 组件和多项测试还是未跟踪文件。以接手时的实际文件为准。
- 硬约束：Windows 同一用户的安装版与便携版必须能同时打开并共享配置。不要改成单实例、整段会话持锁或两份互不相干的配置。两个进程的当前 DB、编辑草稿及运行中服务不能互相接管。旧版若未实现锁协议，不承诺能阻止其覆盖写入。
- 仅本地开发和验证，不连接用户的真实服务、不读写真实用户配置、不替换已安装应用。没有提交、推送、打 tag、发布或定版本的授权。Sentinel、Stream 消费组、历史记录扩展、全库扫描后批量修改不在本轮。

### 2. 五项目标与已落盘实现

下列“已写”不等于“已验收”。优先保证写入安全、已编辑内容不丢失、请求不串连接或 DB；沿用只读、生产确认、草稿保护和结果不确定时禁止重试的机制。

| 目标 | 已写入工作区的行为 | 接手入口（相对仓库根目录） |
| --- | --- | --- |
| ① 操作可靠性与迁移 | 单 Key 改名改用 `RENAMENX`，冲突拒绝覆盖；创建、单个和批量 TTL 只允许 `-1` 或正整数秒。List 按原索引及原值校验后删除，搜索缺索引时禁删；Hash 搜索、编辑、删除、计算同步。迁移与回导预检见下。 | `backend/redis/keys.go`、`list_remove.go`（根及 `backend/redis/`）、`frontend/src/components/editor/{KeyEditor,ListEditor,HashEditor}.vue`、`frontend/src/components/keys/CreateKeyButton.vue`、`frontend/src/api/wails.js` |
| ② 安装版与便携版共享配置 | 同目录稳定 `.lock` 文件，Windows `LockFileEx` / Unix `flock`，短锁内重读、修改和保存；连接及 SSH 配置用 `updated_at`，设置用 `revision` 判旧。前端窗口获焦重读，`SyncConnections` / `ReconcileConnection` 处理运行中的连接。**这部分最后接入，优先复核。** | `backend/config/store_lock*.go`、`store.go`、`ssh_profiles.go`、导入/历史相关文件；根及 `backend/redis/` 的 `config_sync.go`；`frontend/src/App.vue`、`stores/{connections,settings,sshProfiles}.js`、`utils/configSync.js`、连接/SSH/设置表单 |
| ③ TTL 增强 | 单个/批量共用永久、时长（秒分时天）、快捷预设和本地指定时间。指定时间在确认后换算并向上取整，最多 9223372036 秒；过期或无效拒绝。批量未全生效时提示复核，不假报全部成功。 | `frontend/src/components/common/TTLEditor.vue`、`frontend/src/utils/ttl.js`、`frontend/src/stores/workspace.js`、`KeyEditor.vue`、`KeyTree.vue` |
| ④ 已加载 Key 高级筛选 | 按类型、TTL、内存、数量筛选和排序。不自动全库扫描。用户显式补充元数据，去重、每批最多 500，停止仅阻止后续批次；切换上下文丢弃旧结果。`InspectLoadedKeys` 固定 DB、10 秒超时、两轮 pipeline；`MEMORY USAGE` 默认采样，String 数量按字节，未知指标 `-1`，已消失 TTL `-2`。 | 根及 `backend/redis/` 的 `inspect_keys.go`、`backend/redis/memory.go`、`frontend/src/components/keys/{KeyFilterPanel,KeySearchBar,KeyTree}.vue`、`frontend/src/utils/keyFilter.js`、`workspace.js` |
| ⑤ 跨连接/DB 只读对比 | 从 Key 编辑器进入，在已连接实例间指定目标 DB 和 Key。`ReadKeyForCompare` 独立读取，不改变工作区 DB。六种类型，JSON 大整数、结构/文本、只看差异及分页。单侧 1 MiB、5000 项、10 秒；不完整、二进制或类型不同不能判为内容一致。 | 根及 `backend/redis/` 的 `compare.go`、`compare_test.go`、`frontend/src/api/keyCompare.js`、`frontend/src/components/editor/KeyCompare.vue`、`frontend/src/utils/keyCompare.js` |

**迁移与导出细节。** 见 `backend/redis/{export,export_json,import_staged}.go`、`app.go`、`tasks.go`、`export_dialog.go`、`backend/config/types.go`。保留 v2 秒级相对 TTL 和原生 COPY；序列化迁移在读取末尾取 PTTL 下取整，剩余不足 1 秒的记录跳过并计数，不能把目标误删或变成永久。对比读取仍应显示 `<1s`。桌面 JSON 导出遇到首个超回导预算的 Key 时用原生问答选择仅兼容项、全部或取消；取消或全部跳过不覆盖原文件。区分导出单 Key 32 MiB / 10 万项、回导 5 MiB / 1 万项与文件 64 MiB 回导上限，保留全部不等于保证能回导。不是跨 Key 一致快照。

### 3. 当前验证记录（截至交接）

- 已确认工具：Go 1.26.12、Wails CLI 2.12.0、Node v24.4.1、npm 11.11.0。已有 `frontend/node_modules`。`go mod download && go mod verify` 最终成功，输出 `all modules verified`。不要为解决缓存问题修改 Go 版本或依赖版本。
- 早先定向 Go 测试在 setup 阶段因模块缓存权限、隔离 HOME 后默认代理超时而退出；随后依赖已下载，但**尚未重跑，当前 Go 编译及测试结果未知**。不要误用历史版本通过记录。
- 前端分项记录：对比与 JSON 11/11、TTL 及生产保护 11/11、列表写保护和请求守卫 10/10；筛选接入时 `npm test` 164/164，相关文件局部 ESLint 通过。各组有重叠，不能相加。最后一次筛选类型排序、隐藏选区防护、不完整响应测试及配置同步改动后，**未全量复跑**。
- `git diff --check` 对当时已跟踪差异通过，不检查未跟踪文件。本轮尚未完成最终差异审查、Wails 绑定生成、Go 全量/race/vet、前端全量 lint/test/build、Playwright、Windows 双开或桌面原生验收。未生成新应用包。

### 4. 接手顺序与验收清单

配置同步最后落盘的 `backend/config/store_sync_test.go`、`backend/redis/config_sync_test.go`、`frontend/src/stores/configSync.test.js` 均未运行。先看已有覆盖再补缺口；特别检查前端 store 与 workspace 循环依赖、获焦刷新和本地保存并发、`updated_at` 与 SSH 内容变化检测，以及 API 设置变化后仅提示本实例重新保存而非自动重启服务。

1. **核实工作区，先跑编译和现有测试，记录第一批失败。** 尤其是 Go 新文件的类型、导入、接口签名和 miniredis 命令支持。检查 `app.go`、`frontend/src/stores/workspace.js`、`KeyEditor.vue`、`KeyTree.vue` 和 `frontend/src/api/wails.js` 的并行编辑是否相互覆盖。只格式化已核实属于本轮的文件。
2. **优先补齐安全回归。** 单独补改名冲突（两侧值和 TTL 不变）、成功改名保留 TTL、空/同名、TTL 为 0 / 小于 -1 / 溢出不触发写入、缺失 Key 不假成功、重复 PERSIST 幂等。`renameCurrentKey` 当前先等待草稿确认才取目标，需在确认前固定连接/DB/Key 并在确认后复核；检查连续回车、请求清理和过时响应。核对 `CreateKey` 老调用方是否仍传默认 0。List 中间项使用 Lua、LPOS（Redis 6.0.6+）及标记回滚，不支持时不能退回按值删。覆盖重复值、分页、Hash 搜索与删除。复跑 `export_restore_test.go`、`export_dialog_test.go`，核对取消、短 TTL、原目标不变及任务统计。
3. **完成共享配置专项。** 检查所有读改写入口（连接、排序、SSH、设置、历史、导入）是否共用锁。补两个真实子进程在临时目录并发保存不同记录、同一记录冲突、已删记录旧表单不复活、锁超时/释放测试。检查 `revision` / `updated_at` 在表单、自动保存、重新打开和排序后是否正确传递，冲突提示不能清空草稿。获焦无变化时不重复断连；名称/只读变化保留当前 DB；传输或默认 DB 变化、删除需断开旧连接并提示，不误操作新目标。外部本地 API 设置变化不能自动启动第二份服务。Windows 两个进程同用户验证，交叉编译不能代替真机。
4. **核对筛选、TTL、对比的集成。** 检查树/平铺、多个搜索会话、分页后过滤、隐藏项不会进入批量写、未知指标不按 0 匹配。补检查 MEMORY 无权限仍返回长度，网络错误不静默当未知。TTL 确认跨过指定时间时不发请求，手测 WebView `datetime-local`。对比不调用写接口、不切库，超限/中断不假报一致；估算内存不是硬性网络字节上限，分页不是原子快照。复核 Stream 同条消息多字段、重复字段和行数预算。检查中英、暗色、只读及生产保护。
5. **接口稳定后刷新绑定、补文档、完成全量验证。** 在根目录运行 `wails generate module`，只保留预期生成差异，检查 `frontend/wailsjs/go/main/{App.js,App.d.ts}` 与 `frontend/wailsjs/go/models.ts` 中 `SyncConnections`、`LRemoveAtChecked`、`InspectLoadedKeys`、`ReadKeyForCompare` 及模型字段。现有 `frontend/e2e/collection-mutations.spec.js` 已写未运行；基于 `frontend/e2e/wails-mock.js` 补上述新增界面与配置同步用例。记录实际通过数、跳过原因、未覆盖平台及剩余风险。

### 5. 建议验证命令（尚待执行）

从仓库根目录分阶段执行，遇错先定位，勿把失败或跳过记为通过。Go 配置初始化会访问用户配置目录，先用原环境确认依赖缓存，再在子 shell 内隔离 HOME 和构建缓存；不要指向用户 Redis。以下为当前 macOS 环境的示例，Windows 原生验收另用隔离测试账户。

```bash
go version && go mod verify
(
  set -e
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/literedis-check.XXXXXXXX")
  gp=$(go env GOPATH)
  gm=$(go env GOMODCACHE)
  export GOPATH="$gp" GOMODCACHE="$gm" HOME="$tmp" GOCACHE="$tmp/go-build" XDG_CONFIG_HOME="$tmp/config"
  unset LITEREDIS_TEST_REDIS7 LITEREDIS_TEST_REDIS3
  go test -count=1 -timeout 300s ./...
  go vet ./...
  go test -race -count=1 -timeout 600s ./...
  GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go test -c -o "$tmp/config.test.exe" ./backend/config
  wails generate module
)
git diff -- frontend/wailsjs
(cd frontend && npm run lint && npm test && npm run build && npm run e2e)
git diff --check && git status --short --branch --untracked-files=all
```

Playwright 默认系统 Chrome，已安装配套 Chromium 时可用 `PW_CHANNEL=bundled npm run e2e`，本地 Vite 端口 5199。真实 Redis 验收默认跳过，仅在另行允许、具备一次性本地测试实例时按 `ACCEPTANCE.md` 执行。不要启动已安装应用做验证。

### 6. 收尾与发布边界

`frontend/src/changelog.js` 的 `PENDING_RELEASE_NOTES` 仍是空占位，**本轮中英文待发布说明尚未补写**。验收后写本轮实际可用的功能和限制，不将新变更塞入既有 `0.8.5` 或更早条目。按 `AGENTS.md`，若将来用户明确授权推送，应先确认版本、核对上一次正式发布以来的差异，登记精确双语条目并实际执行 `node frontend/scripts/check-release-notes.mjs vX.Y.Z`（换成已确认版本）；本轮不做这些发布动作。最终向用户说明验证情况和未覆盖项，未获授权不要提交推送、打标签或替换应用。

---

## 历史交接记录（以下非当前状态）

## 最新补充（2026-11-25，v0.8.4 日志门禁遗漏修复）

- 用户报告v0.8.4 CI失败：上一轮仅更新pending，未登记确切版本，是代理发布准备遗漏。已将本轮双语内容归入精确`RELEASE_NOTES['0.8.4']`，本地工程预览复用该条目，新增该版门禁回归。
- `node frontend/scripts/check-release-notes.mjs v0.8.4`、136项前端单测、lint/build及diff检查通过。未降低或绕过CI门禁。
- 强化AGENTS约定：推送前必须确认准备发布版本并执行对应版本校验；未知版本需主动询问。仅有pending不算完成。已有tag不能擅自移动，旧CI重跑不会自动取得main修复。

## 最新补充（2026-11-25，累计改动提交推送）

- 用户授权将累计改动推送 origin/main，仅推代码，不创建/推送新tag、不发布安装包。
- 最终状态：顶部Tab入口与标签栏暂停；搜索条件收藏入口隐藏、组件/数据保留；环境采用侧栏15px D/T/P标签，移除顶部环境条；保留生产保护、冲突对比、分段查看、诊断和模板功能。
- 推送前验证：135项前端单测、109项浏览器测试通过，5项已暂停收藏入口交互测试显式跳过（隐藏和数据保留测试通过）；Go全量race/vet、lint/build、diff检查通过。
- fetch发现远端已有v0.8.3指向上次提交1af9c64；双语日志补齐该版，当前新增变化归待发布（v0.8.3之后）。不擅定下一版本号。
- 系统钥匙串、原生验收/安装体验仍暂缓；工程应用仍为13:59包，不包含最后隐藏搜索收藏的调整。下方未提交等描述为历史阶段记录。


## 最新补充（2026-11-25，侧栏环境标签与暂停顶部 Tab）

- 按用户反馈移除顶部环境展示条，环境改为侧栏连接行「图标 / 状态点 / D、T、P / 名称」，15×15px圆角小标签，悬停显示完整中英文环境，未指定不显示。生产保护逻辑不变。
- 顶部连接 Tab 暂不开放：隐藏设置入口并停止标签栏渲染，即使旧配置开启也不显示；保留配置与组件便于后续优化。
- 深浅色标签尺寸/顺序、生产保护、连接图标专项浏览器回归及lint/build/diff检查通过。
- 已按要求重新打包 `build/bin/LiteRedis.app`，标识 `0.8.2-local.sidebar-env.20261125.135913`，macOS arm64，本地深度严格签名校验通过，主程序SHA256 `a9fa690726d7cdc7ed4fa7f0302d536877c078158772d3dcaffbf5b756d3c8af`。旧包备份 `/tmp/literedis-sidebar-env-build.6lUbD2/LiteRedis.app`。
- 未启动新包、未替换已安装应用、未操作真实Redis、未提交推送或打tag。下方13:40等包为历史记录。

## 最新补充（2026-11-25，P0 → P2 六项增量功能）

- 用户授权按优先级开发六项功能，不实施钥匙串及原生验收/安装体验，后续另问。计划和边界见 `FEATURE_ROADMAP.md`。
- P0：连接环境字段（未指定/开发/测试/生产），表单/导入导出/复制保留、顶部持续显示连接和 DB。生产批量删除输入 DELETE，TTL/前缀/导入复制目标/Console 非明确只读命令输入 CONFIRM；原只读/CAS/未知结果保护不变。Console 命令识别与后端引号拼接规则一致，防 GET"DEL" 等绕过。
- P0：String/Hash CAS 冲突支持主动三列对比、草稿复制；固定原 DB，只读有界快照，不提供无保护覆盖。Hash 字段 >64KiB 仅返回大小信息（不调用 Lua HGET 复制巨型字段）；缺权限/旧Redis无HSTRLEN明确失败，不做无界降级。
- P1：命名搜索收藏按连接保存 DB/pattern，最近使用排序，一键切库查询受草稿保护；本机localStorage仅记录查询条件，不存凭据。
- P1：大String可按字节跳转/64KiB分页只读查看，跨UTF8界限或二进制用Base64完整保留字节；前后长度/类型检查但不是一致快照。
- P1：连接表单实际分阶段诊断，独立socket/15s上限/按requestID取消；SSH仅用已信任指纹，不自动新增信任；代理DNS与SSH联合阶段如实展示；Cluster仅首seed认证/PING，不宣称全部拓扑健康；复制报告不包含地址/凭据/raw error。
- P2：命令台本机模板、独立占位符参数、安全引用、预览填入不自动执行；拒绝CR/LF/NUL参数，不持久化参数值；保留目标提示及原执行保护。
- Wails绑定已生成，待发布中英日志已同步；135项前端单测、111项浏览器回归、lint/build、Go race/vet、diff检查通过。早期两次运行曾因窗口消失超时失败，停止改动后全量重跑通过。
- 后续按用户要求于13:40打包工程应用 `build/bin/LiteRedis.app`，版本 `0.8.2-local.p0-p2.20261125.134020`，macOS arm64，已含六项功能。本地深度严格签名校验通过，主程序 SHA256 `4fc303fd2a868dd176bbcd40f7f2f605af08d917128b7b8cea567519537e4c00`；旧工程包在 `/tmp/literedis-p0-p2-build.LFBVAn/LiteRedis.app`。
- 打包后重新执行 `go test -race -count=1 ./...` 和 `go vet ./...` 通过；使用测试临时服务/模拟Redis，未找到本机 redis-server，未作真实Redis服务端联调或原生交互验收。未启动新包、未操作真实用户Redis、未替换已安装应用、未提交推送/tag。

## 最新补充（2026-11-25，版本新功能与双语发布说明）

- 用户要求将设置内「安装说明」入口替换为「版本新功能 → 查看新功能」，安装须知保留在安装材料与文档。已接入内置日志，按当前安装版本和界面语言查看，可重复打开；保留快捷键二级菜单。
- `frontend/src/changelog.js` 新增双语待发布日志与 v0.8.2 双语概览；dev/-local 使用待发布预览，正式版按精确版本查找，未知版不冒用最新日志。
- 推送前必须主动维护中英文 changelog，见 `AGENTS.md`。待发布内容定版时登记准确 tag 版本；Release CI 校验该 tag 中英文条目均非空，缺失阻断构建，未改变仅 tag 发布的触发方式。
- 验证：112 项前端单测、83 项 Wails mock Playwright、lint、前端生产构建、Go 测试及 diff 检查通过；发布校验的成功/缺失日志阻断两条路径已验证。原生交互未验收。
- 后续按用户要求于 10:27 重新打包 `build/bin/LiteRedis.app`，标识 `0.8.2-local.release-features.20261125.102758`，macOS arm64，已包含版本新功能入口和双语待发布说明；深度严格本地签名校验通过，主程序 SHA256 `f51a9099e8e016a991ae2fe6e2a543632ed9cdb030b36f8c16284302375608e3`。
- 旧工程包备份在 `/tmp/literedis-release-features-build.nz4WC9/LiteRedis.app`。未启动新包、未替换 `/Applications`、未操作真实配置、未提交/推送或打 tag。下方 09:55 包为历史记录，已由本次新包取代。

## 最新补充（2026-11-25，快捷键二级菜单与工程打包）

- 设置页移除平铺快捷键列表，底部改为「软件说明」，包含安装说明和快捷键指示；「查看快捷键」进入设置内二级页面，顶部/底部返回按钮或 Esc 返回主设置，保留未保存表单。
- 已通过 104 项前端单测、80 项 Wails mock Playwright、lint/build、Go 测试及 diff 检查；原生交互仍待人工验收。
- 按用户要求打包 `build/bin/LiteRedis.app`，标识 `0.8.2-local.software-guide.20261125.095532`，macOS arm64，深度严格 ad-hoc 签名验证通过。主程序 SHA256 `64cb8e2639665e6e8dc43dc75fdb485738c66d14b4b51d475946b22e44878385`。
- 旧工程包与源码 diff 备份在 `/tmp/literedis-software-guide-build.mpIo1e`。未启动新包、未替换 `/Applications`、未操作用户配置、未提交/推送或打 tag。


## 最新补充（2026-11-20，更新检查改用网页重定向）

- 正式版检查更新不再调用 GitHub API：请求 `releases/latest` 后只读取 302 的 `Location`，校验 `github.com` 主机与 `/releases/tag/<tag>` 路径，再做 semver 比较，因此不受每 IP 60 次/小时限制，也不需要 token。
- 更新包下载也不再依赖 release JSON：按发布工作流固定产物名拼接 `releases/download/<tag>/<asset>`，`SHA256SUMS` 直连下载；进度使用 `Content-Length`，完整性仍用 SHA-256 校验。
- 预览版仍走 release 列表；`-local` 工程测试包按稳定通道处理，便于验证新端点；`changelog.js` 内置说明仍优先，避免不必要的网络请求。
- 验证：新增 5 项 Go 测试覆盖跳转解析、404、稳定版无 API 路径、平台资产名和通道选择；`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright、lint/build、`git diff --check` 通过。本机访问 github.com 超时，真实端点未联网验证。尚未提交或推送。
- 已打包工程测试包 `build/bin/LiteRedis.app`（`0.7.5-local.update-redirect2.20261120.141236`，SHA256 `759bdb3f8423d75fa84cb7cee58d4227ab9cbb7d694c13986dda0b4d2036f900`），快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-update-redirect2-build-20261120-141236`；未启动、未替换 `/Applications`。

## 最新补充（2026-11-18，超大 String 只读预览）

- 超过 5MB 的 string 不再先拉取 5MB：后端只读取前 8001 字节，按 UTF-8 字符边界截成前 2000 个字符返回，避免打开几十 MB 的 key 时界面长时间转圈甚至卡死。
- 超大值标记为 `truncated` / `read_only_reason=truncated` 且不生成 `edit_token`；前端 textarea 只读，保存、复制、JSON 格式化和树形预览按钮均禁用，提示明确说明只读，避免复制或保存不完整内容。
- 8KB 到 5MB 之间的值仍走原有完整读取，保持可编辑；5MB 以内的普通值不受影响。
- 验证：新增 1 项后端中文超大值测试，并加强截断/二进制/大小变化预览的浏览器回归；`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright、lint/build、`git diff --check` 通过。尚未提交或推送。
- 已打包工程测试包 `build/bin/LiteRedis.app`（`0.7.5-local.large-key-readonly.20261118.152552`，SHA256 `5b2b6b7db9f9239ba7c59d3e539d2bb3086c38ae8e4fb5654e255ee8251febae`），快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-large-key-readonly-build-20261118-152552`；未启动、未替换 `/Applications`。

## 最新补充（2026-11-18，应用包更新代理默认地址）

- 设置页「应用包更新代理」的地址为空时默认填入 `http://127.0.0.1:1081`：首次打开、点击重置、启用代理后都直接带默认值，不需要手动输入；已经保存过的地址不会被覆盖。
- 默认值仅用于表单回填，仍由用户保存后才写入 `proxy_url`；原有 http / socks5 地址格式校验不变。
- 验证：`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright 浏览器测试（新增 2 项设置页默认值回归）、lint/build、`git diff --check` 通过。尚未提交或推送。
- 已打包工程测试包 `build/bin/LiteRedis.app`（`0.7.5-local.proxy-default.20261118.104614`，SHA256 `f787b8a9f812983edc40a378eb071b28e73c3f9ab73026524a83c5f5fd9fef6c`），快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-proxy-default-build-20261118-104614`；未启动、未替换 `/Applications`。

## 最新补充（2026-11-18，连接图标自定义字符）

- 连接图标内字符可自定义，最多 4 个字符；按每行 2 个显示，2 个字符一行、3-4 个字符两行。留空仍使用连接名称首字。
- 图标底图尺寸不变：侧栏 20px、折叠栏 28px、编辑弹窗预览 34px；自定义多字符自动缩小字号，中文四字两行不会溢出。
- 新增后端 `icon_text` 字段，保存和配置导入时统一清理并截断到 4 个字符；复制连接、配置导出/导入会自动带上该字段。
- 验证：`go test -race ./...`、`go vet ./...`、102 项前端单测、78 项 Playwright 浏览器测试（新增 3 项连接图标）、lint/build、`git diff --check` 通过。尚未提交或推送。
- 已打包工程测试包 `build/bin/LiteRedis.app`（`0.7.5-local.icon-text.20261118.102902`，SHA256 `8ac9d9f4bc3b47da451dd373277f44fe23a0da4c3a6d612fd4d5efa0ececc924`），快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-icon-text-build-20261118-102902`；未启动、未替换 `/Applications`。

## 最新补充（2026-11-17，第三方平台导入实现）

- 第三方平台导入已从入口样式预览升级为可用功能：设置页「第三方平台数据导入」支持 AnotherRedisDesktopManager `.ano`（Base64 JSON，兼容新旧 `{connections, groups}` 与旧连接数组）和 Tiny RDM `.zip`（压缩包内 `connections.yaml`）。
- 流程为选择文件 → 后端解析并在内存暂存（15 分钟、单次令牌）→ 应用内预览确认（文件、可导入数量、跳过明细、注意事项）→ 确认后只新增连接、同组重名自动编号；取消或预览失效会清理暂存，不写配置。
- 按地址去重：`host:port` 相同的连接直接跳过，并在预览中说明“不会覆盖现有连接”；同文件内重复只保留第一条。启用 SSH 时把跳板机路由一并纳入判断，同一 Redis 地址经不同跳板机不会被误判；Cluster 连接缺少单独 host 时使用首个节点地址；预览和确认时都会再次检查。
- 支持普通连接、ACL、只读、DB、分组、Cluster、SSH 账号、基础 TLS 和自定义代理；Sentinel、Unix Socket、双向 TLS、自定义 SNI、SSH Agent、系统代理明确跳过并说明原因。ARDM TLS 保持其原本的跳过证书校验；私钥和 CA 只保存路径，跨机器导入需重新指定。
- 验证：Go 全量竞态与 vet、97 项前端单测、75 项浏览器测试（新增 4 项第三方导入）、lint/build、`git diff --check` 通过。
- 已按用户要求于 17:44 打包至 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.thirdparty-import2.20261117.174429`，macOS arm64，本地 ad-hoc 签名校验通过，可执行文件 SHA256 `f1e800adbe95c4efca648e7696c222b0668e295614bd3931cbdc8447601acd7d`。源码快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-thirdparty-import2-build-20261117-174429`。未启动、未替换 `/Applications`、未操作用户配置、未提交或推送；真实导出文件和原生文件选择器仍待人工验收。

## 最新补充（第三方导入入口样式预览）

- 最新工程包（16:51）已按要求更新为 `0.7.5-local.import-preview2.20261117.165133`，包含已移除「平台 1」小标题的第三方导入预览入口，导入按钮仍禁用。该包现已被 17:44 的 `0.7.5-local.thirdparty-import2.20261117.174429` 取代；当时未启动、未替换 `/Applications`、未操作用户配置或提交/推送。

- 用户仅授权首版入口及样式，未授权实际导入实现。设置页在快捷键说明之后、安装说明之前新增「第三方平台数据导入」，每个平台行只显示平台名称、文件类型提示和禁用的「导入配置文件」按钮（已按反馈移除「平台 1」小标题，后续平台同样不加），明确标注仅样式预览；没有文件读取、解析或配置写入。
- 中英文/深浅色设置页 6 项浏览器回归、lint/build、diff 检查通过，开发者/API 仍默认隐藏且解锁后位于安装说明之后。本次入口未重新打包，当前工程包仍为 `0.7.5-local.ssh-compact.20261117.161449`；待用户确认样式再继续。

## 最新补充（2026-11-17，SSH 账号管理）

- 最新工程包（16:14）：`build/bin/LiteRedis.app` 已更新为 `0.7.5-local.ssh-compact.20261117.161449`，包含 SSH 选择框与 DB Index 等高的微调及之前全部功能。macOS arm64，本地签名校验通过，旧包已备份。未启动、未替换 `/Applications`、未操作真实配置、未提交/推送。下方未打包/旧包说明均为历史阶段记录。

- 16:02 打包后的最新反馈：SSH 选择框 40px 太高，已取消固定高度并与 DB Index 输入框共用尺寸样式；深浅色高度对比回归及 lint 通过。这次微调未重新打包，当前工程包仍为 16:02 版。

- 最新打包状态（16:02）：按用户要求已将界面优化及连接复制打包到 `build/bin/LiteRedis.app`，标识 `0.7.5-local.ssh-copy.20261117.160217`（macOS arm64，本地签名校验通过）。旧工程包已备份，详情见 `ACCEPTANCE.md`。未启动、未替换 `/Applications`、未修改真实配置、未提交/推送；下方“未重新打包”仅为之前阶段记录。

- 最新界面优化：返回 Redis 按钮绿色+返回箭头，SSH 下拉框 40px 高并移除下方管理按钮。主侧栏/连接管理右键均可复制连接：全部配置和分组保留、独立 ID、名称追加 copy，重名递增，成功后打开副本但不自动连接；SSH 账号仍共享。
- 最新验证为 97 项前端单测、71 项浏览器测试、lint/build、Go 竞态测试和 vet 通过。本次优化未重新打包；当前 `build/bin/LiteRedis.app` 为 15:46 的初版 SSH 包，不含界面优化及复制功能。源码仍未提交/推送。

- 新增独立 SSH 账号管理子页面、Redis 隧道账号选择与下拉框新建跳转；旧内联配置迁移、共享账号引用更新、删除保护、独立 SSH 认证测试及导入导出兼容已实现，详见 `ACCEPTANCE.md`。
- 当前前端 95 项单测、63 项浏览器测试和 Go 全量竞态测试通过；新增 10 项 SSH 浏览器回归及配置/本地临时 SSH 服务测试。Wails 绑定已重新生成。
- 本轮未使用真实用户凭据、未打包、安装、提交或推送。`build/bin/LiteRedis.app` 仍为旧工程测试包；不要将源码测试通过视为原生新功能已验收。
- 后续用户要求打包：工程包现已更新为 `0.7.5-local.ssh.20261117.154640`（macOS arm64，本地签名校验通过），旧包已备份；未安装到 `/Applications`、未启动或操作用户配置，尚未提交/推送。构建身份与待测范围见 `ACCEPTANCE.md`。
- 上一轮设置快捷键与隐藏开发者排序、Hash 编辑保存成功静默关闭已推送到 `main` 的 `060695f`，本轮完整浏览器测试确认未回归。

## 最新补充（2026-11-11）

- 安全修复、大 key 导出及 REL-001～008 可靠性改进已完成代码与自动回归，详见 `SECURITY_REVIEW.md`、`RELIABILITY_PLAN.md`。
- 当前验证：95 项前端单测、43 项浏览器测试、lint/build 通过，Go 竞态测试/vet/build 已通过；新增模糊搜索分页显示及加载动画修复，真实用户 Cluster 只读查询三页找到目标 key，修复已打包至工程 `build/bin/LiteRedis.app`，未替换 `/Applications`。真实 Redis 和部分原生实测结果及未完成门禁见 `ACCEPTANCE.md`，不能将下面历史 API 计划的完成状态理解为所有发布验收已完成。
- 正常名称 macOS 本地包已备份安装，用户连接配置未改；本次更新日志补充尚未重新打包。
- 用户授权当前全部改动提交并推送 `origin/main`，不打标签、不发布安装包。后续继续保留工作区修改，不强推或覆盖远端历史。

## 新会话先做什么

1. 阅读本文件和 `API_OPTIMIZATION_PLAN.md`。
2. 执行 `git status --short`，保留当前全部未提交修改，不要 reset、checkout 或回退生成文件。
3. 当前 `API-001` 至 `API-020` 已全部完成，不要重复实施。
4. 后续需求应作为新任务评估，不再沿用本轮已完成计划。

可给新对话的直接指令：

```text
请先读取 PROJECT_HANDOFF.md 和 API_OPTIMIZATION_PLAN.md。保留当前工作区所有修改；API-001 至 API-020 已全部完成，不要重复实施。
```

## 当前项目是什么

LiteRedis 是一个跨平台 Redis 桌面客户端，使用 Wails 将 Go 后端能力绑定到 Vue 前端。

- 桌面框架：Wails `v2.12.0`。
- 后端：Go `1.26.12+`（包含 GO-2026-7052 修复），Redis 客户端为 `go-redis/v9`。
- 前端：Vue 3、Pinia、Vite。
- 连接能力：普通 Redis、Cluster、SSH 隧道、HTTP/SOCKS Proxy、多 DB。
- 数据能力：Key 扫描和搜索，String/Hash/List/Set/ZSet 等类型查看与编辑，分页加载，内置 Redis Console。
- 发布能力：推送 `main` 自动运行 lint / vet / build / 单测及依赖安全检查。推送 `v*` 标签时复用同一套 CI，并校验双语更新说明，通过后才打包并发布 GitHub Release。Playwright 冒烟测试仍在本地通过 `npm run e2e` 运行。

关键调用链：

```text
Vue 组件
  -> frontend/src/stores/*
  -> frontend/src/api/wails.js
  -> Wails 生成绑定 frontend/wailsjs/go/main/*
  -> app.go / update.go 的 App 公共方法
  -> backend/redis、backend/config、backend/ssh
  -> Redis / 文件系统 / GitHub Releases
```

关键入口：

- `main.go`：Wails 应用启动和窗口配置。
- `app.go`：前后端公开 API 汇总层。
- `update.go`：版本检查、下载和更新包校验。
- `backend/redis/`：连接生命周期、Key、Value、搜索、概览和 Console。
- `backend/config/`：连接、设置、窗口状态及 Debug 日志持久化。
- `backend/ssh/`：SSH 隧道和 Cluster 转发。
- `frontend/src/api/wails.js`：前端调用后端的统一包装层。
- `frontend/src/stores/`：连接状态、心跳、DB/Key 上下文和异步响应状态管理。
- `.github/workflows/release.yml`：按 tag 构建三平台产物并发布校验清单。

## 本轮目标和开发依据

本轮目标是审查并优化前端调用后端接口的正确性、并发安全、分页性能、错误传播和状态同步，不重新设计前端界面。

处理依据按以下优先级执行：

1. 用户明确需求和 `API_OPTIMIZATION_PLAN.md` 中的验收标准。
2. 现有 Wails、Vue/Pinia、Go 分层和命名习惯，保持现有功能兼容。
3. 数据安全优先：避免删除失败后误更新 UI、跨连接/DB 串数据、非原子写入和配置损坏。
4. 大数据 Key 使用游标或分段分页，避免一次性读取全集。
5. 网络 I/O 不长期持有全局锁；异步响应写入前必须校验连接、DB、Key 和请求序号。
6. 错误必须区分业务失败与连接失败；连接状态沿用连续两次网络失败后标记异常的规则。
7. 改动范围与测试风险匹配；并发、分页、原子操作、版本和安全逻辑必须有自动化测试。
8. 不处理无关重构，不回退工作区中来源不明或用户已有的修改。

标准开发流程：

1. 开始任务前将计划状态从 `[ ]` 改为 `[-]`。
2. 沿“组件 -> Store -> API 包装 -> App 绑定 -> 后端模块”读取完整调用链。
3. 先补能复现风险的测试，再做最小范围实现。
4. App 公共方法或结构体签名变化后，通过 Wails 构建重新生成绑定，并保留生成文件。
5. 执行对应后端、竞态、前端和生产构建验证。
6. 检查 `git diff` 与 `git diff --check`，确认无意外样式改动和无关文件 churn。
7. 只有验收和验证都通过后才将计划状态改为 `[x]`，并记录日期、修改摘要和命令结果。

## 当前进度

- `API-001` 至 `API-020` 已完成。
- `API-020` 的短期代码、文档和最终 Wails macOS 打包验证均已完成。
- 当前总进度为 `20/20` 完成，没有遗留半成品或未完成验证。
- 计划完成后又补充了 Stream 续页、应用内更新入口、下载超时与清理、架构匹配、默认值一致性及对应测试；发布流水线测试按用户要求未改。

本轮主要结果包括：

- 前端请求绑定连接、DB、Key 和序号，旧响应不会污染新上下文。
- Set/ZSet 重命名、CreateKey、String 保留 TTL 保存改为原子操作。
- Cluster SCAN、List/ZSet 搜索支持可靠分页。
- Redis Manager 的网络 I/O 移出全局锁，心跳不再重叠。
- 配置损坏会保留原文件并创建备份，配置权限收紧为 `0600`。
- 只读接口不再用伪造零值掩盖错误，连接失败计数统一。
- SemVer prerelease、更新包 SHA-256、IPv6 地址和 Console 空参数已修复。

详细逐项记录和涉及位置以 `API_OPTIMIZATION_PLAN.md` 为准。

## 代码风格

- ESLint（`frontend/eslint.config.js`，flat config + eslint-plugin-vue essential）与 Prettier（`frontend/.prettierrc.json`）已接入，发版流程在构建前跑 `npm run lint`，有报错就失败。
- 格式化暂不设门禁：`npm run format` / `npm run format:check` 手动使用，避免一次性重排几十个文件盖掉业务 diff；新文件建议先格式化再提交。
- 交互冒烟用 Playwright（`frontend/e2e`，`npm run e2e`）：跑 Vite dev + 注入假的 `window.go`，覆盖树窗口化滚动、键盘导航、标签拖拽/中键关闭、命令台补全、命令面板搜 key。默认用系统 Chrome，可设 `PW_CHANNEL=bundled` 使用已安装的 Playwright chromium；发布 CI 不再安装浏览器或运行这些测试。

## 已通过验证

```bash
GOCACHE=/tmp/literedis-go-cache go test ./...
GOCACHE=/tmp/literedis-go-cache go test -race ./...
GOCACHE=/tmp/literedis-go-cache go vet ./...
npm --prefix frontend run lint
npm --prefix frontend run build
node --test frontend/src/utils/*.test.js frontend/src/stores/*.test.js
npm --prefix frontend run e2e
GOCACHE=/tmp/literedis-go-cache wails build -platform darwin/arm64 -clean -v 2 -nocolour
codesign --verify --deep --strict --verbose=2 build/bin/LiteRedis.app
git diff --check
```

上述命令均已通过。Go 测试覆盖配置损坏、文件权限、代理脱敏、Redis Lua 原子操作、Cluster/Stream 分页、搜索分页、连接生命周期、Console 解析、SemVer、checksum、更新下载超时与清理、资源架构选择和 IPv6；前端 Node 测试共 8 项。Wails `v2.12.0` 已完成 Darwin arm64 绑定生成、前端生产构建、Go 编译、应用打包和自签名；产物约 16 MB，主程序为 Mach-O 64-bit arm64，深度严格签名校验通过。

## 本轮完成状态

最终打包已于 2026-07-15 在可读取 macOS `sysctl` 的环境完成：

```bash
GOCACHE=/tmp/literedis-go-cache wails build \
  -platform darwin/arm64 \
  -clean \
  -v 2 \
  -nocolour
```

- 命令退出码为 `0`，生成 `build/bin/LiteRedis.app`。
- 应用包约 16 MB，主程序为 Mach-O 64-bit arm64。
- `codesign --verify --deep --strict --verbose=2` 校验通过。
- 本轮计划已全部完成，不再有“唯一未完成事项”。

## 本地调试 API（127.0.0.1）

设置 → 本地数据提取 API（需先在标题连点 5 次进开发者模式）里有三级开关：

| 开关 | 作用 |
|---|---|
| 启用本地 API 服务 | 起 `127.0.0.1:<port>` 的 HTTP 服务，默认关 |
| 允许通过 API 读取 Redis | 打开 `/api/v1/*`，直接查实例概览 / key / 只读命令，默认关 |
| 关闭 Token 校验 | 纯本机自用时可关掉 `Authorization: Bearer`，默认开启校验 |

接口（全部 POST + JSON body，响应统一 `{ok,data,error,elapsed_ms}`）：

- `POST /api/v1/connections`：已连接实例列表（其它接口的 `conn` 用它）
- `POST /api/v1/overview`：`{conn, db?}`
- `POST /api/v1/keys`：`{conn, pattern, cursor, count}`，count 上限 500
- `POST /api/v1/key`：`{conn, key, type?, cursor?, offset?, count?, zset_sort?, stream_start?}`
- `POST /api/v1/command`：`{conn, command}`，只放行只读命令
- `GET /docs`：自带的调试页面（开发者模式下可在设置里一键打开），`GET /openapi.json` 是它的 spec

约束：只监听回环地址、校验 `Host` 必须是 127.0.0.1/localhost/[::1]、拒绝跨源 `Origin`、不下发任何 CORS 头、请求体上限 64KB、并发上限 8、单请求 30s 超时。`db` 参数只用于校验：和连接当前 DB 不一致时返回 409，避免 API 偷偷切库影响界面。

## 更新内容（what's new）维护约定

版本更新后第一次打开应用会弹出「更新内容」弹窗，文案来源有两级：

1. **本地** `frontend/src/changelog.js` 的 `RELEASE_NOTES`：key 是不带 `v` 的版本号（如 `0.7.0`），发布前在文件末尾补一条即可，优先级最高，不依赖网络。
2. **在线兜底**：本地没有对应版本时，读 GitHub Release 说明；说明里只有 `Full Changelog` 时，自动改用「上一个发布 → 当前发布」的提交列表。

约定：

- 只有在明确要求时才更新 `changelog.js`，不要每轮改动都自动追加。
- **开发者功能不写进更新日志**：本地调试 API（`/api/v1`、`/docs`、调试开关等）这类只有开发者自己用的能力，一律不写进 `changelog.js`。
- 开发环境（`AppVersion=dev`）每次启动都会弹，并用 `RELEASE_NOTES` 里最新加的一条做预览，不写入"已读"标记。
- 正式版本弹过一次会写入配置里的 `last_seen_version`，同一版本不再出现。

## 工作区注意事项

- 当前改动尚未提交，包含约 27 个已修改文件和多组新增测试；这是本轮优化成果，不是待清理文件。
- `frontend/wailsjs/go/main/App.js`、`App.d.ts`、`models.ts` 已由 Wails 重新生成，包含 `RenameSetMember`、`RenameZSetMember`、三参数 `SetString`、六参数 `GetValue`、`KeyValue.next_stream_id` 和 `OperationResult.disconnected`，不得回退。
- 本轮范围明确不调整前端视觉样式；前端修改仅用于接口调用、请求守卫、分页和状态同步。
- Keychain 和 Windows Credential Manager 尚未接入。当前只完成文件权限、风险说明和日志脱敏；系统凭据存储属于后续独立迁移任务。
- SSH、Proxy、Cluster、断网和三平台安装器仍建议在真实平台做发布前手工冒烟测试，自动化测试不能完全替代真实网络环境。
