package main

import (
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
		data, err := os.ReadFile(download)
		if err != nil {
			t.Fatal(err)
		}
		if err := startWindowsUpdate(target, download, fmt.Sprintf("%x", sha256.Sum256(data)), false); err != nil {
			t.Fatal(err)
		}
		if old, err := os.ReadFile(target); err != nil || string(old) != "original" {
			t.Fatal("replaced portable application before exit")
		}
		return
	}
	root := t.TempDir()
	target := filepath.Join(root, "Portable user's copy.exe")
	if err := os.WriteFile(target, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	src := filepath.Join(root, "fixture.go")
	if err := os.WriteFile(src, []byte(`package main
import "os"
func main() { os.WriteFile("reopened.txt", []byte("ok"), 0600) }
`), 0600); err != nil {
		t.Fatal(err)
	}
	download := filepath.Join(t.TempDir(), windowsPortable)
	if out, err := exec.Command("go", "build", "-o", download, src).CombinedOutput(); err != nil {
		t.Fatalf("build test application: %v: %s", err, out)
	}
	cmd := exec.Command(os.Args[0], "-test.run=^TestWindowsPortableUpdate$")
	cmd.Env = append(os.Environ(), "LR_TEST_PARENT=1", "LR_TEST_TARGET="+target, "LR_TEST_DOWNLOAD="+download)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("launch update helper: %v: %s", err, out)
	}
	for deadline := time.Now().Add(25 * time.Second); time.Now().Before(deadline); {
		if data, err := os.ReadFile(filepath.Join(root, "reopened.txt")); err == nil && string(data) == "ok" {
			if _, err := os.Stat(download); !os.IsNotExist(err) {
				t.Fatal("temporary update package not cleaned up")
			}
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("portable update did not relaunch in the original directory")
}
