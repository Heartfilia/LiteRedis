/**
 * 在页面加载前注入 Wails 的假后端。
 * 前端所有数据都走 window.go.main.App.XXX()，这里用 Proxy 兜底，
 * 只给冒烟测试真正用到的几个方法提供数据。
 */

export const CONNECTIONS = [
  { id: 'conn-dev', name: 'dev', host: '127.0.0.1', port: 6379, db: 0, group: '' },
  { id: 'conn-prod', name: 'prod-backup', host: '10.0.0.5', port: 6380, db: 0, group: '' },
]

export async function installWailsMock(page, options = {}) {
  await page.addInitScript(
    ({ connections, keyCount, tabsEnabled }) => {
      const settings = {
        key_scan_count: 200,
        hash_load_count: 20,
        list_load_count: 20,
        set_load_count: 20,
        zset_load_count: 20,
        stream_load_count: 20,
        search_history_limit: 10,
        key_display_mode: 'tree',
        font_size_level: 'small',
        watermark_enabled: false,
        watermark_text: '',
        watermark_size: 16,
        watermark_angle: -22,
        watermark_opacity: 12,
        watermark_density: 3,
        language: 'zh',
        local_api_enabled: false,
        local_api_port: 64201,
        proxy_enabled: false,
        proxy_url: '',
        last_seen_version: '1.0.0',
        onboarding_done: true,
        connection_tabs_enabled: tabsEnabled,
        command_history: [],
      }

      // 测试可以随时模拟断网：命中的数据接口会抛出连接类错误
      const net = { up: true }
      const refused = 'dial tcp 127.0.0.1:6379: connect: connection refused'
      const guard = (value) => {
        if (!net.up) throw new Error(refused)
        return value
      }

      const keys = Array.from({ length: keyCount }, (_, index) => ({
        name: 'user:' + (index % 60) + ':field:' + index,
        type: ['string', 'hash', 'list', 'set', 'zset'][index % 5],
        ttl: index % 7 === 0 ? 3600 : -1,
      }))

      const impl = {
        ListConnections: () => connections,
        SyncConnections: async () => ({ connections: await window.go.main.App.ListConnections(), disconnected: [] }),
        ListSSHProfiles: () => [],
        GetSettings: () => ({ ...settings }),
        SaveSettings: () => ({ success: true }),
        GetAppVersion: () => '1.0.0',
        GetReleaseNotes: () => ({ found: false, body: '', url: '' }),
        MarkVersionSeen: () => ({ success: true }),
        CompleteOnboarding: () => ({ success: true }),
        GetCommandHistory: () => ['GET user:1:field:1', 'INFO memory'],
        PushCommandHistory: () => ({ success: true }),
        ClearCommandHistory: () => ({ success: true }),
        GetOperationRecords: () => ({ records: [], total: 0 }),
        ClearOperationRecords: () => ({ success: true }),
        GetDatabases: () => 16,
        DBSize: () => 5000,
        GetConnectionDB: () => 0,
        Connect: (id, _, db) => ({ success: true, init_db: db === -1 ? connections.find(c => c.id === id)?.db ?? 0 : db }),
        Disconnect: () => ({ success: true }),
        IsConnected: () => true,
        PingConnection: () => guard({ success: true }),
        SelectDB: () => guard({ success: true }),
        ScanKeys: (connId, pattern, count) =>
          guard({
            keys: keys.slice(0, Math.min(count || 200, keys.length)),
            next_cursor: 0,
            has_more: false,
          }),
        GetValue: () =>
          guard({
            key: '',
            type: 'string',
            string_val: JSON.stringify(
              Object.fromEntries(
                Array.from({ length: 3000 }, (_, i) => [
                  'field_' + String(i).padStart(4, '0'),
                  'value-' + i + '-' + 'x'.repeat(20),
                ])
              )
            ),
          }),
        GetConnectionOverview: () =>
          guard({
            host: '127.0.0.1',
            port: 6379,
            used_memory: '1.2 MB',
            current_db: 0,
            total_keys: 5000,
            uptime_human: '2 天',
          }),
        ExecuteRedisCommand: () => guard({ success: true, output: 'PONG' }),
        ExecuteRedisCommandForce: () => guard({ success: true, output: 'PONG' }),
        GetLocalAPIInfo: () => ({ running: false, port: 0, token: '', error: '' }),
        GetDiagnostics: () => ({ connections: [] }),
        GetUpdateInfo: () => ({ need_update: false, latest: '1.0.0' }),
        CheckLatestRelease: () => ({ need_update: false, latest: '1.0.0' }),
        PreviewThirdPartyImport: () => ({ canceled: true, total: 0, importable: 0, skipped: 0 }),
        ApplyThirdPartyImport: () => ({ added: 0, updated: 0, skipped: 0 }),
        CancelThirdPartyImport: () => ({ success: true }),
      }

      window.go = {
        main: {
          App: new Proxy(
            {},
            {
              get: (_target, method) => (...args) =>
                Promise.resolve(typeof impl[method] === 'function' ? impl[method](...args) : { success: true }),
            }
          ),
        },
      }
      // 测试开关：window.__wailsMock.setNetworkUp(false) 模拟断网
      window.__wailsMock = {
        setNetworkUp: (up) => {
          net.up = up
        },
      }
      // Keep the event bridge testable; this is still a browser mock, not a native close.
      const events = new Map()
      window.__wailsMock.emit = (name, ...args) => { for (const callback of events.get(name) || []) callback(...args) }
      window.runtime = new Proxy(
        {},
        {
          get: (_target, method) => method === 'EventsOnMultiple' ? (name, callback) => {
            if (!events.has(name)) events.set(name, new Set())
            events.get(name).add(callback)
            return () => events.get(name)?.delete(callback)
          } : () => {},
        }
      )
    },
    {
      connections: options.connections || CONNECTIONS,
      keyCount: options.keyCount || 3000,
      tabsEnabled: options.tabs === true,
    }
  )
}
