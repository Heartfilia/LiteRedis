package config

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/synctest"
	"time"
	"unicode/utf8"
)

func useTestDebugLog(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "connection-debug.log")
	oldPath := debugLogPath
	oldMax := debugLogMaxSz
	debugLogPath = path
	debugLogMaxSz = 300 // 小阈值便于触发轮转（每行约 100 字节，可容纳 2-3 行）
	t.Cleanup(func() {
		debugLogPath = oldPath
		debugLogMaxSz = oldMax
	})
	return path
}

func TestAppendDebugLogRotatesWhenOversized(t *testing.T) {
	path := useTestDebugLog(t)

	for i := 0; i < 10; i++ {
		AppendDebugLog("rotate-test line %d with some padding to exceed the tiny threshold", i)
	}

	if _, err := os.Stat(path); err != nil {
		t.Fatalf("current log missing after rotation: %v", err)
	}
	oldData, err := os.ReadFile(path + ".old")
	if err != nil {
		t.Fatalf("rotated log missing: %v", err)
	}
	if !strings.Contains(string(oldData), "rotate-test") {
		t.Fatalf("rotated log missing content: %q", oldData)
	}

	current, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(current), "rotate-test line 9") {
		t.Fatalf("current log missing latest line: %q", current)
	}
}

func TestAppendDebugLogRotatesOverwritesOldBackup(t *testing.T) {
	path := useTestDebugLog(t)
	if err := os.WriteFile(path+".old", []byte("stale backup"), 0600); err != nil {
		t.Fatal(err)
	}

	for i := 0; i < 10; i++ {
		AppendDebugLog("overwrite-test line %d with some padding to exceed the tiny threshold", i)
	}

	oldData, err := os.ReadFile(path + ".old")
	if err != nil {
		t.Fatalf("rotated log missing: %v", err)
	}
	if strings.Contains(string(oldData), "stale backup") {
		t.Fatal("stale .old backup was not overwritten")
	}
	if !strings.Contains(string(oldData), "overwrite-test") {
		t.Fatalf("rotated log missing new content: %q", oldData)
	}
}

func TestAppendDebugLogUsesRestrictedPermissions(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows file ACLs are not represented by os.FileMode")
	}
	path := useTestDebugLog(t)

	AppendDebugLog("perm-test")

	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0600 {
		t.Fatalf("debug log permissions = %o, want 600", got)
	}
}

func TestDebugLogSizeIncludesIncomingRecord(t *testing.T) {
	path := useTestDebugLog(t)
	AppendDebugLog("first %s", strings.Repeat("a", 160))
	AppendDebugLog("second %s", strings.Repeat("b", 160))
	for _, name := range []string{path, path + ".old"} {
		if info, err := os.Stat(name); err != nil || info.Size() > debugLogMaxSz {
			t.Fatalf("rotation did not bound %s: %v, %v", name, info, err)
		}
	}
	AppendDebugLog("long %s", strings.Repeat("测", 500))
	data, err := os.ReadFile(path)
	if err != nil || int64(len(data)) > debugLogMaxSz || !utf8.Valid(data) || !strings.HasSuffix(string(data), "[truncated]\n") {
		t.Fatalf("oversized entry not safely truncated: %d bytes, %v", len(data), err)
	}
}

func TestDebugLogRotationFailureStopsGrowth(t *testing.T) {
	path := useTestDebugLog(t)
	if err := os.Mkdir(path+".old", 0700); err != nil {
		t.Fatal(err)
	}
	writeFixture(t, filepath.Join(path+".old", "keep"), "unrelated")
	writeFixture(t, path, strings.Repeat("a", int(debugLogMaxSz)))
	AppendDebugLog("must not extend the full file")
	if info, err := os.Stat(path); err != nil || info.Size() != debugLogMaxSz {
		t.Fatalf("failed rotation grew the log: %v, %v", info, err)
	}
}

func TestDebugLogCleansMixedRecordsInBothFiles(t *testing.T) {
	path := useTestDebugLog(t)
	now := time.Date(2026, 12, 23, 12, 0, 0, 0, time.UTC)
	// The first record is exactly on the boundary; the second uses UTC+8
	// and is one second too old. A recent mtime must not hide old records.
	boundary := "2026-12-20T12:00:00Z keep boundary\n"
	expired := "2026-12-20T19:59:59+08:00 expired\n  old stack frame\n"
	recent := "2026-12-23T11:59:59Z keep recent\n  new stack frame\n"
	for _, name := range []string{path, path + ".old"} {
		writeFixture(t, name, boundary+expired+recent)
	}
	cleanupDebugLogs(now)
	for _, name := range []string{path, path + ".old"} {
		if data, err := os.ReadFile(name); err != nil || string(data) != boundary+recent {
			t.Fatalf("incorrect retained records: %q, %v", data, err)
		}
	}
}

