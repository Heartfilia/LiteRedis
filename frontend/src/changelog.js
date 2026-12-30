// 每个版本「更新内容」弹窗的文案。发布前在这里补一条即可：
//   key 用不带 v 的版本号（与 AppVersion 去掉 v 后一致）
//   新条目提供 { zh, en }；历史中文字符串保留原文，不作为英文说明使用
// dev / local 预览使用独立的 PENDING_RELEASE_NOTES，不代表已有正式版本发布。
// 没有对应条目或语言的版本会退回 GitHub Release 说明（含提交列表兜底）。

const RELEASE_084_NOTES = {
  zh: `## v0.8.4 更新内容（相较 v0.8.3）
* 顶部连接 Tab 暂不开放：隐藏设置入口与标签栏，连接继续通过侧栏切换，保留既有配置以便后续优化
* String / Hash 保存冲突可主动查看打开时内容、当前草稿和 Redis 最新有界快照；不自动覆盖，草稿保留，截断/二进制/删除/类型变化明确提示
* 搜索条件收藏入口暂时隐藏，释放搜索区空间；保留本机收藏数据和功能实现，原有搜索历史与置顶记录不受影响
* 超大 String 支持按原始字节跳转与翻页，每次最多 64KiB，仅供只读查看；跨 UTF-8 边界或二进制段以 Base64 保留字节，不作为一致性快照
* 连接表单新增分阶段诊断与脱敏报告：实际检查传输、代理、已信任 SSH、TLS、Redis 认证/PING；未知 SSH 指纹不会自动信任，Cluster 仅检查种子节点
* 命令台新增本机命令模板与参数预览，安全引用独立参数，填入后需手动执行，继续受生产确认、只读与结果未知保护；不保存参数值
* 连接新增开发、测试、生产环境标识，左侧连接状态点后显示紧凑 D/T/P 标签，移除顶部环境展示条；生产批量删除、TTL、改前缀、导入/复制目标和命令台高风险操作增加输入式确认，环境标签不改变只读保护模式
* 设置中的「安装说明」升级为「软件说明」，快捷键指示移入二级菜单，按全局操作、命令面板和命令台分组展示
* 当前版本的「新功能」说明支持中英文，可随时从设置中重新查看，不必等待首次启动提示
`,
  en: `## What’s new in v0.8.4 (since v0.8.3)
* Top connection tabs are temporarily unavailable: the setting and tab bar are hidden, sidebar switching remains available, and saved preferences are retained for future improvements
* String / Hash save conflicts offer an opt-in comparison of original content, your draft and a bounded current Redis snapshot. Drafts are preserved without automatic overwrite, with explicit truncation/binary/deletion/type-change markers
* The saved-search entry is temporarily hidden to keep the search area compact. Existing local data and implementation are retained; search history and pinned entries are unaffected
* Large Strings support byte-offset navigation and paging, reading at most 64KiB per request in read-only mode. Split UTF-8 and binary ranges use Base64 to preserve bytes; reads are not a consistent snapshot
* Connection forms offer staged diagnosis and sanitized reports for transport, proxies, trusted SSH, TLS and Redis authentication/PING. Unknown SSH fingerprints are never trusted automatically; Cluster checks cover the seed only
* Local command templates provide parameter previews and safe standalone argument quoting. Prepared commands require manual execution and retain production, read-only and uncertain-result safeguards; parameter values are not saved
* Connections can be labeled Development, Staging or Production, with compact D/T/P badges after sidebar status dots instead of a top banner. High-risk production batches, import/copy targets and console operations require typed confirmation, independently of read-only protection
* Installation instructions in Settings become Software guide, with keyboard shortcuts in a submenu grouped by global actions, command palette, and console
* What's New for the current version is available in Chinese and English and can be reopened from Settings at any time, without waiting for a first-launch prompt
`,
}

