package main

import (
	"context"
	"strconv"

	"LiteRedis/backend/config"
	redisbackend "LiteRedis/backend/redis"
)

func (a *App) LRemoveAtChecked(connID string, db int, key string, index int64, expected string) config.EditResult {
	return a.checkedEditNamed(connID, db, "delete", func(ctx context.Context, clientID string) config.EditResult {
		client, release, err := a.manager.NewOperationClientForDB(clientID, db)
		if err != nil {
			return config.EditResult{Code: "rejected", Message: err.Error()}
		}
		defer release()
		defer redisbackend.InvalidateListChunks(clientID+"|"+strconv.Itoa(db), key)
		return redisbackend.LRemoveAtChecked(ctx, client, key, index, expected)
	})
}
