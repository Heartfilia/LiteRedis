package main

import (
	"context"
	"sync"
	"time"

	"LiteRedis/backend/config"
	redisbackend "LiteRedis/backend/redis"
)

// Retain only counters and scope between calls, never search text, key names
// or values. Inactive searches hold no Redis connections or timers.
type valueSearchSlot struct {
	mu     sync.Mutex
	id     string
	cancel context.CancelFunc
	run    *valueSearchRun
}

type valueSearchScope struct {
	connID, version, environment string
	db, total                    int
}

type valueSearchRun struct {
	scope  valueSearchScope
	offset int
	read   int64
	delay  time.Duration
	next   time.Time
}

func searchDelay(base, previous, elapsed time.Duration) time.Duration {
	switch {
	case elapsed >= time.Second:
		return min(2*time.Second, max(previous*2, base*4))
	case elapsed >= 300*time.Millisecond:
		return min(2*time.Second, previous*2)
	case elapsed < 150*time.Millisecond:
		return max(base, previous/2)
	default:
		return previous
	}
}

func (s *valueSearchSlot) stop(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if id == "" || id == s.id {
		s.run = nil
		if s.cancel != nil {
			s.cancel()
		}
	}
}

func (a *App) CancelValueSearch(id string) {
	if id != "" {
		a.valueSearch.stop(id)
	}
}

func (a *App) SearchLoadedValues(connID string, db int, updatedAt string, request redisbackend.ValueSearchRequest) redisbackend.ValueSearchResult {
	invalid := redisbackend.ValueSearchResult{Code: "invalid"}
	changed := redisbackend.ValueSearchResult{Code: "target_changed"}
	if a.manager == nil || a.ctx == nil || db < 0 || db > 4095 || !request.Valid() {
		return invalid
	}
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil {
		return changed
	}
	before, cfg, current, err := a.manager.GetClientState(connID)
	if err != nil || current != db || !cfg.UpdatedAt.Equal(version) || cfg.Environment != request.Environment {
		return changed
	}
	limits := redisbackend.ValueLimits(cfg.Environment)
	if request.Total <= 0 || request.Total > limits.Keys || request.Offset < 0 || request.Offset > request.Total-len(request.Keys) {
		return invalid
	}
	if cfg.Environment == "production" && !request.Confirmed {
		return redisbackend.ValueSearchResult{Code: "confirmation_required"}
	}
	scope := valueSearchScope{connID, updatedAt, cfg.Environment, db, request.Total}
	slot := &a.valueSearch
	slot.mu.Lock()
	if slot.cancel != nil {
		slot.mu.Unlock()
		return redisbackend.ValueSearchResult{Code: "busy"}
	}
	if request.Offset == 0 && request.ID != slot.id {
		slot.run = &valueSearchRun{scope: scope, delay: limits.Interval}
	} else if slot.run == nil || slot.id != request.ID || slot.run.scope != scope || slot.run.offset != request.Offset {
		slot.mu.Unlock()
		return invalid
	}
	run := slot.run
	wait := max(0, time.Until(run.next))
	ctx, cancel := context.WithTimeout(a.ctx, wait+10*time.Second)
	slot.id, slot.cancel = request.ID, cancel
	slot.mu.Unlock()
	defer func() {
		cancel()
		slot.mu.Lock()
		slot.cancel = nil
		if run.offset == request.Offset || run.offset == scope.total || run.read >= limits.Bytes {
			slot.run = nil
		}
		slot.mu.Unlock()
	}()
	if wait > 0 {
		timer := time.NewTimer(wait)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return redisbackend.ValueSearchResult{Code: "stopped", ReadBytes: run.read}
		case <-timer.C:
		}
	}
	// Use a private pool pinned to the requested DB, also on Cluster. Read-only
	// profiles are allowed. Discard results if the session or profile changed.
	client, release, err := a.manager.NewOperationClientForDB(connID, db)
	if err != nil {
		return changed
	}
	defer release()
	stillCurrent := func() bool {
		saved, err := config.GetConnection(connID)
		if err != nil || saved == nil || saved.Environment != scope.environment || !saved.UpdatedAt.Equal(version) || !a.manager.MatchesSavedProfile(*saved) {
			return false
		}
		live, profile, selected, err := a.manager.GetClientState(connID)
		return err == nil && live == before && selected == db && profile.Environment == scope.environment && profile.UpdatedAt.Equal(version)
	}
	if !stillCurrent() {
		return changed
	}
	meter := redisbackend.NewSearchMeter(ctx, client, limits.Bytes-run.read)
	started := time.Now()
	result := redisbackend.SearchLoadedValues(ctx, client, request)
	elapsed := time.Since(started)
	used, failure := meter.Stats()
	run.read += used
	result.ReadBytes = run.read
	if !stillCurrent() {
		return changed
	}
	// A broken response cannot be counted as a miss. Keep only the preceding
	// complete batches; their results have already been sent to the WebView.
	switch {
	case ctx.Err() == context.Canceled:
		result.Code = "stopped"
	case run.read >= limits.Bytes && (failure != "" || result.Code != ""):
		result.Code = "budget"
	case ctx.Err() == context.DeadlineExceeded:
		result.Code = "timeout"
	case failure != "":
		result.Code = failure
	}
	if result.Code != "" {
		result.Rows = nil
		return result
	}
	run.offset += len(request.Keys)
	run.delay = searchDelay(limits.Interval, run.delay, elapsed)
	run.next = time.Now().Add(run.delay)
	result.DelayMS = run.delay.Milliseconds()
	if run.read >= limits.Bytes && run.offset < scope.total {
		result.Code = "budget"
	}
	return result
}
