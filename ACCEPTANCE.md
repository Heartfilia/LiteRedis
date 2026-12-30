# 可靠性验收记录

## 2026-12-30 · P2-01 本地操作记录

当前工作区已实现本地操作记录，独立保存于 `~/.literedis/config/operation-history.json`，使用 0600 权限、跨进程锁和 500 条上限。记录包含时间、操作类型、连接与 DB、目标连接与 DB、总数、成功/跳过/失败数量、最终状态和稳定错误码。Key 名、Value、命令文本、连接地址、密码和 SSH 凭据均不写入。读取、搜索、导出、连接测试及 `SELECT` 等会话命令不记录。

### 隔离验证结果

- Go 全量测试通过。新增测试覆盖按连接/DB/结果筛选、清空、敏感字段隔离、500 条上限、部分成功统计及会话命令排除。
- 前端单测 243 项通过，ESLint、Vite 构建通过。Chrome + Wails mock E2E 238 项通过、5 项未开放的搜索收藏 UI 跳过；设置页专项覆盖记录展示、操作类型筛选和清空确认。
- Wails 绑定已重新生成，包含 `GetOperationRecords`、`ClearOperationRecords`、`OperationRecord`、`OperationRecordPage` 和 `OperationRecordQuery`。

### 人工验收

待在临时模拟连接中执行编辑、批量操作及失败/取消操作后核对设置页展示。真实 Redis、生产负载和跨平台原生界面仍不在本批验证范围。

## 2026-12-29 · 中栏工具顺序与面板切换

工程批次 `0.9.1-local.panels.20261229.143903`。搜索框下方从左到右为「Value 搜索」「高级筛选」「刷新」。展开任一面板会收起另一个，当前按钮高亮。再点当前按钮回到普通 Key 列表。收起筛选后保留已应用条件、匹配计数和清除入口，未提交的条件不会自动应用。

### 隔离验证结果

- Chrome + Wails 模拟接口全量 238 项通过、5 项跳过。相关专项 35 项通过，覆盖按钮顺序、高亮、双向切换、再次点击收起、筛选计数、250 px 窄栏、英文深色模式、分页和已有草稿。切到高级筛选或再次点击 Value 搜索会取消当前搜索并忽略迟到结果。切到 Value 搜索会停止后续元数据批次，已发出的批次返回后不会覆盖当前列表。
- 独立 macOS WKWebView 使用本批构建资源和模拟接口，在默认宽度和 250 px 宽度下核对按钮顺序与对齐。两个按钮在浅色主题下展开时底色均为 `rgb(216, 232, 255)`。验证筛选生效后仍可切换、运行中取消、收起后复用原列表；只有主动刷新才新增列表请求。
- 前端单测 243 项通过。Go 全量 556 项通过、5 项真实 Redis 验收跳过。ESLint、Go vet 和 Vite 构建通过，主 JS 分块仍有超过 500 kB 的提示。macOS 双架构、版本、嵌入资源、签名和解压结果已核验。Windows x64 便携包完成交叉编译、资源及解压核验，未实测 Windows 原生界面。

### 人工验收

用户已确认本批中栏按钮顺序、高亮、面板互斥及再次点击收起的交互正常。Value 搜索整体功能和跨平台验收仍单独记录。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `71cb015df317f1814b8cfe63e352dde9854d14b3d72a5309ab5217408eba66e9` |
| `build/bin/LiteRedis-macos-universal.zip` | `cea466d45557090b89a52d4ca3273f091b37e3999802ff52d64b55a2bc882c95` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.panels.20261229.143903.zip` | `c7ce5ff30843768ca4bef471fbeb42c0e2d82f41f3754fffddf41e3172456062` |

## 2026-12-29 · P1-03 Stream 消息字段值 JSON 定位

工程批次 `0.9.1-local.streamjson.20261229.135149`。点击 Value 搜索结果后，右侧按消息 ID、字段名和内容核对已加载的 Stream 消息。JSON 对象或数组可点「查看 JSON」只读预览，弹窗只切换当前消息、当前字段内已保留的匹配。JSONPath 从字段值的根节点开始。外层字段名和普通文本只高亮。未加载的历史消息需手动点「加载更多」。

### 隔离验证结果

- 用 `testdata/shared-sessions` 的 `seed` 建立临时 miniredis 服务 A、DB 2 的 `events:stream`，通过 Go 的 `SearchLoadedValues` 与 `GetValue` 获取结果。编辑器每页一条，先返回 `2-0`，以 `2-0` 为游标加载后得到 `1-0`，无重复。7 组搜索各读取 1,072 字节 Redis 搜索回复。前端核对到 18 处 JSON 节点，其余 4 处为外层字段名或普通文本，均未显示 JSON 入口。
- 独立 macOS WKWebView 加载本批构建资源，用模拟接口回放 Go 返回的分页及搜索数据。验证生产确认和取消、手动加载历史消息、三个字段各自的定位和切换、大整数、原文及模拟剪贴板中的 `$.users[1]["city.name"]`。共 1 次列表请求、1 次搜索、2 次编辑器读取（打开和手动翻页），预览和切换未触发额外读取。
- 前端单测 243 项通过。Go 全量 556 项通过、5 项真实 Redis 验收跳过（Redis 7、Redis 3、ACL、丢失写响应、Cluster），定向 race 专项 29 项通过。ESLint、Vite 构建、Go vet 通过；Vite 仍提示主 JS 分块超过 500 kB。
- Chrome + Wails 模拟接口全量 233 项通过、5 项未开放的搜索收藏 UI 跳过。Stream 专项覆盖相同内容在不同消息和同一消息不同字段中的定位、显式翻页及游标、配置失效、字段名、内容变化、普通文本和变高虚拟列表。
- macOS arm64、x86_64 已核验版本、嵌入资源、兼容 ICNS、签名及 ZIP 解压结果；Windows x64 便携包已交叉编译并核验版本、资源和 ZIP 内容。Windows 原生界面和真实生产负载未验证。

| 查询 | 匹配次数 | 定位结果 |
| --- | ---: | --- |
| `上海` | 6 | 三份 JSON 各两处，分别位于 `$.users[0].city`、`$.users[1]["city.name"]` |
| `city` | 6 | 各自的两个 JSON 属性名 |
| `city.name` | 3 | 含点号的属性名 |
| `5807` | 3 | `$.id`，保留原始数字 `9223372036854775807` |
| `body` | 2 | 仅定位 Stream 字段名 |
| `payload / copy` | 1 | 仅定位含分隔符的 Stream 字段名 |
| `plain text` | 1 | 仅定位普通文本 |

### 待人工验收（仅需隔离模拟服务）

运行 `go run ./testdata/shared-sessions`，使用临时配置连接 A、DB 2。加载 `events:*`，查 `上海`，应有 1 个 Key、6 处匹配。打开 `events:stream`，在右侧点「查看 JSON」，核对标题中的消息 ID 和字段名。弹窗内切到第 2 处并复制路径，关闭后从中栏切到第 3、5 处，依次核对 `1-0 / payload / copy` 和 `2-0 / body`。如果每页只加载一条，查看 `1-0` 前应由用户主动加载更早的消息。无需写入。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `c14197c59b6a6447ae6a6376cebc36384701ff2b32e0929548f5edc2ad56b9ad` |
| `build/bin/LiteRedis-macos-universal.zip` | `4cc375759df4a4364db1898839e26455f3f0b02e887c36c6e5560a189864ca77` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.streamjson.20261229.135149.zip` | `773cdd8b3cdc24f65f4396017f780d4c7602aa0f89c1af87688f91a545c8bde1` |

## 2026-12-29 · P1-03 集合内嵌 JSON 预览与定位

工程批次 `0.9.1-local.members.20261229.114357`。Value 搜索命中已加载并核对的 Hash 字段值、List 元素、Set 或 ZSet 成员时，右侧定位条提供「查看 JSON」。只读弹窗用该成员的完整内容定位，支持树形、原文、复制 JSONPath 和重新定位。弹窗内的匹配切换限于同一成员已保留的片段，中栏同步更新。关闭预览后可用原有编辑入口。此批未扩大搜索范围。

### 隔离验证结果

- 用 `testdata/shared-sessions` 的 `seed` 建立 A、DB 2 的 `members:*` 数据，使用 miniredis 的 Go 搜索及编辑器读取结果核对前端定位。7 组查询每次累计读取 1,255 字节的 Redis 搜索回复。共 35 处匹配核对到 JSON 节点。另 2 处分别落在 Hash 字段名和 ZSet 分数，均未提供 JSON 预览。
- 独立 macOS WKWebView 加载本批生产构建资源，模拟接口回放上述 Go 返回的数据。验证生产确认和取消、四类成员的两处匹配切换、模拟剪贴板收到 `$.users[1]["city.name"]`、大整数和原文一致。共 1 次列表请求、1 次搜索、4 次打开 Key；预览及切换未额外读取 Redis。
- 前端单测 241 项通过。Go 全量 556 项通过，5 项真实 Redis 验收跳过（Redis 7、Redis 3、ACL、丢失写响应、Cluster）；相关 race 专项 27 项通过。ESLint、Vite 构建、Go vet 通过，主 JS 分块仍有超过 500 kB 的提示。
- Chrome + Wails 模拟接口全量 229 项通过，5 项隐藏的搜索收藏 UI 跳过。集合 JSON 专项覆盖四种类型、只读 List 非首页的重复元素、成员内匹配切换、筛选、原文和路径复制、Hash 草稿与冲突及未知结果禁重试。部分转义的测试最初假定树会自动展开；修正为先核对节点折叠状态，再手动展开并确认没有错误高亮或路径，随后全量通过。
- macOS arm64 和 x86_64 各自核验版本和嵌入资源，兼容 ICNS、签名和解压校验通过。Windows x64 便携包已交叉构建并核对版本、资源和 ZIP 内容。Windows 原生界面及真实生产负载未验证。

| 查询 | Hash | List | Set | ZSet | 定位结果 |
| --- | ---: | ---: | ---: | ---: | --- |
| `上海` | 2 | 4 | 2 | 2 | 两个嵌套字段值 |
| `city` | 2 | 4 | 2 | 2 | 两个嵌套字段名 |
| `city.name` | 1 | 2 | 1 | 1 | `$.users[1]["city.name"]` |
| `5807` | 1 | 2 | 1 | 1 | `$.id`，保留 `9223372036854775807` |
| `server` | 1 | 2 | 1 | 1 | `$.server` |
| `42` | 0 | 0 | 0 | 1 | 分数，仅行定位 |
| `profile` | 1 | 0 | 0 | 0 | Hash 字段名，仅行定位 |

### 待人工验收（可用模拟服务）