func TestDebugLogCleanupWhileIdleAndOnShutdown(t *testing.T) {
	path := useTestDebugLog(t)
	synctest.Test(t, func(t *testing.T) {
		now := time.Now()
		writeFixture(t, path+".old", now.Add(-73*time.Hour).Format(time.RFC3339)+" expired\n")
		writeFixture(t, path, now.Add(-71*time.Hour-30*time.Minute).Format(time.RFC3339)+" recent\n")
		stop := StartDebugLogCleanup()
		defer stop()
		synctest.Wait()
		if _, err := os.Stat(path + ".old"); !os.IsNotExist(err) {
			t.Fatal("startup did not remove expired backup")
		}
		if _, err := os.Stat(path); err != nil {
			t.Fatal("recent log removed early", err)
		}
		time.Sleep(time.Hour) // virtual clock; no real wait or additional writes
		synctest.Wait()
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatal("hourly cleanup did not run while idle")
		}
		stop()
		writeFixture(t, path, now.Add(-90*time.Hour).Format(time.RFC3339)+" after stop\n")
		time.Sleep(2 * time.Hour)
		if _, err := os.Stat(path); err != nil {
			t.Fatal("cleanup continued after shutdown", err)
		}
	})
}

func TestDebugLogBoundsLegacyTailAndIgnoresOtherFiles(t *testing.T) {
	path := useTestDebugLog(t)
	now := time.Now()
	latest := now.Format(time.RFC3339) + " last complete record\n"
	writeFixture(t, path, "legacy text with no timestamp\n")
	old := now.Add(-4 * 24 * time.Hour)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	writeFixture(t, path+".old", strings.Repeat("x", 1024*1024)+"\n  partial stack\n"+latest)
	writeFixture(t, path+".exported", "unrelated")
	cleanupDebugLogs(now)
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("expired unformatted file survived")
	}
	if data, err := os.ReadFile(path + ".old"); err != nil || string(data) != latest {
		t.Fatalf("bad legacy tail %q, %v", data, err)
	}
	if data, err := os.ReadFile(path + ".exported"); err != nil || string(data) != "unrelated" {
		t.Fatal("cleanup touched a different file")
	}
}

func TestSharedDebugLogWriters(t *testing.T) {
	const records = 40
	if role := os.Getenv("LITEREDIS_TEST_LOG_WRITER"); role != "" {
		if DebugLogPath() != filepath.Join(os.Getenv("LITEREDIS_TEST_LOG_ROOT"), ".literedis", "logs", "connection-debug.log") {
			t.Fatal("logs not isolated")
		}
		for i := 0; i < records; i++ {
			if i%10 == 0 {
				cleanupDebugLogs(time.Now())
			}
			AppendDebugLog("%s-%02d", role, i)
		}
		return
	}
	root := t.TempDir()
	path := filepath.Join(root, ".literedis", "logs", "connection-debug.log")
	writeFixture(t, path, "2001-01-01T00:00:00Z expired\n")
	var writers []*exec.Cmd
	for _, role := range []string{"installed", "portable"} {
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestSharedDebugLogWriters$")
		cmd.Env = append(os.Environ(), "HOME="+root, "USERPROFILE="+root, "XDG_CONFIG_HOME="+root, "APPDATA="+root,
			"LITEREDIS_TEST_LOG_ROOT="+root, "LITEREDIS_TEST_LOG_WRITER="+role)
		cmd.Stderr = os.Stderr
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		writers = append(writers, cmd)
	}
	for _, cmd := range writers {
		if err := cmd.Wait(); err != nil {
			t.Fatal(err)
		}
	}
	data, err := os.ReadFile(path)
	if err != nil || strings.Contains(string(data), "expired") {
		t.Fatal("shared cleanup failed", err)
	}
	for _, role := range []string{"installed", "portable"} {
		for i := 0; i < records; i++ {
			if strings.Count(string(data), fmt.Sprintf(" %s-%02d\n", role, i)) != 1 {
				t.Fatalf("lost or repeated %s record %d", role, i)
			}
		}
	}
}
