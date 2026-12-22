//go:build darwin || linux

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestBinaryApplyScript(t *testing.T) {
	for _, tc := range []struct {
		name, newContent string
		ok               bool
	}{
		{"replace", "#!/bin/sh\necho updated\n", true},
		{"empty stage", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			target := filepath.Join(dir, "User's LiteRedis")
			staged := filepath.Join(dir, ".literedis-stage-123")
			if err := os.WriteFile(target, []byte("old"), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(staged, []byte(tc.newContent), 0700); err != nil {
				t.Fatal(err)
			}
			out, err := exec.Command("/bin/sh", "-c", buildBinaryApplyScript(0, target, staged)).CombinedOutput()
			if (err == nil) != tc.ok || (tc.ok && string(out) != "updated\n") {
				t.Fatalf("unexpected handoff: %s %v", out, err)
			}
			want := "old"
			if tc.ok {
				want = tc.newContent
			}
			if got, err := os.ReadFile(target); err != nil || string(got) != want {
				t.Fatalf("unexpected target: %s, %v", got, err)
			}
			if files, err := os.ReadDir(dir); err != nil || len(files) != 1 {
				t.Fatalf("leftover staging or backup: %v, %v", files, err)
			}
		})
	}
}
