package config

import (
	"errors"
	"os"
	"time"
)

var errStaleConfig = errors.New("configuration changed or was deleted; reopen before saving")

// Lock a stable sidecar, not the JSON file replaced by AtomicWriteFile. Never
// unlink it: a waiter could still hold the old file open. The OS releases the
// lock even when an instance crashes. Hold it only through the local update.
func beginStoreUpdate() (*ConfigStore, func(), error) {
	storeMu.Lock()
	f, err := os.OpenFile(configPath+".lock", os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		storeMu.Unlock()
		return nil, nil, err
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		locked, err := tryStoreLock(f)
		if locked {
			break
		}
		if err != nil || time.Now().After(deadline) {
			_ = f.Close()
			storeMu.Unlock()
			if err == nil {
				err = errors.New("shared configuration is busy; try again")
			}
			return nil, nil, err
		}
		time.Sleep(10 * time.Millisecond)
	}
	release := func() {
		unlockStoreFile(f)
		_ = f.Close()
		storeMu.Unlock()
	}
	store, err := loadStore()
	if err != nil {
		release()
		return nil, nil, err
	}
	return store, release, nil
}

func readStore() (*ConfigStore, error) {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return nil, err
	}
	release()
	return store, nil
}

// Even on clocks with coarse resolution, consecutive edits need distinct tokens.
func nextUpdatedAt(previous time.Time) time.Time {
	now := time.Now()
	if !now.After(previous) {
		return previous.Add(time.Nanosecond)
	}
	return now
}
