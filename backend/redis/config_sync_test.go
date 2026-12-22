package redis

import (
	"net"
	"strconv"
	"strings"
	"testing"

	"LiteRedis/backend/config"
	"github.com/alicebob/miniredis/v2"
	"github.com/alicebob/miniredis/v2/server"
)

func TestConnectForDBNeverPublishesDefaultOnFailedRestore(t *testing.T) {
	mini := miniredis.RunT(t)
	host, portText, err := net.SplitHostPort(mini.Addr())
	if err != nil {
		t.Fatal(err)
	}
	port, _ := strconv.Atoi(portText)
	cfg := config.ConnectionConfig{ID: "restored", Host: host, Port: port, DB: 0}
	m := NewClientManager()
	t.Cleanup(m.DisconnectAll)
	mini.Server().SetPreHook(func(peer *server.Peer, command string, _ ...string) bool {
		if strings.EqualFold(command, "SELECT") {
			peer.WriteError("ERR DB index is out of range")
			return true
		}
		return false
	})
	if err := m.ConnectForDB(cfg, 5); err == nil || m.IsConnected(cfg.ID) {
		t.Fatal("failed restore published a client", err)
	}
	mini.Server().SetPreHook(nil)
	if err := m.ConnectForDB(cfg, 5); err != nil {
		t.Fatal(err)
	}
	client, db, err := m.GetClientAndDB(cfg.ID)
	if err != nil || db != 5 || !m.MatchesSavedProfile(cfg) {
		t.Fatal("session and saved DB not independent", err)
	}
	if err := client.Set(t.Context(), "restored", "yes", 0).Err(); err != nil || !mini.DB(5).Exists("restored") || mini.DB(0).Exists("restored") {
		t.Fatal("wrong DB after restore", err)
	}
}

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

func TestMatchesSavedProfileChecksLegacySSHChangeButNotSessionDB(t *testing.T) {
	m := NewClientManager()
	cfg := config.ConnectionConfig{ID: "shared", DB: 2, SSHEnabled: true, SSH: &config.SSHConfig{Host: "first"}}
	m.clients[cfg.ID] = &activeConn{cfg: cfg, currentDB: 2, defaultDB: 2}
	if err := m.SetCurrentDB(cfg.ID, 5); err != nil || !m.MatchesSavedProfile(cfg) {
		t.Fatal("session DB treated as a profile change", err)
	}
	cfg.SSH = &config.SSHConfig{Host: "replacement"}
	if m.MatchesSavedProfile(cfg) {
		t.Fatal("missed SSH change with the original timestamp")
	}
}
