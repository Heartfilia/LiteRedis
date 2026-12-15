package main

import (
	"context"
	"errors"
	"time"

	redisbackend "LiteRedis/backend/redis"
)

func (a *App) InspectLoadedKeys(connID string, db int, keys []string) ([]redisbackend.KeyInspection, error) {
	if db < 0 || db > 4095 {
		return nil, errors.New("invalid DB index")
	}
	client, _, release, err := a.manager.NewReadClientForDB(connID, db)
	if err != nil {
		return nil, err
	}
	defer release()
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	return redisbackend.InspectLoadedKeys(ctx, client, keys)
}
