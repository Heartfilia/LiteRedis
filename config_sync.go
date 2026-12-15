package main

import "LiteRedis/backend/config"

// SyncConnections receives only IDs with changed configurations and their old
// default DBs. Always take credentials and protection flags from disk.
func (a *App) SyncConnections(previousDB map[string]int) ([]string, error) {
	list, err := config.ListConnections()
	if err != nil {
		return nil, err
	}
	latest := make(map[string]*config.ConnectionConfig, len(list))
	for i := range list {
		latest[list[i].ID] = &list[i]
	}
	var disconnected []string
	for id, db := range previousDB {
		if a.manager.ReconcileConnection(id, db, latest[id]) {
			a.stopPubSub(id)
			a.registry.UnpublishConn(id)
			disconnected = append(disconnected, id)
		}
	}
	return disconnected, nil
}