运行 `go run ./testdata/shared-sessions`，使用临时配置连接 A、DB 2，加载 `members:*`，查 `上海`。应显示 4 个 Key、共 10 处。选择 `members:list`，点「查看 JSON」，本成员为 1 / 2。切到第二处复制路径，关闭后从中栏切到第 3 处，应定位到下标 2 的重复元素。查 `profile` 或 `42` 应只定位外层字段名或分数。无需写入。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `cebd0ef6cd91e2dc21c4e68beb3f9b7f31a0e114d1d529797c8088629bac06d6` |
| `build/bin/LiteRedis-macos-universal.zip` | `01d259cf9fbe5f3dc1e9f0df71b6c321aa73ac2d88d09dfa59deea16b215d6d5` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.members.20261229.114357.zip` | `29ff134a4dd8cd0dbb20bd8db178ec3b30e0b915e627fd2ac83908bc00467f33` |

## 2026-12-29 · P1-03 Value 搜索与 JSON 树联动

工程批次 `0.9.1-local.jsontree.20261229.111655`。从 Value 搜索新打开包含 JSON 对象或数组的 String 时，能核对到一个字段名或标量值的匹配会自动展开祖先、滚动并高亮，定位条显示当前 JSONPath，可点击复制。已有标签保留所选视图；树内筛选和草稿不会被替换。关闭定位后移除临时展开，保留手动展开。重复属性、无效文档、跨节点匹配、部分转义或超出自动展开限制时使用文本核对。集合内嵌 JSON 的节点联动仍待开发。

### 隔离验证结果

- 用 `testdata/shared-sessions` 的 `seed` 在临时 miniredis 建立 A、DB 2 的 `json:profile`。通过 Go 的 `GetValue` 与 `SearchLoadedValues` 获取编辑器原文和每次查询的命中行，送入前端调度、校验及 JSON 定位工具。6 组查询各读取 591 字节 Redis 搜索回复。实测共 8 处匹配，其中 7 处可映射，部分转义 `e0a` 保持文本定位。
- macOS 独立 WKWebView 加载本批生产资源，由模拟接口回放上述 Go 返回的 JSON。验证生产确认和取消、切换两处「上海」、模拟剪贴板收到 `$.users[1].address["city.name"]`、保留大整数、清空树内筛选恢复高亮、切回文本与原文相同。全程 1 次列表请求、1 次搜索、1 次打开 Key，定位和复制均未触发额外读取。

| 按 Redis 原文搜索 | 字符位置（从 1 开始） | 树内定位 |
| --- | --- | --- |
| `上海` | 74、106 | `$.users[0].address.city`、`$.users[1].address["city.name"]` 的值 |
| `city` | 66、94 | 上述两个字段名 |
| `city.name` | 94 | `$.users[1].address["city.name"]` 的字段名 |
| `5807` | 39 | `$.id` 中的 `9223372036854775807` 保留原文 |
| `\u4e0a\u6d77` | 126 | `$.escaped`，树内高亮解码后的「上海」 |
| `e0a` | 129 | 仅命中部分转义，文本中高亮 |

### 回归与构建

- 前端单测 238 项通过；Chrome + Wails 模拟接口全量 220 项通过，5 项未开放的搜索收藏 UI 跳过。JSON 定位覆盖嵌套数组、同文多处、特殊字段名、复制路径、英文深色模式、虚拟滚动、横向滚动、树内筛选、视图切换、原文变化及草稿保护。
- Go 全量 556 项通过，5 项真实 Redis 验收跳过（Redis 7、Redis 3、ACL、丢失写响应、Cluster）；搜索、计量、列表分页与共享会话相关 race 专项 27 项通过。ESLint、Vite 构建和 Go vet 通过，Vite 仍提示主 JS 分块超过 500 kB。
- macOS arm64 与 x86_64 各自核验版本和嵌入资源，兼容 ICNS、签名和解压校验通过。Windows x64 便携包已交叉构建并核对版本、资源和 ZIP 内容。未实测 Windows 原生界面和真实生产负载。

### 待人工验收（仅需隔离模拟服务）

运行当前源码的 `go run ./testdata/shared-sessions`，在临时测试配置中连接 A、切到 DB 2。加载 `json:*`，先不打开 Key，使用 Value 搜索查 `上海`。单击 `json:profile` 后核对第一条路径，点「下一处」并复制第二条路径。树内输入 `server`，切换匹配时应保留筛选，清空后应恢复当前定位。切回文本核对大整数与转义原文。无需写入。原有 `demo:*` 仍为 7 个 Key。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `6219050ee3ceae4a62c7b0b5c9a4a83e0a2ca6a0d1722b231971caabaee3af66` |
| `build/bin/LiteRedis-macos-universal.zip` | `dfb18f49eb648e7788db15ac61f71abf2e0d2327893df935e822f24efa4b2ef0` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.jsontree.20261229.111655.zip` | `5e58b89ccc1f281a59e3769776f04cdd94b198f374728b53f571cd339077f7c7` |

## 2026-12-29 · P1-03 同一 Key 多处匹配

工程批次 `0.9.1-local.multi.20261229.110020`。同一 Key 内各字段、值或成员分别按原文、不重叠计数；按 Key 分组，切换「上一处 / 下一处」同步中栏和右侧的当前片段。每个 Key 最多展示前 20 处，片段数组最多 4 KiB（包含位置、校验值和 JSON 转义，不含 Key 名和外层元数据）。达到上限后继续统计次数。打开 Key 和显式查看 List 命中页是独立的编辑器读取。

### 隔离验证结果

- `TestLoadedValuesMultipleLocations` 使用 miniredis 和六类数据加一个二进制 Key，比对多处命中与无命中时的 Redis 请求，两者均为相同的 56 条命令。覆盖字段名及值同时命中、重复元素、相同分数和同一消息多个字段。`TestValueMatchesLiteralUnicodeAndNonOverlap` 对照原字面匹配语义，覆盖 Unicode 大小写、表情、重复前缀、换行和特殊符号。
- `TestValueMatchesCountAndSizeCaps`：128 KiB 的单字符重复文本共 131,072 处，保留 20 处，片段数组为 2,730 字节。含大量需 JSON 转义字符的 512 字节查询共 128 处，保留 1 处，片段数组为 3,397 字节。
- 用项目 `testdata/shared-sessions` 的 `seed` 创建隔离模拟服务 A 的 DB 2 数据。7 个 Key 按生产限制分为两批，把 Go 的 JSON 结果送入前端调度与定位工具核对。5 组查询分别读取 13,961 字节，保留的 48 个片段均通过位置核对。下表为实测结果。

| 查询 | 命中 Key 数 | 总次数 | 保留片段数 |
| --- | ---: | ---: | ---: |
| `duplicate` | 1 | 2 | 2 |
| `A/DB2` | 7 | 606 | 26 |
| `item 599` | 1 | 1 | 1 |
| `source` | 2 | 2 | 2 |
| `42`（不限类型） | 2 | 17 | 17 |

### 回归与构建

- 前端单测 234 项通过；Chrome + Wails 模拟接口全量 211 项通过，5 项隐藏的搜索收藏 UI 跳过。搜索和定位专项 35 项通过，覆盖打开前切换片段、两侧同步定位、草稿保留、跨页 List 及迟到回复、中文和英文上限提示。
- Go 全量 556 项通过，5 项真实 Redis 验收跳过（Redis 7、Redis 3、ACL、丢失写响应、Cluster）；定向 race 检测 27 项通过。Go vet、ESLint、Vite 构建及 Wails 绑定核对通过。Vite 仍提示主 JS 分块超过 500 kB。
- macOS 独立 WKWebView 加载本批构建资源和模拟接口，验证生产确认、长文本、匹配总数、Hash 两侧切换且无额外请求、退出后清除定位。macOS arm64 和 x86_64 版本、嵌入资源、兼容 ICNS、签名及 ZIP 解压校验通过；Windows x64 便携包完成交叉编译与资源及解压核验。未实测 Windows 原生界面或真实生产负载。

### 待人工验收（可用模拟数据）

运行 `go run ./testdata/shared-sessions`，选择模拟服务 A、DB 2，加载 `demo:*`。查询 `duplicate`，切换第 1、2 处，右侧 List 应在下标 0、2（行号 1、3）间切换。查询 `A/DB2`，List 应标明命中 600 处、只展示前 20 处。保留未保存草稿后切换片段，输入应保留。无需连接真实 Redis 或执行写入。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `0e43ebe48d4e24b1ade445768cfba2e98e93a8cd570007c0fa6252595bae5cba` |
| `build/bin/LiteRedis-macos-universal.zip` | `131964f202c046fa7d136a51a814ec1447a47e6ac9eaff1ac1b2bbf2b5cee810` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.multi.20261229.110020.zip` | `c0ed5c6cef2b321d2cc66a7c2df658be44f6434441274489aae180710a5fbc8a` |

## 2026-12-29 · P1-03 Value 搜索结果定位

工程批次 `0.9.1-local.locate.20261229.102632`。单击搜索结果，右侧核对当前内容并滚动、高亮首处匹配。可重新定位或关闭高亮。新打开的长 List 直接读取命中页，非首页只读；已有标签保留原页。当前内容无法核对、有草稿、成员筛选遮住目标或处于 JSON 树视图时显示提示和搜索时的片段。

### 隔离验证结果

- 前端单测 232 项通过。Chrome + Wails mock 全量 206 项通过，5 项未开放的搜索收藏 UI 跳过。包含 16 项原有搜索测试和 14 项新增定位测试，覆盖六种类型、长文本、中文和表情、换行、重复列表项、同分成员、滚动定位、已有草稿及筛选、JSON 树切换和返回列表。
- Go 全量 553 项通过，5 项真实 Redis 验收跳过；搜索、计量、列表缓存和共享会话相关 race 专项 24 项通过。`TestLoadedValuesListJumpReadsOneFreshPage` 使用本机 miniredis 检查两次目标页读取，实际 LRANGE 范围分别为 180–199 和 580–599。首次读取绕过之前的顺序分页缓存，能看到下标 199 的更新；越界请求被拒绝。Go vet、ESLint、Vite 构建和 Wails 绑定核对通过。Vite 仍提示主 JS 分块超过 500 kB。
- 独立 macOS WKWebView 加载本批构建资源并模拟接口，验证生产确认和取消、累计读取量、含 CRLF 和表情的长 String 滚动高亮且不抢焦点、Hash 值的定位、返回后清除高亮且无额外 SCAN。macOS 两个架构分别验证版本和嵌入资源，兼容 ICNS、签名和解压校验通过。Windows x64 便携包完成交叉构建、资源及解压校验，未验证 Windows 原生界面或真实生产负载。
- 只定位每个 Key 首处命中；除 List 外的集合只在右侧当前已加载的行中定位。核对依据为编辑器当前内容，不自动刷新已有标签。校验值仅在展示时辅助核对行和片段，不用于写入。JSON 树节点联动仍待开发。打开 Key 和显式翻页属于编辑器读取，不计入搜索预算。

### 待人工验收（可与上一批一起验证）

使用 `go run ./testdata/shared-sessions` 的模拟服务 A、DB 2，加载 `demo:*`。在尚未打开 `demo:list`、每页 20 项时查 `item 599`，单击应看到下标 599、第 600 行及高亮。点「从头查看」，再点同一命中项，原页保留，点「查看命中页」可跳转。查 `source` 可核对 Hash 与 Stream 字段名，限定 ZSet 查 `42` 可核对分数。在临时测试连接中保留一个未保存的 String 草稿，查 `A/DB2` 并点击该 Key，草稿应保留且仅展示搜索片段。无需写入。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `15849c1f7cac55a0098dd4aea95f2d923a88e5f5f9060875bdfffad72d196eeb` |
| `build/bin/LiteRedis-macos-universal.zip` | `f63bd689417707ff45cb727e637f6e8d7832b2e641b69c406ed8806e7c27f245` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.locate.20261229.102632.zip` | `6344897edf16718d2826bafba03fbf3d1b30cb507524ebf7164fb2deaed49b72` |

## 2026-12-29 · P1-03 Value 搜索性能保护

工程批次 `0.9.1-local.budget.20261229.094859`。以下限制替代首批的统一上限。只读搜索的范围仍为已加载且通过筛选的 Key，不自动读取后续页。生产连接每次搜索需确认连接名称、DB、范围和预算。

| 环境 | Key 数上限 | 每批最多 | 初始等待 | 单 Key 内容 | 单次累计读取 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 开发 | 1,000 | 16 | 80 ms | 128 KiB | 32 MiB |
| 测试、未指定 | 500 | 10 | 150 ms | 128 KiB | 16 MiB |
| 生产 | 100 | 5 | 300 ms | 64 KiB | 5 MiB |

### 隔离验证结果

- `go test -count=1 -v -run '^TestValueSearchProductionBudget$' .`：子进程用独立临时配置和本机 miniredis，保存标记生产的只读连接。100 个 String 各 64 KiB，查询均不匹配。第 15 批后累计 4,923,405 字节；第 16 批在 5,242,880 字节处中断，保留 75 个未命中，25 个未完成。确认缺失、环境不符、数量超限、批次重复或错序均在访问 Redis 前被拒绝。模拟慢回复后批间等待从 300 ms 增到 600 ms，下一批恢复为 300 ms。中途断开搜索连接后，主浏览连接仍可用。
- `TestSearchMeter*`：双节点模拟 Cluster 合计读到 40,000 字节的测试额度即停止；并发短读返还额度、刚好读完、未命中、二进制、集合、超时、断线及手动取消均有覆盖。Go 全量 552 项通过，5 项真实 Redis 验收跳过（Redis 7、Redis 3、ACL、丢失写响应、Cluster）；搜索、比较、独立连接及共享会话相关 race 专项 20 项通过。`go vet ./...` 通过。
- 前端单测 225 项通过。Chrome + Wails mock 192 项通过，5 项未开放的搜索收藏 UI 跳过；其中 Value 搜索专项 16 项通过。覆盖生产重复确认、取消零搜索请求、配置切换、过滤后数量、读取量显示、慢响应提示、预算与异常停止、旧批次结果保留。ESLint、Vite 构建和 Wails 模型核对通过；主 JS 分块仍有超过 500 kB 的提示。
- 独立 macOS WKWebView 使用生产构建资源及模拟接口，验证确认框、取消后零搜索请求、再次确认、读取量、中文高亮、位置、跳过原因、预览和返回列表无额外 SCAN。macOS arm64 / x86_64 各自核验版本和嵌入资源，兼容 ICNS、签名和 ZIP 解压校验通过；Windows x64 便携包已交叉编译并核验版本、资源及 ZIP 内容。Windows 原生界面和真实生产负载未验证。
- 统计口径：累计搜索连接在 TLS/SSH 解封装后读到的 Redis 协议回复，含连接初始化、元数据和协议开销。手动停止显示最近一次已回报的统计。预算不能约束服务端已发出的在途数据、已执行的命令或客户端峰值内存。集合内存估算可能偏小，搜索结果不保证同一时刻的快照。