const RELEASE_085_NOTES = {
  zh: `## v0.8.5 更新内容（相较 v0.8.4）
* macOS 新增 Intel 安装包，应用内更新按当前架构选择 Intel 或 Apple Silicon 版本
* Windows x64 同时提供安装版和便携版。点击「执行更新」后，安装版在原目录升级（需确认系统权限），便携版只替换自身
* Windows 便携版从同一文件流校验并复制更新包。更新失败时先释放文件，再提示失败步骤和原因。
* 更新重启前会检查未保存的草稿，保存期间不会强制退出。暂缓退出后可点「重启以更新」，无需重新下载
* 设置页与主界面统一为低饱和系统材质：细边框、轻阴影与清晰的表单层次，简化分区装饰并提升提示文字对比度，适配浅色和深色主题；原有设置布局与操作保持不变
* JSON 导入导出升级为带版本的无损格式：键名、Hash / Stream 字段、集合成员和值使用明确的 UTF-8 / Base64 编码，保留任意字节，继续兼容旧版 JSON 数组导入；新版文件需使用支持此格式的 LiteRedis 导入
* 导入前校验整个文件，拒绝错误编码、重复键或字段、无效 Unicode 和超限数据，格式错误不会开始写入；命令导出补齐二进制字节转义。
* 同一用户的安装版和便携版共享连接、SSH 账号和设置。窗口获焦时刷新；旧表单保存遇到冲突时提示重新打开。名称或只读标记变化保留当前 DB，连接地址、传输参数或默认 DB 变化需重新连接。其他窗口的本地 API 设置不会自动重启本实例的服务。
* 单个和批量 TTL 可选永久、常用时长或本地指定时间。拒绝零、无效或已过期的输入；批量结果不完整时提示复核。
* 高级筛选只处理已加载的 Key，可按类型、TTL、内存和元素数筛选或排序。按需补充元数据，不自动扫描全库；未知指标不参与范围匹配。
* 支持跨已连接实例和 DB 只读对比六种类型，查看 JSON 结构或原文差异。每侧最多 1 MiB、5,000 项，独立读取，不是同一时刻的快照。
* JSON 树可搜索折叠节点内的字段名和值，右键复制 JSONPath。悬停在疑似秒或毫秒时间戳上，可查看本地时间和 UTC 时间。
* String 编辑器和集合成员编辑弹窗新增「查看修改」，保存前可按 JSON 结构或原文对比原值与草稿，无需请求 Redis。修复 String 恢复原值后树形视图仍显示旧草稿的问题。
* 改名不会覆盖已有 Key。List 删除核对原索引和值，中间项需要 Lua 和 LPOS 支持；Hash 搜索结果、主列表和计算结果随编辑及删除同步更新。
* 秒级序列化迁移跳过剩余不足 1 秒的 Key。JSON 导出遇到超出回导预算的记录时可仅保留兼容项、全部导出或取消。单 Key 导出上限 32 MiB / 10 万项，回导上限 5 MiB / 1 万项，文件上限 64 MiB。`,
  en: `## What’s new in v0.8.5 (since v0.8.4)
* Intel Macs now have a dedicated installer. In-app updates select the Intel or Apple Silicon package matching the running app
* Windows x64 offers both an installer and a portable app. In-app updates upgrade the installed copy in its original folder with a Windows permission prompt, or replace only the portable executable
* Windows portable updates verify and copy the package from the same stream. If an update fails, the updater closes the files before reporting which step failed and why.
* LiteRedis checks for unsaved drafts before restarting and won't quit while saving. If you postpone quitting, choose Restart to update without downloading again
* Settings and the main workspace share a calmer system material with subtle borders, lighter shadows and clear form surfaces. Section decoration is simplified and hint contrast improved in light and dark themes, with existing settings layout and behavior preserved
* JSON import/export uses a versioned lossless format with explicit UTF-8 / Base64 encoding for keys, Hash / Stream fields, collection members and values. Legacy JSON arrays remain importable; new files require a LiteRedis version supporting this format
* The entire import file is validated before writing, rejecting malformed encodings, duplicate keys or fields, invalid Unicode and oversized data. Command exports escape binary bytes.
* Installed and portable copies under the same user share connections, SSH profiles and settings. Each window refreshes on focus and rejects stale saves. Name and read-only changes keep the selected DB; endpoint, transport or default DB changes require reconnecting. Changes elsewhere do not automatically restart this instance’s local API.
* Set single or batch TTLs using persistence, duration presets or a local date and time. Zero, invalid and expired inputs are rejected. Incomplete batch results prompt verification.
* Filter and sort loaded keys by type, TTL, memory or item count. Load metadata on demand without a full database scan. Unknown measurements are excluded from range matches.
* Compare six key types across connected instances and DBs in read-only mode, including JSON structure and raw text differences. Each side is read separately with a 1 MiB / 5,000-item limit, not as a synchronized snapshot.
* Search JSON field names and values inside collapsed nodes and copy JSONPath from the context menu. Hover over possible Unix timestamps in seconds or milliseconds to see local and UTC times.
* Choose View changes in the String editor and collection dialogs to compare the original and draft locally as JSON or raw text before saving, without querying Redis. Restoring the original String now refreshes the tree view as well.
* Renaming no longer overwrites existing keys. List deletion checks the original index and value; middle rows require Lua and LPOS. Hash search results, main rows and calculations stay in sync after edits and deletions.
* Second-resolution transfers skip keys with less than one second remaining. When JSON export exceeds import budgets, keep compatible keys only, keep all or cancel. Per-key limits are 32 MiB / 100,000 items for export and 5 MiB / 10,000 items for import, with a 64 MiB file limit.`,
}

// 各预览版共用相较 v0.8.4 的功能摘要，版本标题和新增项分别登记。
const RELEASE_085_BETA_FEATURES = {
  zh: `* 在已加载的 Key 中按类型、TTL、内存和元素数筛选、排序。需要时再补充元数据，不自动扫描全库。
* 跨连接或 DB 只读对比 Key，可查看 JSON 结构和原文差异。两侧分别读取，每侧最多 1 MiB、5,000 项。
* 单个或批量设置过期时间，支持永久、相对时长和本地指定时间。改名不覆盖已有 Key，删除 List 元素前核对位置和值。
* JSON 导出用 UTF-8 或 Base64 保留二进制数据，提示哪些记录超出回导上限。导入前先校验整个文件，仍可读取旧版 JSON。
* 新增 Intel Mac 安装包。Windows x64 安装版与便携版可同时运行，共享连接和设置，各自保留当前 DB 和草稿。更新时只升级当前副本，重启前检查未保存内容。`,
  en: `* Filter and sort loaded keys by type, TTL, memory or item count. Fetch missing metadata on demand without starting a full database scan.
* Compare keys across connections or databases in read-only mode. View JSON structure or raw text differences. Each side is read separately, up to 1 MiB and 5,000 items.
* Set a duration, a local expiry time or no expiry for one key or a batch. Renames never overwrite existing keys. List deletions check both the index and the value.
* JSON exports preserve binary data using UTF-8 or Base64 and flag entries that exceed import limits. Imports validate the entire file before writing and still accept legacy JSON.
* Intel Macs have a dedicated download. The Windows x64 installer and portable editions can run side by side, sharing connections and settings while keeping separate DB selections and drafts. Updates target the running copy and check for unsaved work before restarting.`,
}

