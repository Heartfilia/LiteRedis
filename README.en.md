# LiteRedis

[简体中文](README.md) · **English**

LiteRedis is a Redis desktop client for macOS, Windows and Linux. Find caches that never expire, compare configuration across environments, and check what changed on the server before saving an edit, all in one window.

[Download the stable release](https://github.com/Heartfilia/LiteRedis/releases/latest) · [All releases and previews](https://github.com/Heartfilia/LiteRedis/releases) · [Report an issue](https://github.com/Heartfilia/LiteRedis/issues)

## Common tasks

### Which keys contain a particular value?

Start with a key search such as `user:*`, load more pages if needed, and apply any filters. Exit multi-select and click **Value search** below the search box. Enter text and press Enter or **Search**. Optionally narrow the scope by literal key prefix (e.g. `user:`), type and case. Only the currently loaded, filtered keys are searched. Merged groups are deduplicated. The search never scans other pages.

Search strings, hash field names and values, list items, set members, sorted set members and scores, and stream message field names and values. The search is literal and case-insensitive by default. Search reads Redis data independently of editor drafts, which are preserved. Results are not a synchronized snapshot.

Each key appears once. For multiple matches, the panel shows matching keys and total occurrences in completed batches separately. Matches are counted independently within each field or item, without overlap: `aa` occurs twice in `aaaa`. Each key retains up to the first 20 excerpts within 4 KiB, including location data. The total includes occurrences beyond those limits. Use **Previous match / Next match** to browse retained excerpts without another Redis read. Click the result to preview the selected match or double-click to pin the tab. Both panels stay in sync.

Click a hit to scroll to and highlight the matching text in the editor. **Show again** returns to the match. **×** dismisses the highlight. Existing drafts, views and member filters stay in place. When the editor cannot verify a match, the relevant page is missing or a draft is open, it shows the original search excerpt and a reason. Collections other than Lists never auto-page to find a hit.

**Locate a JSON node:** When a new String tab opens from a result containing a JSON object or array, the tree expands to the matching field name or value if it can identify a single node. Choose **Copy JSONPath** in the location bar to copy a path such as `$.users[1].address["city.name"]`. Switching matches uses the loaded content. In an existing text tab, choose **Tree**. If a tree filter is active, clear it to resume highlighting.

**View JSON in collections:** For a match in a Hash value, List item, Set or ZSet member, or Stream field value, choose **View JSON** in the location bar once the editor has loaded and verified the row. The action appears for supported JSON objects and arrays. The read-only dialog lets you switch between the tree and original text and copy a JSONPath relative to that member or field value. **Previous match / Next match** inside the dialog stay within its retained matches. Previewing the JSON makes no extra Redis requests and never loads another page.

Stream previews show the message ID and field name. Each field in each message has its own matches. Close the dialog to navigate to a different field. If the target message is on an older page, choose **Load more** in the editor. The editor checks and highlights the match once the message is loaded. Matches in outer field names and plain text only receive an inline highlight.

Value search uses the original Redis text. For example, search for the literal escapes `\u4e0a\u6d77` to highlight the decoded text 上海 in the tree. Use **Text** to check duplicate properties, matches spanning nodes, partial escapes or results that exceed the automatic expansion limits.

A new List tab opens directly on the matching page. With 20 items per page, index 599 is row 600 on the page covering indices 580–599. Pages opened at a nonzero offset are read-only. Choose **View from start** to resume normal browsing. Existing List tabs keep their loaded pages. If a hit is outside the loaded range and no draft or member filter is active, choose **Show match page**. Opening a key or changing pages is a separate editor read outside the search budget below.

Read-only searches still add Redis and network load. Each search uses the limits for the connection’s environment. **Every production search requires confirmation** of the connection, DB, scope and budget. Narrow the scope if it exceeds the key limit.

| Environment | Max keys | Keys per batch | Initial pause | Content per key | Total read budget |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development | 1,000 | 16 | 80 ms | 128 KiB | 32 MiB |
| Staging or unspecified | 500 | 10 | 150 ms | 128 KiB | 16 MiB |
| Production | 100 | 5 | 300 ms | 64 KiB | 5 MiB |

**Read so far** updates per batch. It counts Redis replies read across all search connections and nodes, including setup, metadata, protocol overhead, binary data and nonmatches. TLS/SSH overhead and data still in transit are excluded. Redis may already have processed or sent additional data. Slow responses increase the pause up to two seconds. Faster responses gradually reduce it. Exhausting the budget, a timeout, a disconnect or **Stop** preserves completed batches. Unfinished keys are excluded from the no-match count. Stopping manually leaves the last reported byte count visible.

Queries allow up to 512 UTF-8 bytes. Each key can contain up to 1,000 items, counting both stream messages and fields. Collections require `MEMORY USAGE`; estimates above twice the per-key content limit are skipped. Sampling cannot guarantee the size of a single reply. See **Skipped** for details on size, binary values, expired keys, incomplete reads and permissions. **Back to keys** cancels the search and clears its results. Search text and snippets are not saved in local history.

### How do I work with several keys at once?

Click a key to preview it in italics. Clicking another new key replaces the preview. Double-click a key or tab to pin it. Editing pins it automatically, and a dot marks unsaved changes. You can open up to 10 tabs in the same connection and database.

Switching tabs preserves drafts, searches and scroll positions. Press `Cmd/Ctrl+R` to reload the active key from Redis. Drag to reorder, middle-click to close a tab, press `Cmd/Ctrl+W` to close the active tab, or right-click to close several. Save drafts before switching connections. Returning loads values on demand. A successful database switch clears the previous database’s tabs.

### How do I close a multi-select panel?

Press `Esc` in the key list to exit multi-select and clear checked keys, just like clicking **Multi-select** again. If the **⋯** menu is open, the first press dismisses it and keeps your selection. Press `Esc` again to exit multi-select, or choose **Cancel** at the bottom of the menu.

Delete, Set TTL, Rename prefix and copy destination panels keep their inputs and previews when you click outside or press `Esc`. Use **×**, **Cancel** or **Done** to close the panel. Pressing `Esc` still cancels a production confirmation.

### How do I check for conflicts before changing key prefixes?

Select keys, open **⋯ → Rename prefix**, enter the prefix and choose **Check and preview**. This only checks whether source and destination keys exist. You can filter the report to show issues only. Choose **Run changes (N)** to submit eligible keys. Existing destinations are skipped at execution time. Editing the inputs requires another check. Check up to 5,000 keys and 8 MiB of combined source and destination names at a time.

The dialog shows a result for each key. Filter by status or use **Copy failures** to copy the source names, destinations and reasons for confirmed failures. **Recheck failed keys** opens a fresh preview for those keys. Review and confirm again before running it. Verify unknown outcomes before proceeding. Each batch contains up to 200 keys. Stopping waits for the current batch and keeps completed changes. Copy any failure list you need before closing the dialog.

### How do I preview deletion and TTL changes?

Use **Multi-select** to choose test keys, then **Delete** or **Set TTL**. Choose a duration, a local date and time, or permanent expiry. **Check and preview** reads only TTLs for up to 5,000 keys and 8 MiB of names. Missing keys are skipped. Removing expiry also skips keys that are already permanent. Use **Edit TTL** to change the setting and preview again.

Check the connection, database and key names before confirming. Preview does not lock the keys. If another client recreates a key under the same name, the operation will affect the new key. Production connections also require `DELETE` or `CONFIRM`. Batches contain up to 200 keys. Stopping prevents later batches and keeps completed changes. Review the per-key results before closing the dialog. Only confirmed deletions close tabs. TTL changes preserve drafts. Recheck confirmed failures separately and verify unknown outcomes before proceeding.

For single and batch TTLs, choose **Date & time** to pick a date from the calendar and enter hours, minutes and seconds separately. Use local time on a 24-hour clock. You can type six digits in sequence, such as `182453` for `18:24:53`.

### Which large cache entries never expire?

Search for `cache:*` to load keys in pages using `SCAN`. Open **Filters**, click **Load metadata for loaded keys**, select **Persistent**, and sort by memory usage in descending order. Inspect the largest entries before setting a TTL for the batch. Choose a duration or a specific date and time in your local time zone.

Below the search box, the controls are **Value search**, **Filters** and **Refresh**, in that order. One panel opens at a time. Click the highlighted button again to close its panel and return to the key list. Applied filters and the match count remain visible. Switching to Value search does not apply pending filter edits.

Click the refresh button to the right of **Filters** to reload the first page of the current search. Refresh applies valid edits in the open filter panel and clears batch selection. Editor tabs and drafts stay open. Filtering or sorting by memory or item count loads metadata for the requested page when you refresh or load more.

Filters only cover **keys already loaded**. If nothing matches, check how many keys you loaded and whether the metrics are available. For a database-wide breakdown by prefix or type, run **Memory Doctor**. For latency issues, check the slow log alongside live metrics.

### How does a key differ between staging and production?

Connect to both instances, open `config:checkout` in staging, and select **Compare** in the editor. Choose the other connection, database and key. Show only the differences, or switch between JSON structure and raw text. Large integer IDs retain their precision.

Comparison supports String, Hash, List, Set, ZSet and Stream. It reads stored values without including unsaved drafts or switching your current database. Each side is read separately, up to 1 MiB and 5,000 items per side. Data can change between reads.

### How can I reduce the risk of an accidental write?

| Situation | What LiteRedis does |
| --- | --- |
| You only need to investigate | Enable **Protection mode (read-only)** on the connection. The **Production** label requires typed confirmation for high-risk actions but does not enable read-only mode. |
| Someone changes a value while you edit | Saving a String or a single Hash field checks for conflicts. If one occurs, LiteRedis keeps your draft and lets you compare it with the original and current Redis values. |
| You rename a key or delete a list item | Renaming stops if the destination exists. List deletion checks the original index and value so a duplicate elsewhere is left alone. |
| A write times out or the connection drops | An unknown outcome means the write may have succeeded. LiteRedis blocks resubmission until you explicitly acknowledge the result. Check the destination first. |

**Moving data?** Copy selected keys across connections or export them as JSON that preserves binary data. Imports and copies skip existing keys. Export limits are higher than import limits, so choose only compatible entries if you plan to import the file later. Cancelling a task does not undo completed writes. Use native Redis backup tools for a consistent backup. See [export format and limits](docs/export-format.md).

## Download and connect

Choose the file for your system on the [Releases page](https://github.com/Heartfilia/LiteRedis/releases). This guide covers `main`. Check the release you download for available features and packages.

| Platform | Download | Installation |
| --- | --- | --- |
| macOS · Apple Silicon | `LiteRedis-macos-arm64.dmg` | Drag the app into Applications. |
| macOS · Intel | `LiteRedis-macos-amd64.dmg` | Drag the app into Applications. |
| Windows x64 · Installer | `LiteRedis-amd64-installer.exe` | Run the installer. Updates use the same directory. |
| Windows x64 · Portable | `LiteRedis.exe` | Run the executable from a writable directory. |
| Linux x64 | `LiteRedis-linux-amd64.tar.gz` | Extract and run `./LiteRedis`. Requires GTK 3 and WebKitGTK 4.1. |

If your OS blocks the first launch, verify the download source and check the file against `SHA256SUMS` on the release page. For trusted downloads, review **System Settings → Privacy & Security** on macOS or **More info** in Windows SmartScreen. To check for updates later, click the version number in Settings.

**Automatic updates:** Packages and checksums download to `~/.literedis/updates/` (`%USERPROFILE%\.literedis\updates\` on Windows). The final replacement is staged beside the app to support installations on a different drive. Successful updates remove the previous app and downloaded files. If you defer the restart, keep the update files until you exit.

**First connection:** Choose standalone or Cluster, then enter the address and credentials. Standalone connections support database switching. Cluster uses DB 0 only. LiteRedis supports ACLs, TLS, and either an SSH tunnel or an HTTP/SOCKS5 proxy. Run the connection diagnostics to see which step failed. You can also preview and import AnotherRedisDesktopManager `.ano` or Tiny RDM `.zip` connection profiles in Settings.

**Local data:** `~/.literedis/config/` (`%USERPROFILE%\.literedis\config\` on Windows) holds connections, SSH profiles, settings, What’s New history, window state, SSH host fingerprints and the local API token. Debug logs live in `~/.literedis/logs/`. The installed and portable Windows editions can run side by side under the same user account. They share configuration but keep separate database selections and drafts.

**Log retention:** LiteRedis removes connection debug entries older than 72 hours at startup and hourly while running. `connection-debug.log` and `connection-debug.log.old` are each capped at 5 MiB. Only one rotated backup is kept, so heavy logging may shorten the available history.

**Upgrading:** LiteRedis uses existing files in `~/.literedis/` directly and no longer checks or imports older locations. If your settings are still in an older folder, close all instances, back up the files and copy the ones you need into `~/.literedis/config/` without overwriting existing files. SSH private keys stay at their original paths. Configuration files may contain plaintext credentials; keep them private.

## Run from source

Install Go 1.26.12+, Node.js 20 and npm, then follow the [Wails platform guide](https://wails.io/docs/gettingstarted/installation/) for system dependencies.

```bash
git clone https://github.com/Heartfilia/LiteRedis.git
cd LiteRedis
go install github.com/wailsapp/wails/v2/cmd/wails@v2.12.0
wails doctor
wails dev
```

Run `wails build` to build the app for your platform in `build/bin/`. On Linux with WebKitGTK 4.1, add `-tags webkit2_41` to both `wails dev` and `wails build`.

[Acceptance tests (Chinese)](ACCEPTANCE.md) · [Release workflow](.github/workflows/release.yml) · [Apache 2.0 license](LICENSE)
