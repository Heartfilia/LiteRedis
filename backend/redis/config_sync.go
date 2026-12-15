package redis

import "LiteRedis/backend/config"

// ReconcileConnection applies a change made by another instance. The user's
// current DB is session-local and must not be reset by metadata edits.
func (m *ClientManager) ReconcileConnection(id string, previousDB int, saved *config.ConnectionConfig) bool {
	m.mu.Lock()
	conn := m.clients[id]
	m.nextOperationVersionLocked(id) // also invalidate a pending connect with old settings
	if conn != nil && saved != nil && saved.DB == previousDB && conn.applyMetadata(*saved) {
		m.mu.Unlock()
		return false
	}
	delete(m.clients, id)
	m.mu.Unlock()
	closeActiveConnection(conn)
	return true
}
