package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func isolatedUpdateHome(t *testing.T) string {
	t.Helper()
	home := filepath.Join(t.TempDir(), "User's home 用户")
	if err := os.Mkdir(home, 0700); err != nil {
		t.Fatal(err)
	}
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	temp := t.TempDir()
	for _, env := range []string{"TMPDIR", "TEMP", "TMP"} {
		t.Setenv(env, temp)
	}
	return home
}

func TestUpdateWorkspaceIsolationAndCleanup(t *testing.T) {
	home := isolatedUpdateHome(t)
	root := filepath.Join(home, ".literedis", "updates")
	// The former download location must never be scanned, even for expired packages.
	legacy, err := os.MkdirTemp(os.TempDir(), updateTempPrefix+"*")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(legacy) })
	old := time.Now().Add(-48 * time.Hour)
	if err := os.WriteFile(filepath.Join(legacy, "SHA256SUMS"), []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(legacy, old, old); err != nil {
		t.Fatal(err)
	}
	cleanupUpdateCache()
	if _, err := os.Stat(filepath.Join(legacy, "SHA256SUMS")); err != nil {
		t.Fatal("cleanup touched a download outside ~/.literedis", err)
	}
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatal("startup created an update cache without downloading")
	}
	active, handle, err := newUpdateWorkspace()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = handle.Close() })
	other, second, err := newUpdateWorkspace()
	if err != nil {
		t.Fatal(err)
	}
	_ = second.Close()
	if active == other || filepath.Dir(active) != root || filepath.Dir(other) != root {
		t.Fatalf("unexpected workspace locations: %s, %s", active, other)
	}
	for _, dir := range []string{active, other} {
		if info, err := os.Stat(dir); err != nil || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
			t.Fatal("workspace is missing or publicly accessible")
		}
		for _, name := range []string{windowsInstaller, windowsPortable, "SHA256SUMS", "LiteRedis-macos-arm64.dmg", "LiteRedis-linux-amd64.tar.gz"} {
			if err := os.WriteFile(filepath.Join(dir, name), []byte("test"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		if err := os.Chtimes(dir, old, old); err != nil {
			t.Fatal(err)
		}
	}
	keep := filepath.Join(home, ".literedis", "keep.txt")
	if err := os.WriteFile(keep, []byte("unrelated"), 0600); err != nil {
		t.Fatal(err)
	}
	cleanupUpdateCache()
	if _, err := os.Stat(other); !os.IsNotExist(err) {
		t.Fatal("abandoned package was not cleaned up")
	}
	if _, err := os.Stat(filepath.Join(active, windowsPortable)); err != nil {
		t.Fatal("another process cleaned a live update", err)
	}
	_ = handle.Close()
	cleanupUpdateCache()
	if _, err := os.Stat(active); !os.IsNotExist(err) {
		t.Fatal("stale package survived lease release")
	}
	if data, err := os.ReadFile(keep); err != nil || string(data) != "unrelated" {
		t.Fatal("removed unrelated home data")
	}
}

func TestUpdateWorkspaceRejectsInvalidHomeAndRedirectedCache(t *testing.T) {
	home := isolatedUpdateHome(t)
	for _, env := range []string{"HOME", "USERPROFILE"} {
		t.Setenv(env, "relative")
	}
	if _, _, err := newUpdateWorkspace(); err == nil {
		t.Fatal("relative home should fail rather than use a fallback")
	}
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	base := filepath.Join(home, ".literedis")
	if err := os.Mkdir(base, 0700); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(base, "updates")); err != nil {
		if runtime.GOOS == "windows" {
			t.Skip("Windows symlink privilege unavailable")
		}
		t.Fatal(err)
	}
	if _, _, err := newUpdateWorkspace(); err == nil {
		t.Fatal("followed a redirected update directory")
	}
	if files, err := os.ReadDir(outside); err != nil || len(files) != 0 {
		t.Fatal("wrote through a symlink")
	}
}
