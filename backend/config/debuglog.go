package config

import (
	"bytes"
	"fmt"
	"os"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	debugLogRetention = 72 * time.Hour
	debugLogInterval  = time.Hour
)

var (
	debugLogPath  string
	debugLogMu    sync.Mutex
	debugLogMaxSz int64 = 5 << 20 // per file, including timestamps and newlines
)

func DebugLogPath() string {
	if debugLogPath != "" {
		return debugLogPath
	}
	path, err := storageFile("connection-debug.log")
	if err != nil {
		return ""
	}
	return path
}

// Use a separate stable lock across installed and portable processes. Logging
// is best effort and should never wait for the configuration lock or a busy peer.
func withDebugLogLock(fn func(string)) {
	debugLogMu.Lock()
	defer debugLogMu.Unlock()
	path := DebugLogPath()
	if path == "" {
		return
	}
	unlock, err := lockSidecar(path+".lock", 50*time.Millisecond)
	if err != nil {
		return
	}
	defer unlock()
	fn(path)
}

func AppendDebugLog(format string, args ...any) {
	message := fmt.Sprintf(format, args...)
	withDebugLogLock(func(path string) {
		now := time.Now()
		prefix := now.Format(time.RFC3339) + " "
		limit := int(debugLogMaxSz) - len(prefix) - 1
		if len(message) > limit {
			const suffix = " [truncated]"
			end := limit - len(suffix)
			if end < 0 {
				return
			}
			for end > 0 && !utf8.RuneStart(message[end]) {
				end--
			}
			message = message[:end] + suffix
		}
		line := prefix + message + "\n"
		info, err := os.Lstat(path)
		if err == nil {
			if !info.Mode().IsRegular() {
				return
			}
			if info.Size() > debugLogMaxSz {
				// An older build could leave an oversized file. Bound it before
				// rotating, even if the startup cleanup has not run yet.
				if err := pruneDebugLog(path, now.Add(-debugLogRetention)); err != nil {
					return
				}
				info, err = os.Lstat(path)
			}
		}
		if err != nil && !os.IsNotExist(err) {
			return
		}
		if info != nil && info.Size()+int64(len(line)) > debugLogMaxSz {
			if _, err := regularFileExists(path + ".old"); err != nil || os.Rename(path, path+".old") != nil {
				return // Never keep growing the active log after a failed rotation.
			}
		}
		file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
		if err != nil {
			return
		}
		defer file.Close()
		_, _ = file.WriteString(line)
	})
}

// StartDebugLogCleanup also runs when the app stays open without any writes.
// Wait for an in-flight rewrite on shutdown so it cannot leave a partial log.
func StartDebugLogCleanup() func() {
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(debugLogInterval)
		defer ticker.Stop()
		for {
			cleanupDebugLogs(time.Now())
			select {
			case <-stop:
				return
			case <-ticker.C:
			}
		}
	}()
	return sync.OnceFunc(func() { close(stop); <-done })
}

func cleanupDebugLogs(now time.Time) {
	withDebugLogLock(func(path string) {
		cutoff := now.Add(-debugLogRetention)
		_ = pruneDebugLog(path+".old", cutoff)
		_ = pruneDebugLog(path, cutoff)
	})
}

// Only read the bounded tail of legacy logs. Each RFC3339 header starts a
// record; stack traces and other continuation lines follow their parent.
func pruneDebugLog(path string, cutoff time.Time) error {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil || !info.Mode().IsRegular() {
		return err
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	offset := max(int64(0), info.Size()-debugLogMaxSz-1)
	data := make([]byte, info.Size()-offset)
	_, err = file.ReadAt(data, offset)
	_ = file.Close() // Windows needs the reader closed before replacing the file.
	if err != nil {
		return err
	}
	keep := !info.ModTime().Before(cutoff)
	if info.Size() > debugLogMaxSz {
		_, data, _ = bytes.Cut(data, []byte{'\n'})
		keep = false // skip the remainder of a record cut by the size limit
	}
	retained := data[:0]
	for line := range bytes.Lines(data) {
		if stamp, _, ok := bytes.Cut(line, []byte{' '}); ok && len(stamp) >= 20 && len(stamp) <= 35 {
			if ts, err := time.Parse(time.RFC3339, string(stamp)); err == nil {
				keep = !ts.Before(cutoff)
			}
		}
		if keep {
			retained = append(retained, line...)
		}
	}
	if len(retained) == 0 {
		return os.Remove(path)
	}
	if int64(len(retained)) == info.Size() {
		return nil
	}
	return AtomicWriteFile(path, retained, 0600)
}