const RELEASE_090_NOTES = {
  zh: `## v0.9.0 更新内容（相较 v0.8.5）
* 标题栏随工作区切换主题。macOS 将应用名称移到原生窗口按钮旁，三栏背景延伸至窗口顶部。Windows 和 Linux 的配色效果取决于系统版本和桌面环境。
* 未连接时可从快速开始进入连接管理、命令面板和设置。侧栏顶部显示连接数量和管理入口，Key 列表突出选中项，底部标明 DB 和键总数。
* 折叠侧栏放大连接图标，显示环境和只读标识。每个连接都可直接诊断、编辑或断开，无需先切换工作区。macOS 将这三个按钮排在图标右侧，窄栏排在图标下方。
* 编辑区直接显示 TTL 倒计时，String 标记未保存的修改，JSON 树按层级缩进。优化集合工具栏、表格和暗色主题下的类型标记。
* 连接表单将相关字段并排显示，常用设置按组排列。统一命令台、实时监控、内存体检、发布订阅等窗口的标题和操作区。`,
  en: `## What’s new in v0.9.0 (since v0.8.5)
* The title bar follows the workspace theme. On macOS, the app name sits next to the native window controls and all three panels extend to the top edge. Colour support on Windows and Linux depends on the OS version and desktop environment.
* Quick start opens the connection manager, command palette and settings. The sidebar shows a connection count and management shortcut. Selected keys stand out, with the DB and total key count in the footer.
* The collapsed sidebar shows larger icons, environment badges and read-only indicators. Open diagnostics, edit or disconnect any connection without switching workspaces. These buttons sit beside the icon on macOS and below it in narrower sidebars.
* The editor shows the TTL countdown and flags unsaved String edits. Nested JSON is indented. Collection tools, tables and dark mode type labels are easier to read.
* Related connection fields appear side by side, with common settings grouped together. The console, monitor, memory report and Pub/Sub now share a consistent header and action layout.`,
}

const RELEASE_091_NOTES = {
  zh: `## v0.9.1 更新内容（相较 v0.9.0）
* 连接、SSH 账号、设置和更新日志查看记录统一保存在 ~/.literedis/config，调试日志保存在 ~/.literedis/logs。首次启动只复制缺少的文件，已有配置优先，旧文件保留作备份。Windows 安装版和便携版请一起升级，以便继续共享配置。
* 自动升级的下载包和校验文件集中在用户主目录的 .literedis/updates 下。升级成功后清理旧版程序和本次下载，暂缓重启时保留所需文件。
* 修复同一版本的更新日志可能在重启后重复弹出的问题。安装版与便携版共用每个版本的打开记录，仍可在设置中随时查看。
* 调整 macOS 上的 Dock 和访达图标，修正旧系统中图标偏大的问题。Intel 和 Apple Silicon 版都由系统选择适合当前 macOS 版本的图标。
* 多窗口共享配置时，连接和删除操作会核对配置版本。另一窗口更改地址、默认 DB 或 SSH 连接参数后，旧窗口保留草稿，重连不再恢复旧目标的选区。
* 取消切库时恢复原 DB 显示；命令台 SELECT 成功后清除旧库的 Key 和批量选区。复制和导入确认期间配置或目标变化时中止操作。
* 重连会先恢复原 DB，失败时保持断开。修复更换实例后 List 翻页可能显示旧数据、同名 Key 的成员搜索条件跨 DB 混用的问题。
* 其他窗口开启只读后，已打开的集合成员编辑弹窗保留草稿并禁用保存。导入选择文件后会再次核对目标和只读状态。
* List 元素和 ZSet 分数行内编辑改为按 Enter 或点击确认保存，切换窗口或取消刷新不再自动写入。`,
  en: `## What’s new in v0.9.1 (since v0.9.0)
* Connections, SSH profiles, settings and What’s New history now live in ~/.literedis/config, with debug logs in ~/.literedis/logs. The first launch copies only missing files and preserves the originals as backups. On Windows, upgrade both installed and portable copies to keep sharing settings.
* Automatic updates download packages and checksums to .literedis/updates in your home folder. Successful updates remove the previous app and downloaded files. Files needed for a deferred restart are kept until you exit.
* Fixed repeated What’s New popups after restarting. Installed and portable copies share a per-version opening record. You can still reopen the notes in Settings at any time.
* Fixed oversized Dock and Finder icons on older macOS versions. On both Intel and Apple Silicon, macOS selects the appropriate icon for the system version.
* Connections and deletions now check the shared profile version. If another window changes the endpoint, default DB or SSH transport, drafts remain available and reconnecting no longer restores the previous target’s selection.
* Cancelling a DB switch restores the selector. A successful Console SELECT clears keys and batch selections from the previous DB. Copy and import stop if the configuration or target changes during confirmation.
* Reconnecting restores the previous DB first and stays disconnected if this fails. List pages no longer reuse data from a previous server, and member searches for identically named keys are scoped to each DB.
* Open collection editors keep drafts and disable saving when another window enables read-only mode. Import rechecks the target and read-only state after file selection.
* Press Enter or click confirm to save inline List or ZSet score edits. Changing windows or cancelling a refresh no longer triggers a write.`,
}