### 待人工验收（可选用模拟服务，无需真实 Redis）

使用 `go run ./testdata/shared-sessions` 的模拟服务 A，临时连接标记为生产、只读，选择 DB 2，加载 `demo:*`。查 `A/DB2`，取消应保留输入；再次提交应重新确认 7 个 Key、5 MiB 和 64 KiB。确认后应分两批完成，命中 7 个并显示累计读取量；返回列表后原分页和右侧草稿保留。仅用模拟配置即可复核，勿改真实连接的环境标签。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `4b2ab3fea494c8ce9200ea73bda645febf15eaa721c7695f31e0168d6584a92a` |
| `build/bin/LiteRedis-macos-universal.zip` | `22d864e7fa75fe6a7052b4c9a978273cc82cc8b8ff0a2e1b28a39d8b2bdea4f7` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.budget.20261229.094859.zip` | `45540c287eb9e7bb8b243c5805e7430bd7e302aa7e58fbe5530464b916610bf7` |

## 2026-12-28 · P1-03 Value 内容搜索（已加载范围）

工程批次 `0.9.1-local.value.20261228.174930`。退出多选后，在中栏搜索框下点击「Value 搜索」。仅在提交后分批读取当前已加载并通过已应用筛选的 Key，合并分组去重。可按字面前缀、类型及大小写筛选。每个 Key 显示首处匹配及短片段；未命中和未能检查的 Key 分开统计。返回列表保留原分页和滚动位置。停止搜索保留已完成批次，切换连接、DB 或范围后旧结果失效。

- 前端单测 220 项通过。Chrome + Wails mock 全量首轮 185 项通过、5 项跳过、1 项命令模板测试超时。记录显示模板名进入了命令台；修复命令台延迟聚焦并增加回归用例后重跑，全量 187 项通过，5 项未开放的搜索收藏 UI 跳过。包含 11 项 Value 搜索用例，覆盖显式提交、跳过原因、安全高亮、草稿、取消、分页、合并去重、滚动位置、切库和配置变化等。
- Go 全量 542 项通过，5 项真实 Redis 验收跳过；搜索、比较、分页读取和共享会话相关 race 专项 16 项通过。验证六种类型、UTF-8 位置、字面匹配、600 行 List 的下标 599、超限、只读、权限和取消。ESLint、Vite 构建、Go vet、Wails 绑定核对通过。Vite 仍提示主 JS 分块超过 500 kB。
- 隔离 macOS WKWebView 加载本批生产资源，使用模拟接口验证中文高亮、字段位置、跳过原因、单击预览和返回，未额外触发 SCAN。已核验 macOS 双架构、版本、嵌入资源、签名及解压结果；Windows x64 便携包完成交叉构建和解压核验，未验证 Windows 原生界面。未使用真实 Redis。
- 人工复核：如使用 `testdata/shared-sessions` 模拟服务 A 的 DB 2，加载 `demo:*` 后查 `A/DB2`，查看多种类型的命中；限定 List 查 `item 599`，应显示下标 599。单击预览、双击固定并确认已有草稿保留。较多 Key 时可停止并在返回列表后核对原有分页。无需写入。
- 范围：单次最多 1,000 个 Key，每批最多 16 个，查询最多 512 字节。每个 Key 内容检查上限 128 KiB / 1,000 项，集合需能查询 `MEMORY USAGE`，估算超过 256 KiB 跳过。采样无法保证单次集合回复大小；结果并非一致性快照。跨未加载页的搜索尚未实现。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `103b653840dfe226b8dc0ec0ecb0142aca4c3150bd66f30f862260114a4b8a4f` |
| `build/bin/LiteRedis-macos-universal.zip` | `6dccf6096843c2d3ba7a8da572fce2474679c7e40d01373480a49b34eac78306` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.value.20261228.174930.zip` | `ede0748e0be25bc7ac8facd101d9e7a3687256cf5e2912dddfc982eea598af5e` |

## 2026-12-28 · Esc 退出多选后清除按钮蓝框

工程批次 `0.9.1-local.focus.20261228.170555`。原先按 Esc 退出后按钮已是 `aria-pressed=false`，但主动聚焦触发了 `:focus-visible` 蓝框。现在仅当多选按钮自身持有焦点时让它失焦。焦点原在 Key 列表时仍保留在列表，之后使用 Tab 导航到多选按钮仍可看到焦点提示。

- 修改前复现 3 个焦点问题场景，修改后均通过。Chrome + Wails mock 专项 47 项通过，覆盖多选、批量操作、改前缀、标签与冒烟测试。独立 macOS WKWebView 加载本批生产资源，模拟按键验证空选区、勾选后退出、菜单优先级、无按钮描边、列表焦点保留和 TTL 预览保护，未触发写入。
- 前端单测 215 项通过；Go 全量 536 项通过、5 项真实 Redis 验收跳过。ESLint、Vite 构建、Go vet 通过。macOS 双架构、资源、版本、签名及解压包已核验。Windows x64 便携包完成交叉构建和解压校验，未实测 Windows 原生界面。
- 人工复核：点击多选后直接按 Esc，或勾选 Key 后按 Esc，操作条和按钮蓝框应同时消失。使用 Tab 重新导航到按钮，仍应显示键盘焦点提示。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `5f80fda6d17c9b50409f90247ae67bf98786697c273c535eee26dfc1490c8214` |
| `build/bin/LiteRedis-macos-universal.zip` | `5313d1fcb4f26aefcbc022e6e26cc528d015ed69f8e9934e403d3aa53ebcc5d0` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.focus.20261228.170555.zip` | `6c74a561d7bad04db30ee7b9bf7ab14ff012a8f4c13c96005d299945599498fa` |

## 2026-12-28 · Esc 退出多选

工程批次 `0.9.1-local.esc.20261228.164812`。在 Key 列表中按一次 Esc，收起多选操作条、清空勾选和范围起点，焦点回到多选按钮。「⋯」菜单打开时第一次 Esc 只收起菜单，松开后再按一次退出多选。批量操作窗口沿用窗口内按钮关闭的规则。

- 已用 3 个场景复现旧版无法按 Esc 退出，修复后全部通过。覆盖空选区、勾选后退出、再次开启、菜单优先级、长按、搜索输入、命令面板及批量 TTL 窗口。隔离 macOS WKWebView 加载本批前端资源并模拟按键，验证退出、焦点、菜单优先级、重复按键和 TTL 预览保护，未触发写入。
- 前端单测 215 项通过；Chrome + Wails mock 全量 175 项通过、5 项未开放收藏 UI 跳过；Go 全量 536 项通过、5 项真实 Redis 验收跳过。ESLint、Vite 构建、Go vet 通过。已核验 macOS 双架构、资源、版本与解压后签名；Windows x64 便携包完成交叉编译与解压校验，未实测 Windows 原生键盘交互。
- 人工复核：多选几个 Key，按 Esc 后重新开启多选，应显示已选 0 个。再打开「⋯」按一次 Esc，勾选应保留，再按一次才退出多选。全程无需执行写入。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `e114beb3a140ec103a7e6c21ef97d93df432263ab4848c929ce93d8f114c517d` |
| `build/bin/LiteRedis-macos-universal.zip` | `9968deda6f5d2a2291db502fbdae3c51d0a32d118db81dc3f9a83bb95cc6eb86` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.esc.20261228.164812.zip` | `83add95b934b31103bfb960e7cd45873618c9043615ff94cf3694fa8c7ef0dfe` |

## 2026-12-28 · 恢复「⋯」一级快捷菜单

工程批次 `0.9.1-local.more.20261228.163316`。用户确认其他窗口交互正常。「⋯」恢复紧凑列表和原来的上弹效果，去掉标题与关闭按钮。点击外部或按 Esc 收起并保留选区；底部「取消」仍退出多选。复制目标、改前缀、删除、TTL 窗口继续保留关闭按钮、动效和外部点击保护。

- 先用新增用例复现一级菜单有标题与关闭按钮，修复后 Chrome + Wails mock 专项 44 项通过（批量操作、改前缀、增量功能与冒烟）。验证点击外部、Esc、焦点恢复、保留 3 个选中 Key 以及复制目标窗口不会误关。前端单测 215 项通过；Go 全量 536 项通过、5 项真实 Redis 测试跳过。ESLint、Vite 和 Go vet 通过。
- 已核验 macOS 双架构、应用身份、内嵌资源、应用及解压包签名。Windows x64 便携包完成交叉编译、资源与解压校验。未操作真实 Redis，未实测本批原生桌面交互。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `fed51bcf674e34d08b173d5dddd962a9b337073f710cf3c10685575dadf2dcb1` |
| `build/bin/LiteRedis-macos-universal.zip` | `99c3e4025d3d3ae3d6af20b450b4bd1d61a0b5ec31e71ad63fd96ccfe9d731be` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.more.20261228.163316.zip` | `9603e2eb6cdfaefda6b3ebb399bd9cbe3e7c2c1e0689f17308a06470a9a38b11` |

## 2026-12-28 · 指定时间输入和多选窗口交互

工程批次 `0.9.1-local.dialog.20261228.155900`。用户确认前一批删除和 TTL 核心流程正常。本批仅调整交互：单个和批量 TTL 使用独立的日期、时、分、秒控件。多选的删除、TTL、改前缀、更多和复制目标面板使用窗口内的按钮关闭。外部点击、Esc 保留输入、预览和报告；生产确认仍可按 Esc 取消。面板打开 180 ms，关闭 120 ms，跟随系统减少动态效果设置。

- 临时配置和模拟服务：前端单测 215 项通过，Chrome + Wails mock 全量 172 项通过、未开放收藏 UI 5 项跳过。覆盖连续输入六位数字、无效秒数、编辑后预览、保留异常筛选和报告、外部点击、Esc、焦点恢复、进出动效、退出过程禁用面板。Go 全量 536 项通过，真实 Redis 验收 5 项跳过。ESLint、Vite 构建、Go vet 通过。
- 独立 macOS WKWebView 使用非持久化数据和模拟接口加载本批前端生产资源。脚本输入 `2035-03-15 18:24:53`，核对焦点、外部点击、Esc、预览和退出过渡，写入次数为 0。系统日历实际弹出和收起、桌面端动画手感待人工复核。已验证 macOS 双架构、版本、资源和解压后签名；Windows x64 便携包仅交叉构建和解压校验，未更新安装包。
- 人工复核不需要执行写入：打开「设置 TTL → 指定时间」，选日期后点时、分、秒，确认日历收起，时间输入不再弹出日历。打开「删除」或「改前缀」，试点外部并按 Esc，核对预览或输入保留，再用 × 关闭并观察开关动效。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `f8f839c11f9d96464ad5615f641fc48840a2bb343fa82c232ffc40df1fbc7f9d` |
| `build/bin/LiteRedis-macos-universal.zip` | `fc0dac82fb314dbec41c94b5efc14fc78d3f737015c9e3284e7423d8883f948e` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.dialog.20261228.155900.zip` | `265a9f10e19fede3666c4a748f9c16b19692bb28cdfc169b016fc8288bb99a7e` |

## 2026-12-28 · 批量删除与 TTL 预览和逐项结果

工程批次 `0.9.1-local.batch.20261228.142617`，仅使用临时配置、模拟服务和隔离数据。用户已确认上一批改前缀执行报告正常。本批删除与 TTL 待原生桌面人工验收。

