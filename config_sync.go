package main

import (
	"time"

	"LiteRedis/backend/config"
)

type ConnectionSnapshot struct {
	Connections  []config.ConnectionConfig `json:"connections"`
	Disconnected []string                  `json:"disconnected"`
}

// Apply and display the same disk snapshot, even when another window saves
// during focus refresh. The frontend supplies only the previous defaults and versions.
func (a *App) SyncConnections(previousDB map[string]int, versions map[string]string) (ConnectionSnapshot, error) {
	list, err := config.ListConnections()
	if err != nil {
		return ConnectionSnapshot{}, err
	}
	latest := make(map[string]*config.ConnectionConfig, len(list))
	for i := range list {
		latest[list[i].ID] = &list[i]
	}
	result := ConnectionSnapshot{Connections: list, Disconnected: []string{}}
	for id, db := range previousDB {
		saved := latest[id]
		version, err := time.Parse(time.RFC3339Nano, versions[id])
		if saved != nil && err == nil && saved.UpdatedAt.Equal(version) && saved.DB == db && a.manager.MatchesSavedProfile(*saved) {
			continue
		}
		if a.manager.ReconcileConnection(id, db, saved) {
			a.stopPubSub(id)
			a.registry.UnpublishConn(id)
			result.Disconnected = append(result.Disconnected, id)
		}
	}
	return result, nil
}
