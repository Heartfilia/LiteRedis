import { defineStore } from 'pinia'
import { listConnections, syncConnections, saveConnection, reorderConnections, deleteConnection, testConnection, connect, disconnect as disconnectAPI, pingConnection } from '../api/wails.js'
import { configResult, disconnectMessage, endpointChanged } from '../utils/configSync.js'
import { useWorkspaceStore } from './workspace.js'
import { isConnectionErrorMessage, formatConnectionLostMessage } from '../utils/connection.js'
import { useI18n } from '../i18n/index.js'
import { confirmDiscardEdits } from '../utils/editSafety.js'

const { t } = useI18n()

export const useConnectionsStore = defineStore('connections', {
  state: () => ({
    connections: [],
    refreshQueue: null,
    connectedIds: new Set(),
    connectingIds: new Set(),
    connectAttempts: new Map(),
    duplicatingIds: new Set(),
    heartbeatFailures: {},
    heartbeatTimer: null,
    heartbeatRunning: false,
    heartbeatInFlight: false,
    heartbeatGeneration: 0,
    heartbeatVisible: true,
    globalToast: '',
    globalToastOk: true,
    loading: false,
    error: null,
  }),

  getters: {
    isConnected: (state) => (id) => state.connectedIds.has(id),
    isConnecting: (state) => (id) => state.connectingIds.has(id),
    groupedConnections: (state) => {
      const groups = {}
      for (const conn of state.connections) {
        const g = conn.group || ''
        if (!groups[g]) groups[g] = []
        groups[g].push(conn)
      }
      return groups
    },
  },

  actions: {
    async loadConnections(silent = false) {
      // Serialize refreshes: a focus event and a save can overlap. Never lose
      // the result of a reconciliation that already disconnected a client.
      const refresh = (this.refreshQueue || Promise.resolve()).then(() => this._refreshConnections(silent))
      this.refreshQueue = refresh
      await refresh
      if (this.refreshQueue === refresh) this.refreshQueue = null
    },

    async _refreshConnections(silent) {
      if (!silent) this.loading = true
      this.error = null
      try {
        const live = this.connections.filter(c => this.connectedIds.has(c.id) || this.connectingIds.has(c.id))
        const previousDB = Object.fromEntries(live.map(c => [c.id, c.db ?? 0]))
        const versions = Object.fromEntries(live.map(c => [c.id, c.updated_at || '']))
        const snapshot = live.length ? await syncConnections(previousDB, versions) : { connections: await listConnections() }
        const latest = snapshot.connections || []
        const disconnected = new Set(snapshot.disconnected)
        const byID = new Map(latest.map(conn => [conn.id, conn]))
        const workspace = useWorkspaceStore()
        const changed = this.connections.filter(conn => {
          const next = byID.get(conn.id)
          return disconnected.has(conn.id) || !next || conn.updated_at !== next.updated_at || JSON.stringify(conn.ssh) !== JSON.stringify(next.ssh)
        })
        for (const conn of changed) {
          const next = byID.get(conn.id)
          const active = workspace.activeConnID === conn.id
          if (next && active) workspace.activeConnName = next.name
          const offlineSnapshot = !Object.hasOwn(previousDB, conn.id) && (active || workspace.connStates[conn.id])
          if (!disconnected.has(conn.id) && !(offlineSnapshot && endpointChanged(conn, next))) continue
          this.connectedIds.delete(conn.id)
          this.connectingIds.delete(conn.id)
          delete this.heartbeatFailures[conn.id]
          const message = disconnectMessage(conn.name, !next)
          workspace.applyConnectionLostState(conn.id, message, true)
          if (active || disconnected.has(conn.id)) this.showGlobalToast(message, false)
        }
        this.connections = latest
      } catch (e) {
        this.error = e.message || String(e)
        this.showGlobalToast(this.error, false)
      } finally {
        this.loading = false
      }
    },

    async save(cfg) {
      if (cfg.id && !await confirmDiscardEdits()) return { success: false, cancelled: true }
      const result = configResult(await saveConnection(cfg))
      if (result.success) {
        if (result.disconnected && cfg.id) {
          this.connectedIds.delete(cfg.id)
          this.connectingIds.delete(cfg.id)
          const nextFailures = { ...this.heartbeatFailures }
          delete nextFailures[cfg.id]
          this.heartbeatFailures = nextFailures
          useWorkspaceStore().applyConnectionLostState(cfg.id, result.message, true)
          this.showGlobalToast(result.message || 'Connection settings changed; reconnect required', true)
        }
        await this.loadConnections()
      }
      return result
    },

    async duplicate(id) {
      if (this.duplicatingIds.has(id)) return { success: false, cancelled: true }
      this.duplicatingIds.add(id)
      try {
        const source = this.connections.find(conn => conn.id === id)
        if (!source) throw new Error(t('connManager.copyMissing'))
        // Configs are JSON data. Deep-copy arrays and SSH snapshots, never live state.
        const cfg = JSON.parse(JSON.stringify(source))
        cfg.id = ''
        delete cfg.created_at
        delete cfg.updated_at
        delete cfg.sort_order
        const group = String(source.group || '').trim()
        const base = `${source.name.trim()} copy`
        const usedNames = new Set(this.connections
          .filter(conn => String(conn.group || '').trim() === group)
          .map(conn => conn.name.trim().toLowerCase()))
        cfg.name = base
        for (let n = 2; usedNames.has(cfg.name.toLowerCase()); n++) cfg.name = `${base} ${n}`
        const result = await this.save(cfg)
        if (!result.success) {
          this.showGlobalToast(result.message || t('connManager.copyFailed'), false)
          return result
        }
        // SaveConnection returns no ID; locate by the backend's unique group/name,
        // not list position (which can change after reload).
        const connection = this.connections.find(conn => conn.id !== id &&
          String(conn.group || '').trim() === group && conn.name === cfg.name)
        return { ...result, connection }
      } catch (e) {
        const message = e.message || String(e)
        this.showGlobalToast(message, false)
        return { success: false, message }
      } finally {
        this.duplicatingIds.delete(id)
      }
    },

    async reorder(items) {
      const result = configResult(await reorderConnections(items))
      if (result.success) {
        await this.loadConnections()
      } else {
        this.showGlobalToast(result.message, false)
      }
      return result
    },

    async moveConnection(id, targetId = '', targetGroup = '', placement = 'before') {
      const current = [...this.connections]
      const sourceIndex = current.findIndex(conn => conn.id === id)
      if (sourceIndex === -1) return { success: false, message: 'connection not found' }

      const moving = current[sourceIndex]
      // 目标分组里已有同名连接就先别动，避免出现两个重名连接
      const conflictName = String(moving.name || '').trim().toLowerCase()
      const conflict = current.some(conn =>
        conn.id !== id &&
        String(conn.group || '').trim() === String(targetGroup || '').trim() &&
        String(conn.name || '').trim().toLowerCase() === conflictName
      )
      if (conflict) {
        const message = t('connManager.moveDuplicateNameErr')
        this.showGlobalToast(message, false)
        return { success: false, message }
      }

      current.splice(sourceIndex, 1)
      const moved = { ...moving, group: targetGroup }

      let insertIndex = current.length
      if (targetId) {
        const targetIndex = current.findIndex(conn => conn.id === targetId)
        if (targetIndex !== -1) {
          insertIndex = targetIndex + (placement === 'after' ? 1 : 0)
        }
      } else {
        const lastGroupIndex = [...current].map((conn, index) => ({ conn, index }))
          .filter(({ conn }) => (conn.group || '') === targetGroup)
          .at(-1)?.index
        if (typeof lastGroupIndex === 'number') {
          insertIndex = lastGroupIndex + 1
        }
      }

      current.splice(insertIndex, 0, moved)

      const payload = current.map((conn, index) => ({
        id: conn.id,
        updated_at: conn.updated_at,
        group: conn.group || '',
        sort_order: index,
      }))

      return await this.reorder(payload)
    },

    async remove({ id, updated_at }) {
      if (!await confirmDiscardEdits()) return { success: false, cancelled: true }
      const result = configResult(await deleteConnection(id, updated_at))
      if (result.success) {
        this.connectedIds.delete(id)
        this.connectingIds.delete(id)
        await this.loadConnections()
      }
      return result
    },

    reportConnectionSuccess(id) {
      if (!id || (this.heartbeatFailures[id] || 0) === 0) return
      this.heartbeatFailures = { ...this.heartbeatFailures, [id]: 0 }
    },

    async reportConnectionFailure(id, error, threshold = 1) {
      if (!id || !isConnectionErrorMessage(error)) return null
      const failCount = (this.heartbeatFailures[id] || 0) + 1
      this.heartbeatFailures = { ...this.heartbeatFailures, [id]: failCount }
      const message = formatConnectionLostMessage(error)
      if (failCount < Math.max(1, threshold)) {
        return { success: false, disconnected: false, message }
      }
      this.connectedIds.delete(id)
      this.connectingIds.delete(id)
      try {
        await disconnectAPI(id)
      } catch (e) {}
      this.heartbeatFailures = { ...this.heartbeatFailures, [id]: 0 }
      return {
        success: false,
        disconnected: true,
        message,
      }
    },

    async handleConnectionFailure(id, error) {
      return await this.reportConnectionFailure(id, error, 1)
    },

    // 连接是否处于保护模式（只读）
    isReadOnly(id) {
      if (!id) return false
      const workspace = useWorkspaceStore()
      if (workspace.activeConnID === id && workspace.activeConfigInvalidated) return true
      const conn = this.connections.find(item => item.id === id)
      if (!conn) return false
      return !!(conn.read_only ?? conn.readOnly)
    },

    showGlobalToast(message, ok = true) {
      this.globalToast = message || ''
      this.globalToastOk = ok
    },

    clearGlobalToast() {
      this.globalToast = ''
    },

    async test(cfg) {
      // 前端兜底超时：防止 Go 的 TestConnection 在网络异常时永久卡住
      return await Promise.race([
        testConnection(cfg),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Connection test timeout after 15 seconds')), 15000)
        ),
      ])
    },

    async connect(id) {
      const workspace = useWorkspaceStore()
      const config = this.connections.find(item => item.id === id)
      if (!config) return { success: false, cancelled: true }
      const version = config.updated_at
      if (workspace.activeConfigInvalidated && workspace.activeConnID === id && !await confirmDiscardEdits()) {
        return { success: false, cancelled: true }
      }
      if (this.refreshQueue) await this.refreshQueue
      if (!this.connections.some(c => c.id === id && c.updated_at === version)) return { success: false, cancelled: true }
      if (this.connectingIds.has(id)) {
        return { success: false, message: 'connecting' }
      }
      const state = workspace.activeConnID === id ? workspace : workspace.connStates[id]
      const db = !config.is_cluster && !state?.activeConfigInvalidated && Number.isInteger(state?.currentDB)
        ? state.currentDB : -1
      const attempt = Symbol(id)
      this.connectAttempts.set(id, attempt)
      const current = () => this.connectAttempts.get(id) === attempt && this.connectingIds.has(id)
      this.connectingIds.add(id)
      let timedOut = false
      let timer
      try {
        // 前端兜底超时：防止 Go 的 Connect 在网络异常时永久卡住。
        // 超时后补一次 disconnect，回收后端可能仍会成功建立的孤儿连接
        //（Go 侧 Connect 不会因前端放弃而中止）。
        const result = await Promise.race([
          connect(id, version, db),
          new Promise((_, reject) =>
            timer = setTimeout(() => {
              timedOut = true
              reject(new Error('Connection timeout after 15 seconds'))
            }, 15000)
          ),
        ])
        if (!current()) return { success: false, cancelled: true }
        if (result.stale) {
          this.connectingIds.delete(id)
          await this.loadConnections(true)
          this.showGlobalToast(disconnectMessage(config.name, !this.connections.some(c => c.id === id)), false)
          return { success: false, cancelled: true }
        }
        if (result.success) {
          this.connectedIds.add(id)
          this.heartbeatFailures = { ...this.heartbeatFailures, [id]: 0 }
        }
        return result
      } catch (e) {
        if (!current()) return { success: false, cancelled: true }
        if (timedOut) {
          try { await disconnectAPI(id) } catch (_) { /* 尽力回收即可 */ }
        }
        return { success: false, message: e.message || String(e) }
      } finally {
        clearTimeout(timer)
        if (this.connectAttempts.get(id) === attempt) {
          this.connectAttempts.delete(id)
          this.connectingIds.delete(id)
        }
      }
    },

    async disconnect(id) {
      if (!await confirmDiscardEdits()) return false
      await disconnectAPI(id)
      this.connectedIds.delete(id)
      this.connectingIds.delete(id)
      if (this.heartbeatFailures[id] !== undefined) {
        const nextFailures = { ...this.heartbeatFailures }
        delete nextFailures[id]
        this.heartbeatFailures = nextFailures
      }
      return true
    },

    setHeartbeatVisibility(visible) {
      this.heartbeatVisible = visible
    },

    stopHeartbeat() {
      this.heartbeatGeneration++
      if (this.heartbeatTimer) {
        clearTimeout(this.heartbeatTimer)
        this.heartbeatTimer = null
      }
      this.heartbeatRunning = false
      this.heartbeatInFlight = false
    },

    startHeartbeat(workspaceStore) {
      if (this.heartbeatRunning) return
      this.heartbeatRunning = true
      const generation = ++this.heartbeatGeneration
      this._scheduleHeartbeat(workspaceStore, generation)
    },

    _heartbeatIsCurrent(generation) {
      return this.heartbeatRunning && this.heartbeatGeneration === generation
    },

    _scheduleHeartbeat(workspaceStore, generation) {
      if (!this._heartbeatIsCurrent(generation) || this.heartbeatTimer || this.heartbeatInFlight) return
      this.heartbeatTimer = setTimeout(async () => {
        this.heartbeatTimer = null
        if (!this._heartbeatIsCurrent(generation)) return
        this.heartbeatInFlight = true
        try {
          if (this.heartbeatVisible) {
            await this._runHeartbeatCycle(workspaceStore, generation)
          }
        } finally {
          if (this._heartbeatIsCurrent(generation)) {
            this.heartbeatInFlight = false
            this._scheduleHeartbeat(workspaceStore, generation)
          }
        }
      }, 20000)
    },

    async _runHeartbeatCycle(workspaceStore, generation) {
      const ids = [...this.connectedIds]
      for (const id of ids) {
        if (!this._heartbeatIsCurrent(generation)) return
        if (!this.connectedIds.has(id) || this.connectingIds.has(id)) continue
        try {
          const result = await pingConnection(id)
          if (!this._heartbeatIsCurrent(generation) || !this.connectedIds.has(id)) continue
          if (result?.success) {
            const hadFailures = (this.heartbeatFailures[id] || 0) > 0
            this.reportConnectionSuccess(id)
            if (hadFailures && workspaceStore?.activeConnID === id) {
              this.showGlobalToast('当前 Redis 连接已恢复', true)
              await workspaceStore.refreshAfterReconnect(id)
            }
            continue
          }
          await this._recordHeartbeatFailure(id, result?.message || 'Redis connection lost', workspaceStore, generation)
        } catch (e) {
          if (!this._heartbeatIsCurrent(generation) || !this.connectedIds.has(id)) continue
          await this._recordHeartbeatFailure(id, e, workspaceStore, generation)
        }
      }
    },

    async _recordHeartbeatFailure(id, error, workspaceStore, generation) {
      if (!this._heartbeatIsCurrent(generation) || !this.connectedIds.has(id)) return
      const failure = await this.reportConnectionFailure(id, error, 2)
      if (!this._heartbeatIsCurrent(generation)) return
      if (failure?.disconnected && workspaceStore?.activeConnID === id && failure.message) {
        workspaceStore.applyConnectionLostState(id, failure.message)
        this.showGlobalToast('当前 Redis 连接已断开', false)
      }
    },
  },
})
