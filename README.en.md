# LiteRedis

[简体中文](README.md) · **English**

LiteRedis is a Redis desktop client for macOS, Windows and Linux. Find caches that never expire, compare configuration across environments, and check what changed on the server before saving an edit, all in one window.

[Download the stable release](https://github.com/Heartfilia/LiteRedis/releases/latest) · [All releases and previews](https://github.com/Heartfilia/LiteRedis/releases) · [Report an issue](https://github.com/Heartfilia/LiteRedis/issues)

## Common tasks

### Which large cache entries never expire?

Search for `cache:*` to load keys in pages using `SCAN`. Open **Filters**, click **Load metadata for loaded keys**, select **Persistent**, and sort by memory usage in descending order. Inspect the largest entries before setting a TTL for the batch. Choose a duration or a specific date and time in your local time zone.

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

**First launch after upgrading:** Close older copies first. LiteRedis copies only missing files and keeps the originals as backups. The previous locations are `~/Library/Application Support/LiteRedis/` on macOS, `%APPDATA%\LiteRedis\` on Windows and `$XDG_CONFIG_HOME/LiteRedis/` (default `~/.config/LiteRedis/`) on Linux. Once migration completes, only the new location is used. Upgrade both Windows editions if you use both. SSH private keys stay at their original paths. Both old and new files may contain plaintext credentials; keep them private.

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
