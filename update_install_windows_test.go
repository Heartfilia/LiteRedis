package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func TestWindowsInstallIdentity(t *testing.T) {
	const dir = `C:\Program Files\My Apps\LiteRedis`
	const exe = dir + `\LiteRedis.exe`
	for _, tc := range []struct {
		current, location, icon string
		installed               bool
	}{
		{exe, dir, "", true},
		{exe, "", exe, true},
		{exe, "", `"` + exe + `",0`, true},
		{exe, `c:\program files\my apps\literedis\`, "", true},
		{`D:\Portable\LiteRedis.exe`, dir, exe, false},
		{`D:\Portable\LiteRedis.exe`, "", exe, false},
		{exe, "", "", false},
	} {
		if got := matchesInstalledExe(tc.current, tc.location, tc.icon); got != tc.installed {
			t.Errorf("%+v: installed=%t", tc, got)
		}
	}
}

// Run the actual helper with a short-lived parent and a harmless stand-in for
// the updated app. No Redis, installed application or registry writes required.
func TestWindowsPortableUpdate(t *testing.T) {
	if os.Getenv("LR_TEST_PARENT") == "1" {
		target, download := os.Getenv("LR_TEST_TARGET"), os.Getenv("LR_TEST_DOWNLOAD")
		lease, err := openUpdateLease(filepath.Join(filepath.Dir(download), updateLeaseName), true)
		if err != nil {
			t.Fatal(err)
		}
		defer lease.Close()
		data, err := os.ReadFile(download)
		if err != nil {
			t.Fatal(err)
		}
		old, err := os.ReadFile(target)
		if err != nil {
			t.Fatal(err)
		}
		if err := startWindowsUpdate(target, download, fmt.Sprintf("%x", sha256.Sum256(data)), false, os.Stderr); err != nil {
			t.Fatal(err)
		}
		_ = lease.Close()
		if f, err := openUpdateLease(lease.Name(), false); err == nil {
			_ = f.Close()
			t.Fatal("helper did not protect the download during a deferred restart")
		}
		if got, err := os.ReadFile(target); err != nil || !bytes.Equal(got, old) {
			t.Fatal("replaced portable application before exit")
		}
		if os.Getenv("LR_TEST_TAMPER") == "1" {
			if err := os.WriteFile(download, []byte("changed after verification"), 0600); err != nil {
				t.Fatal(err)
			}
		}
		return
	}
	root := t.TempDir()
	src := filepath.Join(root, "fixture.go")
	if err := os.WriteFile(src, []byte(`package main
import "os"
func main() { os.WriteFile("reopened.txt", []byte("ok"), 0600) }
`), 0600); err != nil {
		t.Fatal(err)
	}
	fixture := filepath.Join(root, "fixture.exe")
	if out, err := exec.Command("go", "build", "-o", fixture, src).CombinedOutput(); err != nil {
		t.Fatalf("build test application: %v: %s", err, out)
	}
	app, err := os.ReadFile(fixture)
	if err != nil {
		t.Fatal(err)
	}
	t.Run("replace", func(t *testing.T) { testPortableHandoff(t, app, false) })
	t.Run("reject changed package", func(t *testing.T) { testPortableHandoff(t, app, true) })
}

func testPortableHandoff(t *testing.T, app []byte, tamper bool) {
	root := t.TempDir()
	target := filepath.Join(root, "Portable user's copy.exe")
	t.Setenv("USERPROFILE", t.TempDir())
	cache, err := updateCacheDir(true)
	if err != nil {
		t.Fatal(err)
	}
	dir, err := os.MkdirTemp(cache, updateTempPrefix+"*")
	if err != nil {
		t.Fatal(err)
	}
	download := filepath.Join(dir, windowsPortable)
	if err := os.WriteFile(filepath.Join(dir, "SHA256SUMS"), []byte("test"), 0600); err != nil {
		t.Fatal(err)
	}
	old := []byte("original")
	mode := "0"
	if tamper {
		old, mode = app, "1" // A failed update must reopen the existing executable.
	}
	if err := os.WriteFile(target, old, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(download, app, 0600); err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestWindowsPortableUpdate$")
	cmd.Env = append(os.Environ(), "LR_TEST_PARENT=1", "LR_TEST_TARGET="+target, "LR_TEST_DOWNLOAD="+download, "LR_TEST_TAMPER="+mode)
	// PowerShell inherits stderr from the short-lived parent. Bound the wait for EOF.
	cmd.WaitDelay = 25 * time.Second
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("launch update helper: %v: %s", err, out)
	}
	if bytes.Contains(out, []byte("Package checksum mismatch.")) != tamper {
		t.Fatalf("unexpected checksum result (tamper=%t): %s", tamper, out)
	}
	if got, err := os.ReadFile(target); err != nil || !bytes.Equal(got, app) {
		t.Fatalf("incorrect portable executable (read error: %v): %s", err, out)
	}
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); {
		if data, err := os.ReadFile(filepath.Join(root, "reopened.txt")); err == nil && string(data) == "ok" {
			if _, err := os.Stat(dir); !os.IsNotExist(err) {
				t.Fatalf("temporary update package not cleaned up (stat error: %v): %s", err, out)
			}
			if files, err := os.ReadDir(root); err != nil || len(files) != 2 {
				t.Fatalf("unexpected backup or stage beside portable executable: %v, %v", files, err)
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("portable update did not relaunch in the original directory: %s", out)
}
