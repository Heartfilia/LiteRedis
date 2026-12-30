package main

import (
	"context"
	"time"

	"LiteRedis/backend/config"
	redisbackend "LiteRedis/backend/redis"
)

func (a *App) SetStringChecked(connID string, db int, key, value, token string) config.EditResult {
	return a.checkedEditNamed(connID, db, "set", func(ctx context.Context, clientID string) config.EditResult {
		client, release, err := a.manager.NewOperationClientForDB(clientID, db)
		if err != nil {
			return config.EditResult{Code: "rejected", Message: err.Error()}
		}
		defer release()
		return redisbackend.SetStringChecked(ctx, client, key, value, token)
	})
}

func (a *App) HSetChecked(connID string, db int, key, field, value, expected string, existed bool) config.EditResult {
	return a.checkedEditNamed(connID, db, "set", func(ctx context.Context, clientID string) config.EditResult {
		client, release, err := a.manager.NewOperationClientForDB(clientID, db)
		if err != nil {
			return config.EditResult{Code: "rejected", Message: err.Error()}
		}
		defer release()
		return redisbackend.HSetChecked(ctx, client, key, field, value, expected, existed)
	})
}

func (a *App) checkedEdit(connID string, db int, run func(context.Context, string) config.EditResult) config.EditResult {
	return a.checkedEditNamed(connID, db, "write", run)
}

func (a *App) checkedEditNamed(connID string, db int, kind string, run func(context.Context, string) config.EditResult) config.EditResult {
	if db < 0 {
		result := config.EditResult{Code: "invalid", Message: "Invalid database"}
		a.recordEditOperation(kind, connID, db, result)
		return result
	}
	if err := a.ensureWritable(connID); err != nil {
		result := config.EditResult{Code: "rejected", Message: err.Error()}
		a.recordEditOperation(kind, connID, db, result)
		return result
	}
	parent := a.ctx
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithTimeout(parent, 30*time.Second)
	defer cancel()
	result := run(ctx, connID)
	a.recordEditOperation(kind, connID, db, result)
	return result
}