// 新变化仅进入待发布预览；发布版本号确认后再建立独立精确条目。
export const PENDING_RELEASE_NOTES = {
  zh: `## 待发布更新
 * 新增本地操作记录，可按连接、DB、日期、操作类型和结果筛选，区分部分成功、停止、失败和结果未知，并支持清空。只保存必要元数据，不保存 Key 名、Value、命令文本、连接地址或凭据。
* 中栏「Value 搜索」和「高级筛选」一次只展开一个，当前面板按钮高亮，再点一次即可收起。已应用的筛选条件会保留。
* Value 搜索支持查看 Stream 消息字段值中的 JSON。弹窗显示消息 ID 和字段名，可切换本字段内的匹配并复制 JSONPath。更早的消息按需手动加载。
* Value 搜索命中 Hash 字段值、List 元素、Set 或 ZSet 成员中的 JSON 时，点「查看 JSON」可只读预览树和原文、切换本成员内的匹配并复制 JSONPath。预览使用已加载的数据。
* 从 Value 搜索新打开 JSON 对象或数组时，可自动展开并高亮匹配字段或值，支持切换匹配、重新定位和复制 JSONPath。已有标签保留当前视图、树内筛选和草稿。无法准确映射的匹配可在文本中查看。
* Value 搜索分别显示命中 Key 数和匹配总次数。中栏和右侧可用「上一处」「下一处」切换同一 Key 的匹配，每个 Key 最多保留前 20 处，片段受大小限制。切换片段无需重新读取 Redis。
* 点击 Value 搜索结果，右侧会定位并高亮能核对的当前匹配。新打开的长 List 可直接只读预览命中页。已有草稿、成员筛选和分页会保留；无法定位时显示搜索时的片段。
* Value 搜索按连接环境限制 Key 数量和累计读取量，生产环境每次搜索前均需确认。响应变慢时自动延长批次间隔，预算用尽、超时或断线时停止，保留已完成的结果并显示未完成数量。
* 修复编辑命令模板时，命令台偶尔抢走输入焦点的问题。
* 在中栏点击「Value 搜索」，按文本查找已加载 Key 的服务端内容。支持按前缀、类型和大小写筛选，可停止搜索并查看跳过原因。
* 多选时按 Esc 可退出多选并清空勾选，按钮不再残留蓝色焦点框。若「⋯」菜单已展开，第一次 Esc 仅收起菜单，再按一次才退出多选。
* 单个和批量设置 TTL 时，指定时间的日期与时分秒分开输入，只有日期使用日历。「⋯」快捷菜单可点击外部或按 Esc 收起。删除、TTL、改前缀和复制目标窗口支持淡入淡出，点击外部会保留窗口、输入和报告。
* 批量删除和设置 TTL 可先检查当前 TTL，跳过失效的 Key，设为永久时也会跳过已永久的 Key。确认执行后可停止后续批次、查看逐项结果、复制和重新检查明确失败项。仅关闭确认删除的标签，修改 TTL 保留草稿。
* 批量改前缀后可在原弹窗按状态查看逐项结果、复制失败清单，并单独重新检查明确失败的 Key。执行中可停止后续批次，已完成的修改会保留。只有确认改名成功的原 Key 标签会关闭。
* 批量改前缀新增「检查并预览」。逐项查看目标冲突、原 Key 失效、前缀不匹配和跨槽情况，再单独确认执行可用项。修改输入后需重新检查。
* 点击「高级筛选」右侧的刷新按钮，按当前搜索和筛选条件重新加载第一页，保留右侧草稿。批量改前缀部分失败时，只要有已确认的修改，列表也会自动刷新。
* 多选后点击「改前缀」即可输入新前缀。可替换已有前缀，或给没有公共前缀的 Key 统一添加前缀；确认前可预览名称变化和匹配数量。
* 右侧编辑区支持同时打开最多 10 个 Key。单击临时预览，双击或编辑后固定。切换标签保留各自的草稿、搜索和滚动位置，圆点标记未保存修改。
* 拖动标签可排序，中键或 Cmd/Ctrl+W 可关闭，右键可关闭其他或右侧标签。关闭和刷新只确认受影响的草稿，切库或切换连接前仍会提醒。
* 配置、调试日志和更新缓存只使用 ~/.literedis 下的目录。首次启动不再从旧目录自动导入，尚未迁移的用户请先手动备份并转移配置。
* 启动时及运行期间每小时清理超过 72 小时的连接调试日志。当前日志和上一份备份各最多 5 MiB，达到上限时提前轮换。`,
  en: `## Pending changes
 * Added local operation history with filters for connection, DB, date, operation type and result. Partial success, stopped, failed and unknown outcomes remain distinct, and the history can be cleared. Only necessary metadata is stored; key names, values, command text, addresses and credentials are excluded.
* Value search and Filters now open one at a time. The open panel’s button stays highlighted. Click it again to close the panel and keep applied filters.
* View JSON in Stream field values from Value search. The preview shows the message ID and field name. Browse matches within that field and copy a JSONPath. Load older messages manually as needed.
* For JSON in a Hash value, List item, Set or ZSet member, choose View JSON after a Value search hit. Browse the tree or original text, navigate matches in that member and copy a JSONPath. The read-only preview uses the loaded data.
* Opening a JSON object or array from Value search can now reveal and highlight the matching field or value in the tree. Browse matches, return to a node or copy its JSONPath. Existing views, tree filters and drafts stay intact. Use text view for matches that cannot be mapped precisely.
* Value search shows matching keys and total occurrences separately. Browse matches in the results or the editor without rereading Redis. Each key retains up to the first 20 excerpts, subject to a size limit.
* Click a Value search result to scroll to the selected match and highlight it. New List tabs can jump to a read-only page around the hit. Existing drafts, member filters and pages stay intact. If the match cannot be located, the editor shows the original excerpt.
* Value search limits the number of keys and total bytes read by connection environment. Each production search requires confirmation. Slow replies increase the pause between batches. If the budget runs out, a read times out or the connection drops, completed results and the remaining count stay visible.
* Fixed the console occasionally taking focus while editing a command template.
* Use Value search in the key browser to find text in loaded keys on the server. Filter by key prefix, type and case, stop a search or inspect skipped keys.
* Press Esc to exit multi-select and clear checked keys without leaving a focus ring on the button. If the ⋯ menu is open, the first press dismisses the menu and the next exits multi-select.
* Set a single or batch TTL using a calendar for the date and separate 24-hour fields for hours, minutes and seconds. Click outside or press Escape to dismiss the ⋯ menu. Batch delete, TTL, prefix and copy destination panels fade in and out and keep their inputs and results open on outside clicks.
* Preview TTLs before batch deletion or expiry changes. Missing keys are skipped, as are already permanent keys when removing expiry. Stop future batches, review per-key results, and copy or recheck confirmed failures. Only confirmed deletions close tabs. TTL changes preserve drafts.
* Batch prefix changes now show per-key results, status filters, a copyable failure list and a separate recheck for confirmed failures. Stop future batches without rolling back completed changes. Only confirmed renames close the original key tabs.
* Check and preview batch prefix changes before execution. Review conflicts, missing keys, prefix mismatches and cross-slot moves, then run only eligible changes. Editing the inputs requires a fresh check.
* Refresh the first page with the button to the right of Filters. Current searches, filters and editor drafts are preserved. The key list also refreshes after a partially failed prefix change with confirmed renames.
* Rename prefix now opens a dialog even when the selected keys share no prefix. Replace a prefix or prepend one to every key, with a name preview and match count before confirmation.
* Open up to 10 keys in the editor. Click to preview, then double-click or edit to pin. Each tab retains its draft, search and scroll position. A dot marks unsaved changes.
* Drag to reorder, middle-click or press Cmd/Ctrl+W to close, and right-click to close other tabs or tabs to the right. Closing or refreshing prompts only for affected drafts. Switching connections or databases still checks all drafts.
* Settings, debug logs and update downloads now use only ~/.literedis. Older folders are no longer imported on startup. If your settings are still in an older folder, back them up and transfer them manually first.
* Connection debug logs older than 72 hours are cleared at startup and hourly while the app is running. The current log and its single backup are each capped at 5 MiB.`,
}

