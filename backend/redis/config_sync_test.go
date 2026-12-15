package redis

import (
	"testing"

	"LiteRedis/backend/config"
)

func TestReconcileConnectionPreservesSelectedDB(t *testing.T) {
	m := NewClientManager()
	old := config.ConnectionConfig{ID: "one", Host: "localhost", DB: 4, ClusterAddrs: []string{}}
	m.clients[old.ID] = &activeConn{cfg: old, currentDB: 4}
	next := old
	next.ClusterAddrs = nil
	next.ReadOnly = true
	next.DB = 0 // on-disk default, not the selected DB
	if m.ReconcileConnection(old.ID, 0, &next) {
		t.Fatal("metadata edit disconnected active client")
	}
	conn := m.clients[old.ID]
	if !conn.cfg.ReadOnly || conn.cfg.DB != 4 || conn.currentDB != 4 || next.DB != 0 {
		t.Fatal("metadata not applied, or DB overwritten")
	}
	next.DB = 4 // default actually changed, even though it now equals the selected DB
	if !m.ReconcileConnection(old.ID, 0, &next) || m.clients[old.ID] != nil {
		t.Fatal("changed default DB did not disconnect")
	}
	m.clients[old.ID] = &activeConn{cfg: old, currentDB: 4, defaultDB: 4}
	next.Host = "other"
	if !m.ReconcileConnection(old.ID, 4, &next) || m.clients[old.ID] != nil {
		t.Fatal("changed transport did not disconnect")
	}
}

func TestLocalSaveKeepsSessionDBAndDetectsDefaultChange(t *testing.T) {
	m := NewClientManager()
	cfg := config.ConnectionConfig{ID: "one", Host: "localhost", DB: 2}
	m.clients[cfg.ID] = &activeConn{cfg: cfg, currentDB: 2, defaultDB: 2}
	if err := m.SetCurrentDB(cfg.ID, 7); err != nil {
		t.Fatal(err)
	}
	cfg.Name, cfg.ReadOnly = "updated", true
	if m.ApplyConnectionConfig(cfg) {
		t.Fatal("metadata-only save disconnected the session")
	}
	if live, db, err := m.GetConnectionState(cfg.ID); err != nil || db != 7 || live.DB != 7 || !live.ReadOnly {
		t.Fatalf("lost DB or protection: %d %v", db, err)
	}
	cfg.DB = 7
	if !m.ApplyConnectionConfig(cfg) {
		t.Fatal("saved DB changed to the selected DB without disconnecting")
	}
}
