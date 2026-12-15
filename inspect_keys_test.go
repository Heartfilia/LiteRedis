package main

import (
	"testing"
	"time"
)

func TestInspectLoadedKeys(t *testing.T) {
	a, mini := connectedWriteTestApp(t)
	db := mini.DB(2)
	db.Set("name", "张")
	db.SetTTL("name", time.Minute)
	db.Set("empty", "")
	db.HSet("hash", "a", "1", "b", "2")
	mini.DB(4).Set("name", "different")
	rows, err := a.InspectLoadedKeys("test", 2, []string{"name", "hash", "missing", "empty"})
	if err != nil || len(rows) != 4 || rows[0].Count != 3 || rows[0].TTL != 60 || rows[1].Type != "hash" || rows[1].Count != 2 || rows[1].TTL != -1 || rows[2].TTL != -2 || rows[2].Count != -1 || rows[3].Count != 0 {
		t.Fatalf("inspection: %+v, %v", rows, err)
	}
	if selected, err := a.GetConnectionDB("test"); err != nil || selected != 4 {
		t.Fatalf("changed workspace DB: %v %v", selected, err)
	}
	if _, err := a.InspectLoadedKeys("test", 4, make([]string, 501)); err == nil {
		t.Fatal("accepted oversized inspection")
	}
	if _, err := a.InspectLoadedKeys("test", -1, []string{"name"}); err == nil {
		t.Fatal("inspection must specify DB")
	}
}