- 前端单测 215 项通过；Chrome + Wails mock 全量 169 项通过，5 项未开放收藏 UI 跳过。删除与 TTL 新增 8 项浏览器专项。覆盖取消零写入、失效与永久跳过、生产输入确认、部分成功后列表刷新、重查失败清单、停止和未知写入保护。205 项 TTL 停止场景成功 200 项、未执行 5 项；丢失删除回执场景结果未知 200 项、未执行 5 项。单测另验证部分成功的标签与草稿、指定时间在生产确认期间到期，以及跨批剩余 9 秒、4 秒、到期停止。
- Go 全量 536 项通过，真实 Redis 7、Redis 3、ACL、丢失写响应和 Cluster 共 5 项跳过；批量、前缀与共享会话等 race 专项 27 项通过。ESLint、Vite 构建、Go vet 通过；已重新生成并核对 Wails 绑定。macOS 双架构、应用身份、版本、兼容 ICNS、嵌入资源和解压后签名已核验；Windows x64 仅交叉构建和便携 ZIP 校验，未更新安装包。未验证原生 WebView 交互。
- 人工验收：用可丢弃的测试 Key，先试「多选 → 设置 TTL → 检查并预览」，查看当前 TTL；改为永久并复查时已永久项应跳过。保留右侧未保存草稿，检查确认后草稿仍在。再试「多选 → 删除 → 检查并预览」，先取消核对零写入，再确认删除；执行后仅关闭成功删除的标签。预览不加锁，同名 Key 被重建时操作会作用于重建后的 Key。停止不会回滚已完成的操作。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `9662b3a085f9f86d94d0dfca1b921ec2e21996624f16248e1b078f4387517a96` |
| `build/bin/LiteRedis-macos-universal.zip` | `89301238c8f2c08b5c7ff9db4c297d5e5362566f6e16ee390e0f9cb27c6bc812` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.batch.20261228.142617.zip` | `1801f0706b48f590bff046e64c574939564aecc9db5c13cfa73bf7973bb98ec8` |

## 2026-12-25 · 改前缀逐项结果与停止后续批次

工程批次 `0.9.1-local.outcomes.20261225.142628`。原弹窗执行后显示原 Key、目标 Key、状态和原因。预检排除项计入跳过，已提交但没有可靠回执的项计入结果未知，尚未提交的项计入未执行。每批最多 200 项，停止后保留已完成的改动。可在关闭前复制失败清单，报告不落盘。

- 模拟验收：选择 `old:a`、`old:b`，预先创建 `new:b`，将 `old:` 改成 `new:`。执行后应显示成功 1、跳过 1，原有的 `new:b` 保留；跳过项的标签与草稿应保留。另可在预览后用第二个模拟客户端删除其中一个源 Key，执行后应看到对应的失败行。重新检查失败项时不写入，只有另行确认才执行。结果未知时不提供直接重试。
- 前端单测 210 项通过，Chrome + Wails mock 专项 27 项通过（改前缀 12、分页 8、标签 7）。205 项停止场景中只提交第一批，报告显示 200 项成功、5 项未执行。Go 全量 528 项通过，5 项真实 Redis 验收跳过；前缀及共享会话 race 专项 13 项通过。ESLint、生产构建、Go vet 通过。已核对 Wails 结果模型。macOS 双架构、应用与解压包签名及嵌入资源已核验，Windows 便携版仅交叉构建及资源核验，原生 WebView 交互待实测。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `c8e523be738144ea3eb230094f240b109a70208410d80442b3142c6ea08128e8` |
| `build/bin/LiteRedis-macos-universal.zip` | `5640113fa72b9fe396c0a6a13aa892bef888b968940a737730ecfe33b838c476` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.outcomes.20261225.142628.zip` | `4f45c5dcbd7fbf147dab15e9e42b2d59867bdee8da22212ab31ad6a52c882104` |

## 2026-12-25 · 批量改前缀「检查并预览」

工程批次 `0.9.1-local.preflight.20261225.110444`。原版弹窗只有本地名称示例和「确认修改」。新版通过「多选 → ⋯ → 改前缀」进入，右下角的「检查并预览」在输入有效时启用。检查用单 Key `EXISTS` 分批读取，每批最多 200 项，单次最多 5,000 项且原名和目标名称合计不超过 8 MiB。预览不读取 Value、不改名。

- 人工验收：在模拟服务中选择 `old:a`、`old:b`，预先准备 `new:b`，将 `old:` 替换为 `new:`。检查后应显示 1 项可执行、1 项目标已存在；勾选「仅显示异常项」只显示 `old:b`。取消后两项原名和原选区应保留。修改前缀后需重新检查；只有点击「执行 1 项」并通过相关保护检查后才会改名。已有目标不会被覆盖。
- 前端单测 205 项通过；Chrome + Wails mock 专项 43 项通过，含 10 项批量改前缀交互。Go 全量 525 项通过、5 项真实 Redis 验收跳过，前缀与共享会话 race 专项 10 项通过；ESLint、生产构建、Go vet 通过。模拟服务覆盖只读检查、目标在预览后出现、配置变化、超限与后续批次读取失败。跨槽判断使用本地测试，未连接真实 Cluster。
- macOS 双架构、签名、解压签名、版本和内嵌资源、Windows 便携版交叉编译及内嵌资源校验通过。原生 WebView 交互仍待人工验收。执行后仍显示汇总，未增加逐项执行报告。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `287487dc07708d7e180670be14cfc2c92a306662f556807567e62d53cf9645f6` |
| `build/bin/LiteRedis-macos-universal.zip` | `d507eda8db23faad33fa1f4b86b25ec9bcdbc779b57fe0f25c3d5fe9468a6e7b` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.preflight.20261225.110444.zip` | `868bfe8cd25d31ab29045dd5974bb483cb79c1407713fcb1af390f41c169baee` |

## 2026-12-25 · 刷新 Key 列表与改前缀部分失败

工程批次 `0.9.1-local.refresh.20261225.103604`。在模拟环境中先复现两个问题：加载第二页后没有刷新入口；前缀修改返回 `success: false, affected: 1` 时仍显示原名。修复后，同一组用例均通过。

- 中栏「高级筛选」左侧刷新按钮按当前搜索重新获取第一页，重置列表滚动位置和批量选区，保留右侧标签与草稿。合并模式逐组刷新；精确查询只重新读取 Key 信息。筛选展开时采用面板内的有效条件，按内存或元素数筛选、排序时仅补充当页元数据。
- 批量改前缀有已确认的修改时，即便整批失败也会重新读取列表，保留失败提示。用 `user:a` 和 `user:b` 测试，仅第一条改成 `client:a` 时，无筛选列表应显示 `client:a` 和 `user:b`；搜索 `user:*` 时只显示仍匹配的 `user:b`。刷新不会重试写入或解除结果未知的拦截。
- 前端单测 204 项通过。Chrome + Wails mock 全量 156 项通过、5 项未开放搜索收藏界面用例跳过，包含分页、筛选和批量改前缀专项。Go 全量 520 项通过、5 项真实 Redis 验收跳过，ESLint、Vite 构建和 Go vet 通过。已校验 macOS 双架构、应用和 ZIP 解压后签名、版本及内嵌资源；Windows 便携版已交叉编译并核对资源，未原生运行。原生 WebView 操作待人工验收。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `50f3ac28aa0db314d864f860d901b073e3cfd7d83da8f75b8ca54e6d179ae95b` |
| `build/bin/LiteRedis-macos-universal.zip` | `c8fd49c2067fe0fca5f1d48f870efd3b3f7a7defe1b2b06ab863e1e45efa54f3` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.refresh.20261225.103604.zip` | `a44a2cc34ce8c6e6e7ee9abb48b7071773cfb654f109c9fcd14297bc03e1cec7` |

## 2026-12-25 · 修复多选「改前缀」无法输入

工程批次 `0.9.1-local.prefix.20261225.094501`。先用 `order:1` 和 `user:2` 复现原问题：菜单消失后直接显示「前缀不能为空」。修复后点击「多选 → ⋯ → 改前缀」打开独立弹窗，焦点在新前缀。没有公共前缀时默认添加，有公共前缀时建议替换；原前缀可以手动修改。预览展示匹配数和最多 5 个名称示例，执行时通过 `RENAMENX` 跳过已有目标。按 Esc 取消应保留原选区，不写入。替换 `user:` 为 `customer:` 时，匹配项应变为 `customer:2`，`order:1` 不变。

- 前端单测 199 项通过，Chrome + Wails mock 专项 31 项通过（含 6 项前缀操作测试）；Go 全量 520 项通过，5 项真实 Redis 验收跳过。前缀及双进程 race 专项 5 项通过，ESLint、Vite 构建、Go vet 通过。Wails 绑定已刷新。隔离双进程与模拟服务验证了添加、替换、跳过已有目标、TTL 保留、切库和其他窗口修改只读配置时禁止提交。
- macOS 双架构、应用及 ZIP 解压签名和嵌入资源已校验，Windows 便携版仅交叉编译并核对嵌入资源。本机缺少 NSIS，未更新 Windows 安装包。尚未进行原生 WebView 交互验收。

| 工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `0ae9e1e8ec278f8ac56df0ca661b65aa65f32092dbbf27cc6c3db0320f607eaa` |
| `build/bin/LiteRedis-macos-universal.zip` | `e1040e74a32a8674a7f2b0f7ecca4d53266d4a1f33ea96defd1013cb2eb6494a` |
| `build/bin/LiteRedis-windows-x64-portable-0.9.1-local.prefix.20261225.094501.zip` | `3c64ccc9668692d5132ca8a30f3f2b7d5ebcef63645533a23d6318a65927edfc` |

## 2026-12-23 · P1-02 多 Key 标签工作区

工程批次 `0.9.1-local.tabs.20261223.144925`。同一连接和 DB 下单击预览，双击、Cmd/Ctrl+单击或编辑后固定；最多同时打开 10 个 Key。拖动排序、中键关闭、右键批量关闭、Cmd/Ctrl+W 与原生关闭事件使用相同的草稿保护。切换连接后按需重读，切库成功清空旧标签。人工步骤见 `testdata/shared-sessions/README.md`。

- 初次专项暴露最近访问列表在两次点击之间挤动树行，以及未知写入提示覆盖标签。已延迟最近访问区布局更新，将提示移入右栏正常布局。覆盖两个独立草稿、虚拟 List 滚动与 ZSet 输入、Hash 弹窗与添加行分别确认、慢响应、同名 Key、只读、写入中与结果未知、主题语言和拖放。
- 前端单测 197 项通过；Chrome + Wails mock 全量 146 项通过、5 项未开放搜索收藏 UI 跳过。补充 Hash 弹窗用例并细化确认范围和部分改名处理后，相关专项 60 项通过（含 7 项标签用例，与全量有重叠）。ESLint、Vite 生产构建、Go vet 通过；Vite 有主包超过 500 kB 的提示。隔离 Go 全量含临时 DMG 519 通过，真实 Redis 7/3、ACL、丢失写响应和 Cluster 共 5 项跳过。
- macOS 两个架构和 Windows EXE 均逐一核对版本和内嵌前端资源，macOS 应用及解压包深度严格签名校验通过，使用兼容 ICNS。Windows 安装包解出的 EXE 与便携版一致，ZIP 内 7 项摘要通过。原生 WebView 的中键、拖动与快捷键仍需实机复核；Windows 仅交叉构建，未进行原生双开测试。

| 本批工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `4d4fea41ada8bc48884273d48cf2c9124c1cae9eff7c1d4d2a814cadf14a67ab` |
| `build/bin/LiteRedis-macos-universal.zip` | `5850b6d7ee66fffbd6614f17e68783693d5478e7bd7ec22a907c28e344cfa31b` |
| `build/bin/LiteRedis-windows-x64-0.9.1-local.tabs.20261223.144925.zip` | `a8eff724b3e3f625e994107b0379278c991f64c0e28239da21b21745c05468e8` |

## 2026-12-23 · 固定使用用户主目录

工程批次 `0.9.1-local.home.20261223.114448`。配置、SSH 主机指纹、API 令牌及窗口状态只使用 `~/.literedis/config/`，日志和更新缓存分别在 `logs/` 和 `updates/`。不再检查旧配置目录、读写 `.migrated-v1` 或扫描系统临时目录清理历史下载。旧目录中独有的配置需要用户自行转移。本节取代下方旧版的首次迁移流程。