export const RELEASE_NOTES = {
  '0.9.2': {
    zh: `## v0.9.2 更新内容（相较 v0.9.1）
* 新增本地操作记录，可按连接、DB、日期、操作类型和结果筛选，区分部分成功、停止、失败和结果未知，并支持清空。只保存必要元数据，不保存 Key 名、Value、命令文本、连接地址或凭据。
* Value 搜索支持在当前已加载且符合筛选条件的 Key 中查找服务端内容，支持前缀、类型、大小写、进度、停止、跳过原因，以及按环境限制读取预算、批次和动态限速。生产环境搜索前需要明确确认。
* Value 搜索结果支持多处匹配、片段切换和右侧定位。String、Hash、List、Set、ZSet、Stream 中的 JSON 对象或数组支持只读预览、匹配导航和 JSONPath 复制。
* 右侧编辑区支持同时打开最多 10 个 Key，标签保留独立草稿、搜索、分页和滚动位置。中栏 Value 搜索、高级筛选和刷新按钮互斥切换，已应用筛选会保留。
* 批量删除、TTL 和改前缀支持只读预检、逐项结果、停止后续批次、失败重查及结果未知保护；改前缀使用安全重命名，不覆盖已有 Key。
* Wails 绑定、模拟服务和隔离测试同步更新，前端、Go 后端及桌面交互回归覆盖新增功能。跨未加载页 Value 搜索、真实 Redis、Windows 原生界面和远程发行环境仍按验收范围单独验证。`,
    en: `## What’s new in v0.9.2 (since v0.9.1)
* Added local operation history with filters for connection, DB, date, operation type and result. Partial success, stopped, failed and unknown outcomes remain distinct, and the history can be cleared. Only necessary metadata is stored; key names, values, command text, addresses and credentials are excluded.
* Value search finds server-side content in loaded keys that match the applied scope. It supports prefix, type and case filters, progress, stopping, skip reasons, environment-specific read budgets, batch limits and adaptive pacing. Production searches require explicit confirmation.
* Value search results retain multiple matches, allow excerpt navigation and locate matches in the editor. JSON objects and arrays in String, Hash, List, Set, ZSet and Stream data support read-only previews, match navigation and JSONPath copying.
* The editor can keep up to 10 open keys, each with its own draft, search, paging and scroll position. Value search, Filters and Refresh are mutually exclusive in the key browser, while applied filters stay in place.
* Batch delete, TTL and prefix changes provide read-only previews, per-item results, stop-future-batch controls, failure rechecks and unknown-outcome protection. Prefix changes use safe renames and never overwrite existing keys.
* Wails bindings, mock services and isolated tests were updated with the feature set. Frontend, Go backend and desktop interaction regressions cover the new behavior. Search across unloaded key pages, real Redis, native Windows UI and remote release infrastructure remain separate validation items.`,
  },
  '0.9.1': RELEASE_091_NOTES,
  '0.9.0': RELEASE_090_NOTES,
  '0.8.5': RELEASE_085_NOTES,
  '0.8.5-beta.4': {
    zh: `## v0.8.5-beta.4 预览版（相较 v0.8.4）
${RELEASE_085_BETA_FEATURES.zh}
* 设置中可离线查看本版中英文更新说明。项目首页提供双语安装指南和常见操作示例。`,
    en: `## v0.8.5-beta.4 preview (since v0.8.4)
${RELEASE_085_BETA_FEATURES.en}
* Read this version’s notes offline in English or Chinese in Settings. The project README includes installation instructions and practical examples in both languages.`,
  },
  '0.8.5-beta.3': {
    zh: `## v0.8.5-beta.3 预览版（相较 v0.8.4）
* Linux x64 打包改用 Ubuntu 官方软件源，避免无关的第三方源访问失败中断构建。
* 可在设置中离线查看本版中英文更新说明，项目首页提供双语安装指南和操作示例。
${RELEASE_085_BETA_FEATURES.zh}`,
    en: `## v0.8.5-beta.3 preview (since v0.8.4)
* Linux x64 builds now use the official Ubuntu archives so an unavailable third-party repository no longer blocks packaging.
* Read this version’s notes offline in Settings, or switch between English and Chinese in the project README for installation instructions and examples.
${RELEASE_085_BETA_FEATURES.en}`,
  },
  '0.8.5-beta.2': {
    zh: `## v0.8.5-beta.2 预览版（相较 v0.8.4）
* 设置中的「查看新功能」可离线显示本次预览版的中英文说明。项目首页也可切换中英文，查看安装指南和常见操作示例。
${RELEASE_085_BETA_FEATURES.zh}`,
    en: `## v0.8.5-beta.2 preview (since v0.8.4)
* Open View new features in Settings to read this preview’s notes offline in English or Chinese. The project README now offers both languages, with installation instructions and practical examples.
${RELEASE_085_BETA_FEATURES.en}`,
  },
  '0.8.5-beta.1': {
    zh: `## v0.8.5-beta.1 预览版（相较 v0.8.4）\n${RELEASE_085_BETA_FEATURES.zh}`,
    en: `## v0.8.5-beta.1 preview (since v0.8.4)\n${RELEASE_085_BETA_FEATURES.en}`,
  },
  '0.8.4': RELEASE_084_NOTES,
  '0.7.0': `## 连接与标签
* 新增顶部连接标签栏：多个连接并排切换，可拖拽排序、中键关闭，每个连接保留自己的浏览状态（默认关闭，在 设置 → 其他设置 里开启）
* 折叠侧栏的按钮只在有已连接的 Redis 时出现；折叠状态下所有连接断开会自动恢复原状
* 收藏和最近访问不再重复显示同一个 key

## 主题
* 主题按钮改为菜单选择：浅色 / 护眼模式 / 暗色 / 极客模式（终端风）/ 跟随系统
* 按钮图标跟随当前选择，后续新主题会继续加进这个菜单

## 命令面板（Cmd/Ctrl+K）
* 新增动作：直接打开命令台、发布订阅、实时监控、内存医生、诊断面板
* 输入即搜当前库里的 key，点一下直达（左侧树会自动展开定位）
* 最近在命令台执行过的命令可以直接重跑
* 需要连接的动作在未连接时置灰并说明原因

## 命令台
* 命令名 / 子命令 / 关键字自动补全（Tab 补全，回车执行）
* 历史命令带命令名高亮
* 命令历史持久化，重启应用后按 ↑ 还能翻到

## 性能
* key 树、Stream 列表、超大 JSON 树形视图改为按需渲染，大数据量下滚动和展开更流畅
\n## 界面与交互
* 中间面板底栏的「加载更多」改成方形图标按钮，宽度够时居中、面板变窄时并入左侧图标组
* 编辑弹窗支持 JSON 格式化 / 树形预览，并从点击的「编辑」按钮缩放进出，弹窗尺寸也放大了
* 树形面板新增「自动换行」开关，右键 key 可直接复制 key 或 value，长文本不再截断
* 界面元素默认不可选中（Cmd/Ctrl+A 不会把按钮和列表文字一起选上），list / set / zset / hash / stream 的值仍可拖选多选
* 格式化、树形、自动换行等按钮增加了触发态高亮
* GitHub 入口移到设置面板左下角，版本检测后不再显示「打开发布页」按钮

## 更新
* 更新状态提升到全局，关掉设置面板再打开仍能看到进度
* 打开设置面板时自动静默检测更新，失败不打扰；手动检测失败才提示
* 新增「更新内容」弹窗：每次版本更新后第一次打开显示一次，说明本次变化
`,
  '0.7.1': `## 内存体检
* 新增「扫描数据库」选择，可独立扫描其他 DB，不改变主界面当前数据库；切换 DB 后清空旧报告，扫描期间禁止切换
* 汇总新增 Redis 整体已用内存与 DB 内存占比估算，Markdown 报告同步包含新增指标及统计口径
* 占比按已扫描 key 的 MEMORY USAGE 合计除以 Redis used_memory 计算；按 pattern 筛选、扫描截断或部分读取失败时，明确标为「已扫描 Key 占比」
* Cluster 仅支持 DB 0，整体内存汇总所有主节点，不包含副本；修复并发扫描可能超出全局扫描上限的问题，并对节点内重复扫描的 key 去重
* 兼容性说明：Redis 3.x 不支持 MEMORY USAGE（需要 Redis 4.0+）；命令不可用、权限不足或降级为序列化长度、元素数时，占比显示 —，不会用降级数据冒充实际内存占比
* 内存大小使用默认集合采样，扫描不是一致性快照；Redis 整体内存还包含连接、缓冲区等开销

## 大 key 导出
* 改为分段读取、逐 key 写入临时文件，不再同时缓存全部选中 key 和完整导出文件，保持现有 JSON 导入兼容性
* String 先检查长度，再按 256KiB 读取；Hash / Set 使用 SCAN 并去重，List / ZSet / Stream 分页读取，跨实例复制复用有界读取逻辑
* 增加单 key 原始数据 32MiB / 10 万项、编码后单文件 64MiB 限制；超限明确报错，不截断数据
* 新增导出取消操作，同时仅允许一个导出任务，10 分钟超时；失败或取消不覆盖目标文件，并清理临时文件
* 分页导出不是一致性快照，会尽量检测删除、类型和数量变化；需要一致备份时应暂停源数据写入或使用 Redis 原生备份方案

## 安全与稳定性
* 连接管理新增独立 SSH 账号管理页，支持账号保存、编辑、删除及单独测试 SSH 握手与认证；Redis 隧道改为选择已保存账号，可从下拉框直接跳转新建并返回选中
* SSH 管理页返回 Redis 的切换按钮使用独立绿色及返回箭头；SSH 账号选择框与 DB Index 等表单控件统一高度和样式，移除下方重复的管理按钮
* Redis 连接右键新增「复制连接」：保留全部配置与分组、名称追加 copy，同组重名自动编号；创建后打开副本供修改，不影响原连接或自动连接
* 兼容迁移旧 Redis 连接中的 SSH 配置，支持多个连接复用账号与配置导入导出；修改共享账号传输参数后相关连接需重连，被引用账号禁止直接删除
* 修复跨实例复制未校验目标连接保护模式、批量改名前缀可能覆盖并发写入 key 的问题
* 导入前校验数据与 TTL，在提交脚本内检查已有目标并默认跳过；修复 TTL 为 0 被误导入为永久 key 的问题
* 修复自定义拨号场景的 TLS 校验、HTTPS 代理握手、代理取消及 SSH 超时后的连接清理问题
* 加强导出文件权限与命令转义、保护模式命令校验及 SSH 主机指纹文件损坏时的处理，保留密码和私钥口令中的首尾空格
* 更新前后端依赖和 Go 工具链安全基线，发布流水线增加依赖安全检查
* Go 最低版本升级至 1.26.11，修复标准库 net/http 漏洞 GO-2026-6859，保留 CI 漏洞扫描门禁

## 编辑可靠性（2026-11-11 补充）
* String 使用有界预览；内容截断、非 UTF-8 或检测到读取变化时只读，防止把不完整预览误存回 Redis
* JSON 格式化保留大整数、指数、负零、重复属性及字符串转义原文；树形查看和复制不再损失数字精度，重复属性保留为文本查看
* String 保存和 Hash 单字段编辑 / 新增增加原子冲突检查；冲突保留草稿，不覆盖其他客户端的新值，成功保存保留原 TTL
* 切换连接、数据库、key 或关闭编辑器时保护未保存输入，保存中阻止离开；断线不主动清除草稿，草稿仅驻留内存，不支持重启恢复
* 写操作固定目标 DB 并禁用自动重试；结果未知或可能部分执行时保留输入、阻止重复提交，需核实后显式解锁；Cluster MOVED / ASK 不自动重放
* 恢复 Hash 字段编辑弹窗保存成功后静默关闭的交互，不再在输入框上方显示并残留「已更新」；保存失败仍保留草稿和错误提示

## 数据任务
* 导出、导入和复制统一接入任务面板，展示进度及成功 / 跳过 / 失败数，支持取消和复制失败清单
* 导入和跨连接复制先在同槽临时 key 构建完整数据，再原子提交；确认框显示目标连接、DB、默认跳过已有 key 及限制，界面不提供覆盖开关
* 导入 / 跨连接复制每 key 限制为 5MiB / 1 万项，超限明确拒绝；取消只停止后续操作，不回滚已完成写入，也不能终止已发送的 Lua 脚本
* 细化内存体检的权限不足、命令不支持 / 禁用和采样失败提示，不将降级估算冒充实际内存占比

## Key 搜索与加载体验（2026-11-12 补充）
* 修复模糊搜索点击「加载更多」后 key 面板空白的问题：追加加载期间保留已有列表和滚动位置，修正虚拟列表重新绑定时的滚动状态
* 后续分页失败会显示错误并保留已加载结果；重试时清除旧错误，SCAN 重复返回的 key 自动去重，空的后续页不清空已有结果
* 修复「加载中」文字跟随圆圈一起旋转、提示挤在面板顶部的问题：首次加载提示居中，仅圆圈旋转，文字保持静止，适配深浅色主题
* 隔离首次加载与「加载更多」按钮的状态样式，按钮不再整块旋转或出现额外圆圈边框；追加加载期间仍可查看已加载的 key

## 退出与快捷键
* 设置新增快捷键说明，按全局操作、命令面板和命令台分组，展示按键、适用场景及关闭/退出保护，支持中英文与深浅色主题
* 调整设置底部顺序：安装说明位于普通设置最后；开发者/API 组仅在开启开发者模式后显示，并始终排在安装说明之后
* 关闭窗口或 Cmd/Ctrl+Q 时，仅在仍有已连接 Redis 时提醒（包含后台连接）；没有连接则直接退出，即使留有断线草稿也不提醒，保存中仍阻止退出
* 退出确认框收窄至 360px，适配深浅色，默认「继续使用」、Esc 取消，丢弃草稿的退出按钮使用红色提醒
* Cmd/Ctrl+W 只关闭当前 key，保留连接、数据库和搜索条件；有草稿先确认，保存中禁止关闭，无 key 时不退出应用；macOS 新增 File → Close Key 菜单

## 第三方平台导入
* 设置页新增「第三方平台数据导入」，支持 AnotherRedisDesktopManager（.ano）和 Tiny RDM（.zip）的连接配置
* 导入前预览可导入数量、跳过明细和注意事项；确认后只新增连接，不覆盖现有连接，同组重名自动编号
* 按地址去重：host:port 已存在的连接直接跳过并说明原因，同文件内重复只保留第一条；启用 SSH 时按跳板机路由区分，不会误判或覆盖
* 支持名称、地址、ACL、只读、DB、分组、Cluster、SSH 账号、基础 TLS 和自定义代理；Sentinel、Unix Socket、双向 TLS、自定义 SNI、SSH Agent、系统代理会明确跳过并说明原因
* ARDM 的 TLS 保持其原本的跳过证书校验行为；私钥和 CA 只保存路径，跨机器导入需要重新指定

## 连接图标
* 图标内字符支持自定义，最多 4 个字符，按每行 2 个显示；留空仍使用连接名称首字，图标底图尺寸保持不变

## 应用包更新代理
* 首次使用时代理地址预填 http://127.0.0.1:1081，不用手动输入；已经保存过的地址保持不变

## 超大 String
* 超过 5MB 的 string 只展示前 2000 个字符，不再先下载 5MB 内容，避免打开大 key 时界面卡住
* 超大 key 为只读预览：无法编辑、复制、格式化和保存，避免复制或保存不完整内容；提示会明确说明只读原因
`,
  '0.8.2': {
    zh: `## v0.7.6 至 v0.8.2 更新概览
* SSH 账号独立管理：保存、编辑、测试和复用账号，兼容旧连接配置迁移；被连接引用的账号不可直接删除
* 连接右键支持「复制连接」，保留配置与分组，同组重名自动编号，创建后打开副本供修改
* 支持导入 AnotherRedisDesktopManager（.ano）和 Tiny RDM（.zip）的连接配置，导入前预览、按地址与 SSH 路由去重，不覆盖已有连接；不支持的配置明确提示
* 连接图标可自定义最多 4 个字符，每行显示 2 个，留空仍使用连接名称首字
* 应用包更新代理默认预填 http://127.0.0.1:1081，已保存的地址保持不变
* 超过 5MB 的 String 只读取并展示前 2000 个字符；超大 key 为只读预览，禁止编辑、复制、格式化和保存，避免误用不完整内容
`,
    en: `## Updates from v0.7.6 through v0.8.2
* Manage SSH accounts separately: save, edit, test, and reuse accounts, with migration of legacy connection settings. Accounts referenced by connections cannot be deleted directly
* Duplicate Connection is available in the connection context menu, preserving settings and groups, numbering duplicate names, and opening the copy for editing
* Import connections from AnotherRedisDesktopManager (.ano) and Tiny RDM (.zip), with a preview and deduplication by address and SSH route. Existing connections are never overwritten, and unsupported settings are reported
* Customize connection icons with up to 4 characters, displayed 2 per row; leaving the field empty uses the first character of the connection name
* The application update proxy defaults to http://127.0.0.1:1081; previously saved addresses are preserved
* Strings larger than 5MB only load and display the first 2000 characters. Large keys are read-only: editing, copying, formatting, and saving are disabled to avoid using incomplete content
`,
  },
  '0.8.3': {
    zh: `## 更新检查与下载
* 正式版检查更新改为读取 GitHub /releases/latest 的网页跳转，安装包与 SHA256SUMS 直接按发布产物名下载，不再依赖 GitHub API 配额或 token
* beta / rc 预览版仍通过 release 列表检查更新；本地工程包按稳定通道检查
`,
    en: `## Update checks and downloads
* Stable updates read the GitHub /releases/latest redirect and download packages and SHA256SUMS directly by asset name, without GitHub API quotas or tokens
* beta / rc previews still check the release list; local engineering builds check the stable channel
`,
  },
}
