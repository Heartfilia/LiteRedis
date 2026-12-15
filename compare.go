package main

import (
	"context"
	"errors"
	"strings"
	"time"

	redisbackend "LiteRedis/backend/redis"
)

// ReadKeyForCompare always addresses the requested DB, not the workspace's
// current selection. The two sides of a comparison never share a SELECT.
func (a *App) ReadKeyForCompare(connID string, db int, key string) (redisbackend.CompareSnapshot, error) {
	if a.manager == nil || strings.TrimSpace(connID) == "" || db < 0 || db > 4095 || key == "" {
		return redisbackend.CompareSnapshot{}, errors.New("invalid key comparison parameters")
	}
	parent := a.ctx
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return redisbackend.CompareSnapshot{}, err
	}
	client, _, release, err := a.manager.NewReadClientForDB(connID, db)
	if err != nil {
		return redisbackend.CompareSnapshot{}, err
	}
	defer release()
	return redisbackend.ReadCompareSnapshot(ctx, client, key)
}