- 使用隔离目录复现并修复三项行为：空主目录自动引入旧数据、异常标记妨碍已有配置读取、清理更新时删除目录外的历史下载。新目录内损坏文件与中断保存备份仍阻止覆盖。两个独立子进程验证共享配置、API 令牌、日志和独立 DB。
- Go 全量 519 通过、5 项真实 Redis 验收跳过。首次 race 构建与前端资源更新重叠，前端构建完成后重跑相关 race 31 项通过。Go vet、更新说明 12 项单测、Playwright 双窗口及更新说明 12 项、前端生产构建通过。Windows 与 Linux 配置测试程序已交叉编译，未原生执行。

## 2026-12-23 · 连接调试日志保留与大小限制

工程批次 `0.9.1-local.logs.20261223.094704`。应用启动时和运行期间每小时检查 `~/.literedis/logs/connection-debug.log` 及 `.old`，按记录时间清理超过 72 小时的数据。多行堆栈随所属记录一起处理。写入前计算大小，每份最多 5 MiB，只保留一份轮转备份。日志使用独立短锁，轮转失败时跳过本次写入。

- 隔离日志复现旧逻辑的两种越界：测试上限为 300 字节，普通追加达到 387 字节，模拟轮转失败后达到 356 字节。修复后两项通过。另覆盖超长中文、跨时区时间戳、72 小时边界、虚拟时钟下空闲清理与停止、历史大文件及两个独立进程共写 80 条记录。
- Go 全量 519 通过、5 项真实 Redis 验收跳过；相关 race 专项 11 项连续 3 轮通过，Go vet、前端更新说明 12 项单测、生产构建通过。macOS 通用包和解压签名通过，Windows 安装包内程序与便携版相同，Windows/Linux 未做原生运行验证。仅使用临时目录与模拟数据。

## 2026-12-22 · 首次启动迁移配置

工程批次 `0.9.0-local.migration.20261222.163602`。使用临时 HOME、USERPROFILE 和系统配置目录。`~/.literedis/config/` 存储 `connections.json`、`window.json`、`ssh_known_hosts.json` 和 `api_token`，`~/.literedis/logs/` 存储当前和轮转日志。运行时锁重新建立，SSH 私钥保持原路径。旧文件保留，成功写入 `config/.migrated-v1` 后不再从旧目录导入。

- 迁移测试验证逐字节复制、保留新目录已有文件、异常中断时不留下半份配置、修复后重启补齐、已删除数据不被旧副本恢复、损坏配置拒绝写入。两个独立子进程同时从旧目录首次启动，专项连续 3 次通过；另验证本地 API 使用迁移后的令牌。
- Go 全量（含临时 DMG）513 通过、5 项真实 Redis 验收跳过；迁移相关 race 29 通过。前端 189 项单测、36 项 Chrome + Wails mock 专项（含迁移失败时不启动向导）、lint、Vite 构建、Go vet、actionlint 通过。
- macOS 通用包的两种架构、内嵌资源和签名及 ZIP 解压签名通过；Windows 安装包解出的 EXE 与便携版相同，ZIP 内 7 个文件摘要校验通过。Windows 与 Linux 测试程序已交叉编译，尚未原生运行。Windows 验收包的 `check-sessions.cmd` 现覆盖首次迁移，隔离 USERPROFILE 和 APPDATA。

| 本批工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `1a2b0f99fc14e56beb0de20e7c0004f9a2f7ef043e5a8f860331b814991d0926` |
| `build/bin/LiteRedis-macos-universal.zip` | `f2c521969b71ec82db0d5576d528b13793421ca96ffde6fb76297e146da2b747` |
| `build/bin/LiteRedis-windows-x64-0.9.0-local.migration.20261222.163602.zip` | `c9204529d27550daf65c8a75c7042a1808d62ffc76cafda40703170ab15d2a1e` |

人工复验：在隔离账户中使用旧版保存模拟连接并退出，首次启动新版检查诊断路径、连接、SSH 账号、设置和命令历史。修改或删除模拟连接后重启，确认变更保留且旧文件未改。Windows 安装版与便携版应一起升级，迁移后旧程序的修改不会同步到新目录。下方旧批次的路径和摘要仅供追溯。

## 2026-12-22 · 自动升级目录与旧版清理

