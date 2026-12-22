//go:build darwin

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildApplyScriptSwapsBundle(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "LiteRedis.app")
	staged := filepath.Join(dir, ".literedis-stage-123", "LiteRedis.app")
	if err := os.MkdirAll(target, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "old.txt"), []byte("old"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(staged, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(staged, "new.txt"), []byte("new"), 0644); err != nil {
		t.Fatal(err)
	}

	scriptPath := filepath.Join(dir, "apply.sh")
	if err := os.WriteFile(scriptPath, []byte(buildApplyScript(0, target, staged, false)), 0700); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("/bin/sh", scriptPath).CombinedOutput(); err != nil {
		t.Fatalf("apply script failed: %v: %s", err, out)
	}

	if _, err := os.Stat(filepath.Join(target, "new.txt")); err != nil {
		t.Fatalf("new bundle was not installed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(target, "old.txt")); !os.IsNotExist(err) {
		t.Fatal("old bundle content leaked into new bundle")
	}
	if _, err := os.Stat(filepath.Dir(staged)); !os.IsNotExist(err) {
		t.Fatal("staging directory or backup bundle was not cleaned up")
	}
	if _, err := os.Stat(staged); !os.IsNotExist(err) {
		t.Fatal("staged bundle was not moved")
	}
}

func TestBuildApplyScriptRollsBackFailedReplacement(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "LiteRedis.app")
	staged := filepath.Join(dir, ".literedis-stage-123", "LiteRedis.app")
	for _, path := range []string{target, staged} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(target, "original"), []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	// Only the second move fails. Exercise the real backup and rollback moves.
	script := `mv() { if [ "$1" = "$staged" ]; then return 1; fi; /bin/mv "$@"; }
` + buildApplyScript(0, target, staged, false)
	if err := exec.Command("/bin/sh", "-c", script).Run(); err == nil {
		t.Fatal("failed replacement reported success")
	}
	if data, err := os.ReadFile(filepath.Join(target, "original")); err != nil || string(data) != "keep" {
		t.Fatal("lost original app on rollback", err)
	}
	if entries, err := os.ReadDir(dir); err != nil || len(entries) != 1 {
		t.Fatal("rollback left staging files", entries, err)
	}
}

// This uses real disk-image tools but only temporary, inert fixture bundles.
func TestMacUpdateDMGWorkspace(t *testing.T) {
	if os.Getenv("LR_DMG_FIXTURE") != "1" {
		t.Skip("set LR_DMG_FIXTURE=1 to mount a temporary test image")
	}
	home := isolatedUpdateHome(t)
	workspace, lease, err := newUpdateWorkspace()
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	image := filepath.Join(workspace, "LiteRedis-macos-arm64.dmg")
	src := t.TempDir()
	bin := filepath.Join(src, "LiteRedis.app", "Contents", "MacOS", "LiteRedis")
	target := filepath.Join(home, "Test Apps", "LiteRedis.app")
	for _, dir := range []string{target, filepath.Dir(bin)} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(bin, []byte("new version"), 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(target, "old"), []byte("previous"), 0600); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("hdiutil", "create", "-srcfolder", src, "-volname", "LiteRedisTest", "-format", "UDZO", image).CombinedOutput(); err != nil {
		t.Fatalf("create fixture: %v: %s", err, out)
	}
	var script string
	_, restart, err := stageMacUpdate(image, target, func(s string) error { script = s; return nil })
	if err != nil || !restart || script == "" {
		t.Fatalf("staging: %v, restart=%t", err, restart)
	}
	if _, err := os.Stat(filepath.Join(target, "old")); err != nil {
		t.Fatal("replaced the app before exit")
	}
	_ = lease.Close()
	if err := removeUpdateFiles(workspace); err != nil {
		t.Fatal(err)
	}
	// Simulate exit; never launch a desktop application in this test.
	script = strings.Replace(script, fmt.Sprintf("pid=%d", os.Getpid()), "pid=0", 1)
	script = "open() { return 0; }\n" + script
	if out, err := exec.CommandContext(t.Context(), "/bin/sh", "-c", script).CombinedOutput(); err != nil {
		t.Fatalf("apply: %v: %s", err, out)
	}
	if data, err := os.ReadFile(filepath.Join(target, "Contents", "MacOS", "LiteRedis")); err != nil || string(data) != "new version" {
		t.Fatal("new application missing", err)
	}
	if _, err := os.Stat(filepath.Join(target, "old")); !os.IsNotExist(err) {
		t.Fatal("old app contents remain")
	}
	if entries, err := os.ReadDir(filepath.Dir(target)); err != nil || len(entries) != 1 {
		t.Fatal("staging directory or old version left behind", entries, err)
	}
	if _, err := os.Stat(workspace); !os.IsNotExist(err) {
		t.Fatal("download or mount left behind")
	}
}

func TestBuildApplyScriptHandlesQuotedPaths(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "weird 'dir'")
	target := filepath.Join(dir, "App.app")
	staged := filepath.Join(dir, "App.app.update")
	if err := os.MkdirAll(target, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(staged, 0755); err != nil {
		t.Fatal(err)
	}
	scriptPath := filepath.Join(dir, "apply.sh")
	if err := os.WriteFile(scriptPath, []byte(buildApplyScript(0, target, staged, false)), 0700); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("/bin/sh", scriptPath).CombinedOutput(); err != nil {
		t.Fatalf("apply script failed: %v: %s", err, out)
	}
	if _, err := os.Stat(target); err != nil {
		t.Fatalf("target missing after swap: %v", err)
	}
}

func TestAppBundleForExecutable(t *testing.T) {
	got, err := appBundleForExecutable("/Applications/LiteRedis.app/Contents/MacOS/LiteRedis")
	if err != nil {
		t.Fatal(err)
	}
	if got != "/Applications/LiteRedis.app" {
		t.Fatalf("bundle = %q", got)
	}
	if _, err := appBundleForExecutable("/Users/me/go/bin/LiteRedis"); err == nil {
		t.Fatal("non-bundle executable was accepted")
	}
}
