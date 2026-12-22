import { defineStore } from 'pinia'
import { listSSHProfiles, saveSSHProfile, deleteSSHProfile } from '../api/wails.js'
import { useConnectionsStore } from './connections.js'
import { useWorkspaceStore } from './workspace.js'
import { confirmDiscardEdits } from '../utils/editSafety.js'
import { configResult } from '../utils/configSync.js'

export const useSSHProfilesStore = defineStore('sshProfiles', {
  state: () => ({ profiles: [], loading: false, error: '', generation: 0 }),
  actions: {
    async load(silent = false) {
      const generation = ++this.generation
      if (!silent) this.loading = true
      this.error = ''
      try {
        const profiles = await listSSHProfiles() || []
        if (generation === this.generation) this.profiles = profiles
      } catch (e) {
        if (generation === this.generation) this.error = e.message || String(e)
      } finally {
        if (generation === this.generation) this.loading = false
      }
    },
    async save(profile) {
      if (profile.id && !await confirmDiscardEdits()) return { success: false, cancelled: true }
      const result = configResult(await saveSSHProfile(profile))
      if (result.success) {
        const connections = useConnectionsStore()
        for (const id of result.disconnected_ids || []) {
          connections.connectedIds.delete(id)
          connections.connectingIds.delete(id)
          delete connections.heartbeatFailures[id]
          useWorkspaceStore().applyConnectionLostState(id, result.message, true)
        }
        await Promise.all([this.load(), connections.loadConnections()])
      }
      return result
    },
    async remove(id, updatedAt) {
      const result = configResult(await deleteSSHProfile(id, updatedAt))
      if (result.success) await this.load()
      return result
    },
  },
})