工程批次 `0.9.0-local.updates.20261222.151937`。更新下载和校验使用 `~/.literedis/updates/`，Windows 为 `%USERPROFILE%\.literedis\updates\`。每次下载独立建目录，使用中的目录即使超过 24 小时也跳过。支持清理旧系统临时目录下匹配命名的过期下载。只删除已知的升级文件，保留其他内容。最终替换在安装盘暂存，成功后移除本次旧版；macOS 和 Linux 不再写入临时脚本。

- 临时 HOME、模拟应用、`LR_DMG_FIXTURE=1`：Go 全量 504 通过、5 项真实 Redis 验收跳过，升级专项 race 16 通过，`go vet ./...` 通过。macOS 用真实 `hdiutil` 创建、挂载、卸载测试 DMG，执行临时应用替换并核对旧版、下载目录与暂存目录已移除；另模拟第二次移动失败，确认旧版恢复。启动新应用的动作由测试替身接管。缓存用例覆盖 48 小时的活动目录、废弃目录、符号链接和无关文件。
- 前端更新日志 12 项单测、更新及暂缓重启 3 项 Playwright 回归、生产构建和 actionlint 通过。macOS 两个架构、内嵌资源、签名及解压签名已核对；Windows 安装包解出的 EXE 与便携版字节一致。Windows PowerShell 接管、Linux 桌面升级未原生运行；两平台测试程序已交叉编译，Linux 替换脚本在 macOS 上以临时文件验证。

| 本批工程测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `e5193242ff7facf77f48602ab6e985983c5082e402b020af30a27843132665a5` |
| `build/bin/LiteRedis-macos-universal.zip` | `001e76b7260cc8c92a0f81f89243959a033de89f39c34143f701adf5fc092cc3` |
| `build/bin/LiteRedis-windows-x64-0.9.0-local.updates.20261222.151937.zip` | `dd2b845665855b6f2bf9116348fb7896c8b4992b2f905b41734efd1f4af88701` |

## 2026-12-21 · 更新日志只自动打开一次

最新工程包 `0.9.0-local.notes.20261221.165458`。旧版自动提醒比较 `v0.9.0` 与 `0.9.0` 时不相等，且仅在关闭弹窗时标记。新逻辑在取得非空内容后，用共享配置短锁检查并记录 `settings.opened_release_notes[完整版本号]`，忽略前缀 `v`/`V`，保留预览版与本地批次后缀。兼容旧 `last_seen_version`，保存设置不覆盖标记。共享配置写入失败时使用当前 WebView 的本地记录。`dev` 仍每次预览。

- Chrome + Wails mock：修改前复现 4 项失败（含远程标题 `vv9.9.9`）；修复后更新日志 10/10、设置与双窗口 13/13 通过。覆盖弹窗未关闭直接重启、旧标记、跨版本切回、另一进程先打开、配置写入失败、无内容后续重试、首次向导和手动重看。
- 独立临时配置：`TestSharedStoreTwoInstances` 两进程使用带与不带 `v` 的同一个版本，仅一个获准自动打开。Go 全量及 race 各 497 通过、5 项真实 Redis 验收跳过；前端 189 项单测、lint、生产构建、Go vet、Wails 绑定比对通过。
- 已核对两个 macOS 架构和 Windows 内嵌版本、前端资源、macOS 签名和 ZIP 解压签名。Windows 安装包解出的程序与便携版一致，验收 ZIP 内 7 个文件摘要校验通过。Windows 原生交互仍待实机验证。

| 最新测试入口 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `8340c102b7eb1c98b8f6225effa43d89387a9179542745d5379589e6990b0109` |
| `build/bin/LiteRedis-macos-universal.zip` | `09241db3131a3f3bf47c931ba772a96327567025a2b941e236bb0ab61454220c` |
| `build/bin/LiteRedis-windows-x64-0.9.0-local.notes.20261221.165458.zip` | `25f1e2d4492129ed5e8390ec9087c1009caeb366756afb445015161427d6005d` |

人工复验：在隔离测试账户完成首次使用向导。看到本批次更新日志时直接退出，重启同一批次应不再弹出；「设置 → 查看新功能」仍能打开。下方固定路径的旧摘要仅供追溯。

## 2026-12-21 · v0.9.0 后共享配置复验与手动试构建

基线 `18be629`，工程包 `0.9.0-local.shared.20261221.150601`。在 macOS 27 arm64 使用临时 HOME、APPDATA、XDG_CONFIG_HOME 和模拟服务，清除真实 Redis 验收变量。未运行已安装的应用。最终工作区的实测结果如下。

| 项目 | 结果与证据 |
| --- | --- |
| Go 1.26.12 | `go mod verify`、`go vet ./...` 通过；`go test -json -count=1 -timeout 300s ./...` 与 `go test -json -race -count=1 -timeout 600s ./...` 各 496 通过、5 跳过、0 失败（按测试和子测试结束事件统计）。跳过 Redis 7 / 3、ACL、丢失写响应、Cluster，未连接真实 Redis。 |
| 共享配置及导入 | `TestSharedStoreTwoInstances` 验证锁竞争、超时、进程退出释放锁、并发写入与旧版本拒绝。本机为 `flock`。`TestSharedAppSessions` 在不同目录启动两个独立 Go 子进程，共用临时配置和 miniredis，验证 DB 2/5、只读、旧连入与删除拒绝、API 端口冲突和原服务存续；注入文件选择回调，在选择期间切库或让另一进程设为只读，均未启动写入任务。最终专项连续 3 次通过。 |
| 重连与缓存 | 两个模拟实例同 ID、DB、Key，旧实现翻第二页返回 `old server`；已知类型及自动探测两条路径均复现并修复。客户端与 DB 同锁获取，分页缓存匹配客户端身份。`TestConnectForDBNeverPublishesDefaultOnFailedRestore` 模拟 SELECT 被拒绝，确认没有默认 DB 客户端对外可用，再次连接仅写到指定 DB，连续 3 次通过。 |
| 前端 | `npm test` 189/189，`npm run lint` 和 `npm run build` 通过。`npm run e2e` 最终 132 通过、5 跳过、0 失败，跳过项均为暂未开放的搜索收藏 UI。Chrome + Wails mock 验证双窗口草稿、旧表单、只读、重连取消、Set 弹窗、切库和失焦零写入。Vite 主分块仍有体积提示。 |
| Wails | 2.12.0 隔离快照生成绑定，`App.js`、`App.d.ts`、`models.ts` 忽略生成器行尾空白后完全一致。`time.Time` 仍有生成器提示；表单保留原始时间字符串。中英文待发布说明各 6 条，工程版本可离线预览。 |
| 桌面产物 | macOS 通用包 `lipo` 显示 `x86_64 arm64`，`com.wails.LiteRedis`，兼容 ICNS 摘要与图标版一致。工程包、ZIP 解压结果均通过 `codesign --verify --deep --strict`（本地临时签名）。Windows Wails + NSIS 3.13 交叉打包；7-Zip 解开安装包得到的 x64 `LiteRedis.exe` 与便携版字节相同。两个 macOS 架构和 Windows 程序逐一核对版本及内嵌前端文件。 |
| 试构建 P2-02 | CI 和 Release 工作流通过 actionlint 1.7.12（未集成 ShellCheck、Pyflakes）；本地用临时材料验证 5 组版本输入、五文件 SHA-256 正例和篡改、空文件、包缺失、重复摘要、摘要缺失、文件名错配 6 组拒绝。未触发远程任务。 |

### 本地测试入口与摘要

| 项目内路径或包内文件 | SHA-256 |
| --- | --- |
| `build/bin/LiteRedis.app/Contents/MacOS/LiteRedis` | `59ed5d8b20547de6b68306bf0a613ccee7a41a9b52f574dcda00aab728f727c1` |
| `build/bin/LiteRedis-macos-universal.zip` | `5d1f2a2a4e388f3a39296320f1050b07d07c1fa3a405050aa897ded38a7ce5d7` |
| `build/bin/LiteRedis-windows-x64-0.9.0-local.shared.20261221.150601.zip` | `0089ba3e073f1bd1aff42e8cfd6a7143957d6f72329702c0d2439a6c7aa915fd` |
| Windows `LiteRedis.exe`（便携版及安装包内应用） | `6c5b402edc08ac5666c6acdb6bce3c909ccb977873daf04cd6f1be84b9b0ed8b` |
| Windows `LiteRedis-amd64-installer.exe` | `3b15e3928b1bf3c426a381eadeb39838ea45087bcced63311b64090f1e970e05` |

### 还需实机验证

1. **优先 Windows**：在没有旧安装或真实配置的 Windows 虚拟机完整解压验收 ZIP（已解压核对其中 7 个文件的 `SHA256SUMS`）。先运行 `check-sessions.cmd`，再运行 `LiteRedis-Demo.exe`。同一测试用户启动安装版和便携版，按包内 [README.md](testdata/shared-sessions/README.md) 验证。模拟服务的 macOS 版已实际启动，按 RESP 读取 A/B 各 DB 0、2、5，六种类型和 TTL 均符合预期；Windows 版只做了交叉编译。源码运行命令：`go run ./testdata/shared-sessions`。
2. 本机没有 Windows/WebView2；`LockFileEx`、原生双开、安装升级卸载及 PowerShell UI Automation 脚本都未执行。历史 `v0.9.0` 的 [Windows 锁测试](https://github.com/Heartfilia/LiteRedis/actions/runs/50010869489/job/154159902055) 仅对应已发布代码。手动试构建需工作流进入远程默认分支后从 Actions → Release → Run workflow 启动。检查四个构建产物组及 `checksums`，确认 `Create GitHub Release` 被跳过。
3. 本机构建使用 Command Line Tools，未验证完整 Xcode 26+ 的 `Assets.car` 或 macOS 15、26 真机图标；Windows/Linux 原生标题栏、原生文件对话框和日期控件仍需对应平台复验。共享锁只协调遵守相同协议的进程，刷新按获焦触发，跨时点数据对比和迁移不提供原子快照。

## 历史：2026-12-15 五项增量 · 本地工作区 b517e8d 之后

本轮在 macOS arm64 上运行。Go 进程使用临时 HOME，取消 `LITEREDIS_TEST_REDIS7` / `LITEREDIS_TEST_REDIS3`，仅用测试替身、临时目录和本地模拟服务。浏览器使用 Playwright + 系统 Chrome + Wails mock。所有结果对应未提交的源码；未启动已安装客户端。

| 检查 | 实际结果 |
| --- | --- |
| Go 1.26.12 | `go mod verify`、`go vet ./...`、`go test -race -count=1 -timeout 600s ./...` 通过。`go test -json -count=1 -timeout 300s ./...` 按含 Test 的结束事件统计（含子测试）：489 通过、5 跳过、0 失败。跳过 Redis 7 / 3 单机、ACL、丢失写响应和集群原生验收。|
| 连接诊断测试 | 曾在并行构建中复现 TCP 阶段过早取消。测试改为模拟端读到首个协议字节后再取消，保留原阶段、关闭及两秒上限断言；定向 50 次通过。|
| 共享配置 | `TestSharedStoreTwoInstances` 把测试程序复制到 `installed` / `portable` 两个目录，通过管道同步子进程，走各自的 `os.UserConfigDir()`。验证两边路径一致、各新增一条、同版本编辑只有一方成功、删除后旧表单不能复活、持锁超时和强制结束持锁子进程后恢复写入。另覆盖命令历史、SSH、设置 revision、排序、会话 DB 及断连。**本机实际执行的是 flock。** |
| 前端 | `npm run lint`、`npm test`（174/174）、`npm run build` 通过。Vite 提示主 JS 分块超过 500 kB。|
| Playwright | 最终全量 `npm run e2e`：119 通过、5 跳过、0 失败（共 124）。5 项为原有暂未开放的搜索条件收藏 UI。首次 Hash 回归被计算浮层遮挡，改为先收起再操作并重新展开核对汇总；首轮全量中英生产保护用例在切库时注入了不可见选区，改为先加载搜索会话再选中两行，保留输入验证、取消零写入和确认后仅一次写入断言。|
| Wails 2.12.0 | `wails generate module` 成功，核对 `SyncConnections`、`InspectLoadedKeys`、`LRemoveAtChecked`、`ReadKeyForCompare` 及模型字段。生成器提示 `Not found: time.Time`，时间戳按原有 JSON 字符串传递。去除生成器引入的空白行和 runtime 权限噪声。|
| 桌面编译 | 临时目录内 `go build -tags desktop,production` 生成 Mach-O arm64 和 Windows PE32+ x64，另交叉编译 `./backend/config` 测试程序。macOS 直接链接初次缺 `UTType`，设置 `CGO_LDFLAGS='-framework UniformTypeIdentifiers'` 后成功，Wails 有 AppKit 弃用警告。未签名、未打包、未安装。|

### Windows 复验入口（未执行）

`.github/workflows/ci.yml` 新增 Windows 独立任务，已本地校验 YAML，未触发远程 CI。也可在 Windows 隔离测试账户、仓库根目录运行以下 PowerShell。测试不会安装应用，`APPDATA` 仅在当前进程临时修改：

```powershell
$old = $env:APPDATA
try {
  $env:APPDATA = Join-Path $env:TEMP ("lr-config-" + [guid]::NewGuid())
  go test -count=1 -timeout 120s -v -run '^TestShared' ./backend/config
  if ($LASTEXITCODE -ne 0) { throw 'Shared store regression failed' }
} finally { $env:APPDATA = $old }
```

以下桌面验收仍需要 Windows + WebView2，在干净虚拟机同一测试用户下使用含本轮锁协议的两个构建，不能以 Windows 编译或上述测试程序通过替代：

1. 安装版与便携版分别先启动，交换次序复测。确认两个独立 PID、两个可交互窗口，诊断展示同一 `%APPDATA%\LiteRedis\connections.json`。只用虚构配置，禁止使用真实账户或用户服务。
2. 两边分别新增不同配置、切到对方窗口，核对刷新和重启后的记录。并行编辑同一连接、SSH、设置，后保存的旧表单应提示冲突、保留输入；另测删除后旧表单、排序与命令历史交错，配置文件应能重新解析。
3. 在隔离的 Redis 模拟服务上验证两窗口选择不同 DB；改名/只读不切库、不清空未保存草稿。修改传输参数、SSH 内容、默认 DB 或删除连接，旧窗口获焦应断开并提示，不能把旧选区或草稿写入新目标。验证一个窗口退出不影响另一个。
4. 本地 API 使用测试端口，另一个窗口获焦只提示变化，不自动启动或接管；端口冲突应明确报告。验证 WebView2 本地日期时间输入、原生 JSON 导出两次问答、取消和全部跳过时原文件内容不变。

### 仍有限制

共享锁只协调使用相同协议的进程。对比与迁移按 Key 分页，不保证跨时点一致；相同数量的原地更新可能无法检测，内存估算不限制单次网络回复大小。Stream 按消息 ID 和字段名对比，不比较字段排列，重复字段拒绝判为完整。Redis 实机、Windows `LockFileEx` 和两款原生桌面端交互仍未覆盖。

## 历史记录（2026-11-11，以下授权及结果不适用于本轮）

本轮以验收和修复为主，不改集群概览入口、不扩功能。用户于 2026-11-11 授权将当前全部改动提交并推送到 `origin/main`，不打版本标签、不发布安装包。测试包不是发行包，原生人工验收尚未全部完成。

## 已通过与未覆盖

| 层次 | 结果与范围 |
| --- | --- |
| 前端 | 104 项单测；80 项 Playwright 浏览器测试（含 12 项 SSH 账号管理、6 项连接复制、8 项设置页、4 项第三方平台导入、3 项连接图标、27 项可靠性、6 项分页/加载回归）；lint / build |
| Go | `go test -race ./...`、`go vet ./...`、`go build` |
| Redis 7.2.6 / 3.0.7 | String/Hash/List/Set/ZSet 导入、默认跳过和显式覆盖、完整内容与 TTL 读回；String/Hash CAS、普通集合编辑、批量 TTL/删除；7 支持 COPY，3 明确不支持；Stream 仅在 7 测试 |
| Redis 7.2.6 ACL | EVAL / 临时 key 权限拒绝、脚本内部 HMSET/PEXPIRE/PERSIST/RENAME 拒绝保留目标值和 TTL；DEL 清理失败返回临时 key 且保留过期时间 |
| 真实网络 | TCP 代理在 RPUSH 执行后丢弃回复；结果未知、固定 DB 4、实际只写入一次，不自动重放 |
| 三节点 Cluster | 临时构建 key 同槽；缓存拓扑变化时 ASK/MOVED 返回重定向错误，不跟随写入 |
| macOS arm64 | Wails 原生包构建成功；隔离配置启动、WebView 渲染已观察。交互未通过完整验收 |

真实验收为明确列出的路径，不代表穷举所有故障。没有执行真实 OOM/maxmemory 淘汰、崩溃恢复或完整原生任务取消验收；不承诺 Lua 回滚、取消已发脚本或一致性快照。跨连接复制共用的 staged 写入已真实验证，完整 UI 跨连接复制流程仍需人工读回。

本轮真实 ACL 暴露 `ERR ACL failure in script` 格式，已保守归类 `partial_possible`。macOS WebView 未实现浏览器 confirm/alert 回调，因此改为应用内异步确认；默认取消、Esc、焦点循环、重复请求和保存中关闭已有浏览器回归。最新退出策略：有已连接 Redis 才弹确认（无草稿也确认，有草稿合并一次提示）；无连接直接退出，不提醒断线草稿，但保存中仍阻止。Cmd+W 仅关闭 key 并保护草稿；macOS File / Close Key 使用原生快捷键桥接。**所有浏览器测试使用 Wails mock，不等同原生窗口或文件对话框测试。**

## 可复现命令

### 更新检查改用网页重定向（2026-11-20）

- 正式版 `CheckLatestRelease` 不再请求 `api.github.com`：改为请求 `https://github.com/Heartfilia/LiteRedis/releases/latest`，不跟随跳转，只读取 302 的 `Location`；校验主机必须是 `github.com`、路径必须是 `/releases/tag/<tag>`，再用 tag 做 semver 比较。该路径不受未认证 API 每 IP 60 次/小时的限制，也不需要 token。
- `StartUpdate` 不再拉取 release JSON 资产列表：按 `.github/workflows/release.yml` 的固定产物名拼接 `releases/download/<tag>/<asset>`，`SHA256SUMS` 同样直连下载；资产大小未知时用响应 `Content-Length` 计算进度，安装包完整性仍由 SHA-256SUMS 校验。
- 预览版（如 `-beta`）仍走 release 列表，保证 beta 用户能收到测试版；`-local` 工程测试包按稳定通道处理，便于直接验证新端点；本地 `changelog.js` 仍优先于网络说明。
- 新增 5 项 Go 测试：合法/异常跳转解析、404、稳定版无 API 路径、各平台资产名与下载地址、`-local`/beta 通道选择。
- 验证：`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright、lint/build、`git diff --check` 通过。本机访问 github.com 超时，真实端点未联网验证，重定向逻辑通过 httptest 覆盖。
- 已打包工程测试包到 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.update-redirect2.20261120.141236`，macOS arm64，本地 ad-hoc 签名校验通过，可执行文件 SHA256 `759bdb3f8423d75fa84cb7cee58d4227ab9cbb7d694c13986dda0b4d2036f900`。快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-update-redirect2-build-20261120-141236`。未替换或启动 `/Applications` 中的应用，未提交或推送。

### 超大 String 只读预览（2026-11-18）

- 后端读取 string 时先在同一 pipeline 里取 TYPE / TTL / STRLEN 和前 8001 字节：超过 5MB 的值只返回前 2000 个字符，不再传输 5MB 内容；8KB 到 5MB 之间的值再补一次有上限的读取，保持原有可编辑行为。
- 2000 字符按 UTF-8 字符边界截取，中文等多字节值不会截出半个字符；超大值的 `truncated` 和 `read_only_reason=truncated` 保持不变，且不生成 `edit_token`，后端保存接口会拒绝截断预览。
- 前端超大值 textarea 只读，保存、复制、JSON 格式化和树形预览按钮均禁用；提示文案改为「仅展示前 2000 个字符，只读预览」。
- 验证：新增 1 项后端测试（中文超大值保留完整字符），并加强现有截断/二进制/变更预览的浏览器回归；`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright、lint/build、`git diff --check` 通过。
- 已打包工程测试包到 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.large-key-readonly.20261118.152552`，macOS arm64，本地 ad-hoc 签名校验通过，可执行文件 SHA256 `5b2b6b7db9f9239ba7c59d3e539d2bb3086c38ae8e4fb5654e255ee8251febae`。快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-large-key-readonly-build-20261118-152552`。未替换或启动 `/Applications` 中的应用，未提交或推送。

