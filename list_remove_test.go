package main

import (
	"slices"
	"testing"
)

func TestLRemoveAtCheckedPinsDBAndHonorsReadOnly(t *testing.T) {
	a, mini := connectedWriteTestApp(t)
	for _, db := range []int{4, 7} {
		if _, err := mini.DB(db).Push("key", "A", "B", "A"); err != nil {
			t.Fatal(err)
		}
	}
	if r := a.LRemoveAtChecked("test", 7, "key", 2, "A"); !r.Success {
		t.Fatalf("delete failed: %+v", r)
	}
	cfg, db, err := a.manager.GetConnectionState("test")
	if err != nil || db != 4 {
		t.Fatalf("workspace DB changed: %d %v", db, err)
	}
	cfg.ID, cfg.ReadOnly = "readonly", true
	if err := a.manager.Connect(cfg); err != nil {
		t.Fatal(err)
	}
	if r := a.LRemoveAtChecked("readonly", 7, "key", 0, "A"); r.Success || r.Code != "rejected" {
		t.Fatalf("ignored read-only mode: %+v", r)
	}
	for db, want := range map[int][]string{4: {"A", "B", "A"}, 7: {"A", "B"}} {
		if got, err := mini.DB(db).List("key"); err != nil || !slices.Equal(got, want) {
			t.Fatalf("db%d: %q %v", db, got, err)
		}
	}
}