### 应用包更新代理默认地址（2026-11-18）

- 设置页「应用包更新代理」在地址为空时默认填入 `http://127.0.0.1:1081`：首次打开、点击重置、以及启用代理后输入框里都直接有默认值，不需要手动输入一次；已经保存过的地址保持不变。
- 默认值只影响表单回填，不改变后端配置读取逻辑；用户启用代理并保存后才写入 `proxy_url`，原有 http / socks5 地址格式校验不变。
- 验证：新增 2 项前端单测和 2 项浏览器回归（首次默认值并保存、已有地址不被覆盖）；`go test -race ./...`、`go vet ./...`、104 项前端单测、80 项 Playwright、lint/build、`git diff --check` 通过。
- 已打包工程测试包到 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.proxy-default.20261118.104614`，macOS arm64，本地 ad-hoc 签名校验通过，可执行文件 SHA256 `f787b8a9f812983edc40a378eb071b28e73c3f9ab73026524a83c5f5fd9fef6c`。快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-proxy-default-build-20261118-104614`。未替换或启动 `/Applications` 中的应用，未提交或推送。

### 连接图标自定义字符（2026-11-18）

- 连接配置新增 `icon_text`：最多 4 个字符，后端保存和配置导入都会清理换行/制表符并按字符（rune）截断，前端输入同样即时限制；留空时仍显示名称首字。
- 图标底图尺寸不变（侧栏 20px、折叠栏 28px、编辑弹窗预览 34px）。自定义多字符按每行 2 个拆行，2 个字符一行、3-4 个字符两行；字号随字符数缩小，中文四字两行已通过边界回归确认不超出底图。
- 复制连接会沿用图标字符；配置导出/导入和第三方平台导入可正常保留或留空该字段。
- 验证：新增 5 项前端单测和 3 项浏览器回归（自定义/中文两行显示、折叠栏显示、编辑弹窗保存）；`go test -race ./...`、`go vet ./...`、102 项前端单测、78 项 Playwright、lint/build、`git diff --check` 通过。
- 已打包工程测试包到 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.icon-text.20261118.102902`，macOS arm64，本地 ad-hoc 签名校验通过，可执行文件 SHA256 `8ac9d9f4bc3b47da451dd373277f44fe23a0da4c3a6d612fd4d5efa0ececc924`。快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-icon-text-build-20261118-102902`。未替换或启动 `/Applications` 中的应用，未提交或推送。

### 第三方平台导入实现（2026-11-17）

- 按用户要求于 17:44 打包至 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.thirdparty-import2.20261117.174429`，macOS arm64，本地 ad-hoc 签名校验通过。可执行文件 SHA256：`f1e800adbe95c4efca648e7696c222b0668e295614bd3931cbdc8447601acd7d`。源码快照、构建身份和旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-thirdparty-import2-build-20261117-174429`。未启动应用、未替换 `/Applications`、未操作真实用户配置、未提交或推送。

- 新增后端解析模块 `backend/config/thirdparty_import.go`：ARDM `.ano` 支持 UTF-8 Base64 与已解码 JSON、旧连接数组和新 `{connections, groups}`；Tiny RDM `.zip` 读取根目录 `connections.yaml`，限制解压后 YAML 不超过 8MiB，避免异常压缩包。两者统一转换为 `ConnectionConfig`，不读取或写入 Redis。
- 导入采用“预览 → 确认 → 单次令牌应用”：后端在内存暂存解析结果 15 分钟，令牌只能用一次；密码不会回传前端。确认后通过现有 `ImportConfiguration` 只新增连接，同组重名自动加序号，不覆盖现有记录；内联 SSH 配置由 `ensureSSHProfiles` 整理为独立账号，结果会统计新增 SSH 账号数。
- 按地址去重：以 `host:port` 生成端点键，与现有连接地址相同的一律跳过并在预览中给出原因（含现有连接名），绝不覆盖；同一次文件内地址重复只保留第一条。启用 SSH 时端点键同时包含跳板机用户/主机/端口，同一 Redis 地址经不同跳板机会保留为不同连接；Cluster 连接没有单独 host 时用首个节点地址参与判断。预览阶段和应用阶段都会再检查一次，避免预览后新增连接造成重复。
- 映射范围：名称、地址/端口、ACL、密码、只读、DB、分组、Cluster 初始节点、SSH（密码或私钥）、TLS 开关/CA/跳过校验、自定义代理、图标颜色。明确跳过并提示：Sentinel、Unix Socket、双向 TLS（客户端证书/私钥）、自定义 SNI、SSH Agent、系统代理。ARDM TLS 的事实行为是 `rejectUnauthorized: false`，导入保持跳过证书校验并提示；ARDM 的 DB 编号保留但提示它表示上次使用的库。
- 前端在设置页保留 ARDM 和 Tiny RDM 两行入口，不显示编号小标题；按钮改为可用，接入应用内确认弹窗、取消清理、成功/失败提示和连接列表刷新。新增中英文文案，移除“功能暂未开放”说明。
- 验证：`go test -race ./...`、`go vet ./...`、`go build ./...`、97 项前端单测、75 项 Playwright 浏览器测试（新增 4 项第三方导入）、lint/build、`git diff --check` 全部通过。新增 13 项 Go 配置测试，覆盖两种格式、Base64/旧数组、字段映射、跳过原因、重名与不覆盖、内联 SSH 账号统计，以及地址去重（现有地址跳过、不同端口保留、同文件重复只留第一条、不同 SSH 跳板机保留、Cluster 回退节点地址、原因包含“不会覆盖现有连接”）。
- 未覆盖：没有使用真实用户的 `.ano` / `.zip` 导出文件，也没有在原生窗口验证系统文件选择器；浏览器测试使用 Wails mock。工程测试包已更新为上述 17:44 版本，但原生导入交互仍待人工验收；未提交或推送。

### 第三方平台导入入口预览（2026-11-17）

- 后续按用户要求移除「平台 1」小标题并再次打包：`build/bin/LiteRedis.app`（16:51），标识 `0.7.5-local.import-preview2.20261117.165133`，macOS arm64，本地 ad-hoc 签名校验通过。SHA256：`b24c0550aad8fb6e3d50de6ce9f706e6670f45b5404bc1cbf2ae7f4a6ee6513a`。快照与旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-import-preview2-build-20261117-165133`。未启动、未替换 `/Applications`、未操作用户配置、未提交或推送。

- 仅增加设置页入口样式，在安装说明上方显示第三方平台导入分区及 AnotherRedisDesktopManager 平台行；平台行只显示名称和文件类型，不再显示「平台 1」小标题，导入按钮禁用并明确提示尚未开放。没有接入原有导入接口，也没有文件读取或配置写入。
- 已通过 6 项设置浏览器回归（中英文、深浅色、分区顺序、无水平溢出、按钮禁用、安装说明和开发者隐藏保护）、lint/build 和 diff 检查。Vite 单包体积提示仍为非阻断警告。本次未打包、提交或推送，等待用户确认样式。

### SSH 账号管理补充（2026-11-17）

- 最新打包（16:14）：按用户要求将与 DB Index 等高的 SSH 选择框调整打包到 `build/bin/LiteRedis.app`，构建标识 `0.7.5-local.ssh-compact.20261117.161449`，macOS arm64，本地 ad-hoc 签名校验通过。可执行文件 SHA256：`597495ee1ea4e953657c27fdb820205a27312d378758e88411bfdfc3ab29b437`。源码快照、身份记录和旧包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-ssh-compact-build-20261117-161449`。未启动、未替换 `/Applications`、未操作用户配置、未提交或推送。下面“高度微调尚未重新打包”为之前阶段记录。

- 后续用户反馈 40px 仍偏高：SSH 账号选择框取消固定高度，复用 DB Index 输入框的字号、上下内边距和边框样式。深浅色浏览器回归直接比较两者实际高度，2 项通过，lint 和 diff 检查通过。本次高度微调尚未重新打包；16:02 包仍使用 40px。

- 再次按用户要求于 2026-11-17 16:02 打包最新界面优化及连接复制：`build/bin/LiteRedis.app`，构建标识 `0.7.5-local.ssh-copy.20261117.160217`，macOS arm64，本地 ad-hoc 签名校验通过。可执行文件 SHA256：`03b28609f82355cdacfe0a638b8f3ffb844dab136c7041ac141c0954573223b4`。源码快照、构建身份及旧工程包备份位于 `/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-ssh-copy-build-20261117-160217`（旧包在 `backup-project/LiteRedis.app`）。未启动应用、未替换 `/Applications`、未操作真实连接配置、未提交或推送；原生交互仍待人工验收。

- 后续界面优化与连接复制：SSH 页返回 Redis 的按钮改为独立绿色并加返回箭头，深浅色适配；SSH 选择框统一为 40px 高并保留键盘焦点态，移除下方重复管理按钮，顶部切换和下拉新建继续保留。
- 主侧栏及连接管理列表右键均支持「复制连接」。深复制全部配置，清空 ID、时间和排序，由后端创建独立记录；保留分组，名称追加 `copy`，同组忽略大小写/首尾空格重名时递增 `copy 2`、`copy 3`。成功后打开副本供修改，不自动连接；SSH 仍引用原共享账号。
- 此次增加 2 项单测、8 项浏览器回归（深浅色样式、两处入口、完整配置、副本修改不影响原记录、编号、失败、重复提交、英文/代理）。最新 97 项单测、71 项浏览器测试、lint/build、Go 全量竞态测试及 vet 通过，`git diff --check` 通过。本次优化尚未重新打包，工程 App 仍为下述 15:46 初版 SSH 包；未提交或推送。

- 连接管理默认展示 Redis；右上角新建按钮左侧切换到 SSH 账号管理，左侧账号列表、右侧配置表单。Redis 启用 SSH 后选择账号，下拉框底部可跳转新建，保存后返回并选中，Redis 未保存表单保留。
- 支持 SSH 账号创建、编辑、删除、独立认证测试及主机指纹重置确认。切换子页面保留 SSH 草稿，切换账号/关闭管理器前确认丢弃，测试或保存中阻止重复操作。
- 旧内联 SSH 配置在读取时无损整理为稳定账号关联，不在只读加载时改写文件；下一次显式保存时落盘。完全相同的凭据复用账号，密码不同的账号不合并，密码和口令首尾空格保留。配置仍为本地明文，沿用 0600 文件保护，未新增浏览器凭据持久化。
- 共享账号修改后更新所有引用的配置快照，对活跃 SSH 连接复用原传输层失效机制并提示重连；被引用账号禁止直接删除。禁用 Redis SSH 并保存后取消关联。
- 导出包含独立 SSH 账号（含未使用账号）及兼容旧版本的内联快照；导入按凭据匹配，冲突名称加后缀，不覆盖无关本地共享账号。新增导入 SSH 账号数量提示。
- 新增 5 项 Go 配置测试覆盖迁移稳定性、去重、引用、更新、删除、校验、损坏文件保护、旧导入和跨设备导出/导入；另用本地临时 SSH 服务验证认证成功后连接关闭，不打开 SSH channel 或远程命令。
- 新增 10 项 Wails mock 浏览器测试覆盖深浅色、英文、独立测试、下拉新建往返、草稿、引用删除、测试中操作保护、共享连接失效和旧 Redis 配置回显。前端 95 项单测、63 项浏览器测试、lint/build，以及 Go 全量竞态测试、vet/build 通过；Wails 绑定已重新生成。Vite 仍有单包超过 500kB 的非阻断提示。
- 本轮未访问用户真实 SSH/Redis，未运行应用安装包的新功能联动验收，未替换 `/Applications`、打包、提交或推送。Playwright 仍仅本地运行，CI 冒烟测试未恢复。
- 后续按用户要求于 2026-11-17 15:46 完成 macOS arm64 工程测试包：`build/bin/LiteRedis.app`，构建标识 `0.7.5-local.ssh.20261117.154640`，本地 ad-hoc 签名校验通过（不是发行签名或公证）。可执行文件 SHA256：`83c5458e3b91e7bbf919bf0561d0015852d47c6e5bbf6d483157b6b8203a4399`。构建快照、身份记录及旧工程包备份位于临时目录 `literedis-ssh-build-20261117-154640`。未启动新包、未修改用户连接配置、未替换 `/Applications`，原生交互待用户测试。

前端（在 `frontend/` 中分别执行）：

```sh
npm test
npm run lint
npm run e2e
npm run build
```

先完成前端 build，再在工程根目录执行，避免 Go embed 与 dist 重建并行：

```sh
go test -race ./...
go vet ./...
go build -o /path/to/temp/LiteRedis-build-check .
LITEREDIS_TEST_REDIS7=/path/to/redis-7.2.6/src/redis-server \
LITEREDIS_TEST_REDIS3=/path/to/redis-3.0.7/src/redis-server \
go test -race -count=1 -run '^TestAcceptance' -v .
```

`LITEREDIS_TEST_REDIS7/3` 指向二进制，不是现有 Redis 地址；不设置则跳过对应验收。测试启动独立 loopback 端口、临时目录和无持久化实例，结束回收进程；不访问用户连接，不对外部 Redis 执行清库。创建端口与启动间仍有竞争，若被占用须重跑。

### 本机 Redis 源码来源

Docker daemon 未运行，改用官方仓库 tag 源码（下载域名返回 403）：

- `https://codeload.github.com/redis/redis/tar.gz/refs/tags/7.2.6`
  - SHA256：`86c8a1c315ce95df7771bcc37e6b3a5f41f4e23eb0d83cb0044609ac8f9d3875`
- `https://codeload.github.com/redis/redis/tar.gz/refs/tags/3.0.7`
  - SHA256：`546da8db6ff2d4d84a89db7939a4cf1af351fc6fe182e8d529bc0d86bdbc02e7`

7.2.6 在解压目录执行 `make -C src -j4 MALLOC=libc BUILD_TLS=no redis-server`。3.0.7 为适配现代 macOS/ARM，仅修改临时源码 `src/config.h` 的 HAVE_BACKTRACE 条件，将 Apple 分支限制为 `defined(__APPLE__) && !defined(__aarch64__)`，再执行：

```sh
make -C src -j4 MALLOC=libc CFLAGS=-DMAC_OS_X_VERSION_10_6=1060 redis-server
```

宏用于旧代码 fstat 兼容，关闭 ARM 不兼容 backtrace；没有修改 LiteRedis 的 Redis 业务逻辑，也不是生产 Redis 安装建议。

## 测试包与隔离启动

- 路径：`build/bin/LiteRedisAcceptance.app`（darwin/arm64，单独的应用标识）。
- 独立测试包不安装到 `/Applications`；正常名称包现已另外构建并安装，见下节。
- 从临时源码快照将 `wails.json` 的 name / outputfilename 改为 `LiteRedisAcceptance`，info 标为 `0.0.0` 本地验收包，再执行 `wails build -m -nosyncgomod -skipbindings -platform darwin/arm64`。工程配置和版本号不变。
- Wails 自动 ad-hoc self-sign；没有发行签名、公证或上架。
- 最新紧凑确认框测试包构建于 14:23，退出卡片宽度 360px，仅有已连接 Redis 时提示；可执行文件 SHA256：`91c154e8282649b5a3b05b411b0544dfe6c55a30e4e93361ef852f535bb3d653`。上版美化包保留在临时目录 `LiteRedisAcceptance-before-compact-dialog.app`，更早包保留在 `LiteRedisAcceptance-before-dialog-polish.app` / `LiteRedisAcceptance-before-shortcuts.app`。
- 浏览器深浅色预览已检查，截图保留在临时材料根目录 `quit-light.png` / `quit-dark-draft.png`；原生浅色退出框也已检查，深色及草稿状态仍待人工。
- 默认直接双击仍会使用正常 HOME 下的 LiteRedis 配置。**验收请使用隔离 HOME 启动，不要直接双击访问真实连接。**

本机临时材料根目录：

```text
/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-acceptance-20261111
```

保留 `app-source`、`native-home`、Redis 源码/二进制和原生截图；本轮临时手工实例已停止，测试自动创建的进程也已回收，隔离配置中的旧端口不可直接沿用。可用新的 loopback 测试 Redis，并只修改该隔离 HOME 中的连接：

```sh
open -n "$PWD/build/bin/LiteRedisAcceptance.app" --env HOME=/path/to/isolated-home
```

本机直接执行二进制曾很快退出，原因未确定；通过 LaunchServices `open -n ... --env HOME=...` 启动可稳定渲染。

## 正常名称本地安装与原生实测（2026-11-11 15:49）

- 已获授权备份并替换 `/Applications/LiteRedis.app` 与工程 `build/bin/LiteRedis.app`，两份可执行文件 SHA256 相同：`4466ac7047ac941070ac7ddd56a5aa57c9616d850571cb75dee095f45ebd6826`，均通过 `codesign --verify --deep --strict`。这是本地 ad-hoc 签名，不是发行签名/公证。
- 从完整源码快照执行 `wails build -m -nosyncgomod -skipbindings -platform darwin/arm64 -ldflags '-X main.AppVersion=0.7.0-local.20261111.152730'`；源码版本配置未改，不以 bundle plist 的默认版本判别此次构建。
- 旧应用经正常退出后才替换，未强杀。替换前后用户 `connections.json` 哈希一致；未修改连接配置，未连接或读写用户真实 Redis。
- 已按明确路径重新打开 `/Applications/LiteRedis.app`，核实实际进程路径、正常渲染与已保存连接列表（均未连接），不是临时包或旧版进程。
- 安装材料目录：`/private/var/folders/hb/xgj26dls1c91mc9fp63lfkm40000gn/T/opencode/literedis-install-20261111-152730`。旧安装包在 `backup-installed/LiteRedis.app`，旧工程包在 `backup-project/LiteRedis.app`；另保留替换时移出的原包、`installation.json`、隔离 HOME、日志和截图。
- 原生实测仅使用隔离 HOME 和临时 `127.0.0.1:54166` Redis；测试完成后正常退出隔离应用并停止该 Redis。

| 原生实测项 | 结果 / 证据 |
| --- | --- |
| 无连接 Quit 菜单、Cmd+Q、窗口红色关闭按钮 | 均直接退出，无需确认；对应 PID 15098 / 17154 / 17067 已退出 |
| 有连接 Cmd+Q | 紧凑浅色确认框正常；Esc 取消后仍可操作连接，`native-quit-confirm.png` |
| 有连接窗口关闭按钮 | 弹确认、不直接退出，`native-window-close-confirm.png` |
| 默认取消及显式退出 | 确认框默认 Enter 取消；再次请求，Tab 切换接受按钮再 Enter 才退出，PID 15239 已退出 |
| Cmd+W 关闭已打开、无草稿的 key | 只关闭 key，连接及工作区仍在，`native-draft-open.png` / `native-key-closed.png` |

这只是部分原生验收通过，不代表下面所有门禁完成。WebView DOM 未可靠暴露，模拟鼠标和部分键盘输入效果不稳定，草稿编辑、无 key 再次 Cmd+W、文件面板和任务取消没有可靠证据，不勾为通过。

## Key 模糊搜索分页修复（2026-11-11）

- 按用户授权仅连接本地已保存的 `kgj` 配置，通过原有 SSH 和 Cluster 路径只读查询；隔离 HOME 复用已信任 SSH 指纹，不修改连接配置，不读取 value、不写入 Redis。
- `EXISTS hermes:thor:aweme_ios_2280_did` 返回 1。应用后端 `ScanKeys` 以 `hermes:thor:aweme_ios*` / 每页 200 读取，实测三页 200 / 200 / 195，共 595 个不重复 key，目标在第三页；此次数据状态下后端无漏页或错误。这不是静态快照，后续数量可能变化。
- 前端加载更多会卸载已显示列表，虚拟列表保留旧滚动偏移且绑定新容器时未同步，是可复现的显示缺陷。现改为追加加载保留原列表和滚动位置，虚拟窗口限制在有效范围内，解绑旧容器监听并同步新容器滚动位置。
- 单搜索及保留多搜索模式均展示分页错误，失败保留已有结果，重试清除旧错误；追加结果按 key 名去重，空后续页不清空列表。
- 新增 4 项浏览器回归（修复前可复现列表被卸载），以及 1 项虚拟窗口边界单测；当前 95 项单测、41 项浏览器测试、lint/build 通过。完整浏览器回归曾发现新增 count watcher 过早触发 List 编辑器未初始化的 computed，已移除该 watcher 并重新全量通过。
- 真实 Redis 后端只读测试与浏览器 Wails mock 测试分别执行；尚未将本次前端修复安装到正常运行的 macOS 应用，不宣称原生联动已验收。发布 CI 仍按用户要求不运行 Playwright，本地测试保留。
- 已于 18:34 将当前修复打包至工程 `build/bin/LiteRedis.app`（darwin/arm64，Go 1.26.11），构建标识 `0.7.3-local.pagination.20261111.183432`，通过本地 ad-hoc 签名校验。可执行文件 SHA256：`4344747b91127c9cc3d28b9488c69083175eeed47920a60fbc51b614e59b8311`。旧工程包保留在临时材料 `literedis-pagination-build-20261111-183432/backup-project/LiteRedis.app`；未替换 `/Applications/LiteRedis.app`、未结束用户正在运行的应用，待用户手动退出旧版并打开工程新包测试。

### 加载动画修复补充（2026-11-12）

- 原 `.loading, .loading::before` 同时给提示容器与伪元素添加尺寸、边框及旋转，并误伤加载更多按钮的 `.loading` 状态；现使用独立 `.key-scan-loading` 容器，仅其伪元素旋转，文字居中且保持静止。
- 新增深浅色首次加载样式回归，以及加载更多按钮不整体旋转/不产生额外圆圈的断言；43 项浏览器测试、lint/build 通过，原生视觉待用户复测。
- 工程包 `build/bin/LiteRedis.app` 已更新，构建标识 `0.7.3-local.loading.20261112.091340`，可执行文件 SHA256 `99ae54d67645537a38469729a9cd906e0f63c8f5b1a498752f2c1e400670266d`，本地签名校验通过。上一版分页测试包保留在临时材料 `literedis-loading-build-20261112-091340/backup-project/LiteRedis.app`；未替换 `/Applications`、未结束正在运行的旧版。

## 发布前人工门禁（未完成，不能勾为通过）

仅连接临时 Redis，并记录截图、实际数据读回和结果：

- [ ] 修改 String / Hash 草稿后，用红色关闭按钮、Cmd+Q、关闭标签分别验证默认取消、Esc 保留草稿，以及明确接受后退出/切换。
- [ ] 有已连接 Redis 时无草稿 Cmd+Q 仍弹确认，有草稿只需确认一次；无连接（含仅保存配置、全部断线）关闭按钮和 Cmd+Q 均直接退出；后台仍有连接不能跳过确认；保存中即使断线也阻止退出。
- [ ] Cmd+W 只关闭当前 key，无 key 时不退出，取消关闭保留草稿，保存中阻止关闭；File / Close Key 与键盘行为一致。
- [ ] 延迟保存响应期间关闭窗口：必须阻止退出；保存失败后草稿仍在。
- [ ] 写后丢回复：显示未知结果，草稿保留、重复保存被拦截；核实实际值后才能显式解锁。
- [ ] 原生导出保存对话框：取消不写文件；成功文件可导回；失败/取消不替换已有目标文件。
- [ ] 原生导入打开对话框：取消无任务/写入；确认显示目标连接、DB、跳过模式和限制；已有 key 内容/TTL 不变。
- [ ] 多 key 导入/复制中取消：停止后续操作，面板计数与失败清单一致；已完成写入不回滚，读回验证。
- [ ] 跨连接复制与同实例跨 DB：确认目标 DB，验证所有类型内容/TTL，已有目标跳过，旧 Redis COPY 提示清晰。
- [ ] 深/浅色对话框、键盘焦点、Console 浮层上的确认无误遮挡。

原生辅助功能目前只可靠暴露窗口/菜单，未可靠暴露 WebView DOM。已通过项详见上表；上述复合门禁仍包含未验证场景，故保持未勾选。当前结论是“新版已本地安装，自动回归、核心真实 Redis 场景及部分原生关闭交互通过，其余桌面交互待验”，不是“可直接发布”。
