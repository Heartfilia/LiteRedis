package main

import (
	"time"

	"LiteRedis/backend/config"
	redisbackend "LiteRedis/backend/redis"
)

func operationStatus(success bool, code string) string {
	if success {
		return "completed"
	}
	if code == "outcome_unknown" || code == "partial_possible" {
		return "outcome_unknown"
	}
	return "failed"
}

func batchOperationStatus(result config.BatchKeyResult, succeeded, skipped, failed int) string {
	if result.Code == "outcome_unknown" || result.Code == "partial_possible" {
		return "outcome_unknown"
	}
	if succeeded > 0 && (failed > 0 || skipped > 0) {
		return "partial_success"
	}
	if result.Success && failed == 0 && skipped == 0 {
		return "completed"
	}
	if succeeded == 0 && failed == 0 && skipped > 0 {
		return "skipped"
	}
	return "failed"
}

func (a *App) recordOperation(record config.OperationRecord) {
	if !a.operationHistoryEnabled {
		return
	}
	if record.At.IsZero() {
		record.At = time.Now()
	}
	// Recording is best effort. A read-only audit feature must never turn a
	// completed Redis write into a reported failure.
	_ = config.AppendOperationRecord(record)
}

func (a *App) operationTarget(connID string, db int) (name string, actualDB int) {
	actualDB = db
	if cfg, current, err := a.manager.GetConnectionState(connID); err == nil {
		name = cfg.Name
		if db < 0 {
			actualDB = current
		}
	}
	return name, actualDB
}

func (a *App) recordSimpleOperation(kind, connID string, result config.OperationResult) {
	name, db := a.operationTarget(connID, -1)
	a.recordOperation(config.OperationRecord{
		Kind: kind, ConnID: connID, ConnName: name, DB: db, Total: 1,
		Succeeded: boolInt(result.Success), Failed: boolInt(!result.Success),
		Status: operationStatus(result.Success, result.Code), Code: result.Code,
	})
}

func (a *App) recordEditOperation(kind, connID string, db int, result config.EditResult) {
	name, actualDB := a.operationTarget(connID, db)
	a.recordOperation(config.OperationRecord{
		Kind: kind, ConnID: connID, ConnName: name, DB: actualDB, Total: 1,
		Succeeded: boolInt(result.Success), Failed: boolInt(!result.Success),
		Status: operationStatus(result.Success, result.Code), Code: result.Code,
	})
}

func boolInt(value bool) int {
	if value {
		return 1
	}
	return 0
}

func batchCounts(result config.BatchKeyResult, total int) (int, int, int) {
	if len(result.Outcomes) > 0 {
		succeeded, skipped, failed := 0, 0, 0
		for _, outcome := range result.Outcomes {
			switch outcome.Status {
			case "success":
				succeeded++
			case "skipped", "unexecuted":
				skipped++
			case "failed", "unknown":
				failed++
			default:
				skipped++
			}
		}
		if remaining := total - succeeded - skipped - failed; remaining > 0 {
			skipped += remaining
		}
		return succeeded, skipped, failed
	}
	succeeded := result.Affected
	failed := result.Failed
	skipped := 0
	if succeeded > total {
		succeeded = total
	}
	if failed > total-succeeded {
		failed = total - succeeded
	}
	if skipped > total-succeeded-failed {
		skipped = total - succeeded - failed
	}
	return succeeded, skipped, failed
}

func (a *App) recordBatchOperation(kind, connID string, db int, targetConnID string, targetDB, total int, result config.BatchKeyResult) {
	succeeded, skipped, failed := batchCounts(result, total)
	name, actualDB := a.operationTarget(connID, db)
	targetName := ""
	if targetConnID != "" {
		targetName, targetDB = a.operationTarget(targetConnID, targetDB)
	}
	a.recordOperation(config.OperationRecord{
		Kind: kind, ConnID: connID, ConnName: name, DB: actualDB,
		TargetConnID: targetConnID, TargetConnName: targetName, TargetDB: targetDB,
		Total: total, Succeeded: succeeded, Skipped: skipped, Failed: failed,
		Status: batchOperationStatus(result, succeeded, skipped, failed), Code: result.Code,
	})
}

func (a *App) recordTaskOperation(task OperationTask) {
	status := task.State
	if task.State != "outcome_unknown" && task.Succeeded > 0 &&
		(task.Failed > 0 || task.Skipped > 0 || task.State == "failed" || task.State == "cancelled") {
		status = "partial_success"
	}
	name, db := a.operationTarget(task.ConnID, task.DB)
	targetName := ""
	if task.TargetConnID != "" {
		targetName, _ = a.operationTarget(task.TargetConnID, task.TargetDB)
	}
	a.recordOperation(config.OperationRecord{
		ID: task.ID, Kind: task.Kind, ConnID: task.ConnID, ConnName: name, DB: db,
		TargetConnID: task.TargetConnID, TargetConnName: targetName, TargetDB: task.TargetDB,
		Total: task.Total, Succeeded: task.Succeeded, Skipped: task.Skipped, Failed: task.Failed,
		Status: status, Code: taskOperationCode(task),
	})
}

func (a *App) recordConsoleOperation(connID, command string, result config.RedisConsoleResult) {
	if redisbackend.IsReadOnlyCommandAllowed(command) || redisbackend.IsSessionCommand(command) {
		return
	}
	name, db := a.operationTarget(connID, -1)
	a.recordOperation(config.OperationRecord{
		Kind: "console", ConnID: connID, ConnName: name, DB: db, Total: 1,
		Succeeded: boolInt(result.Success), Failed: boolInt(!result.Success),
		Status: operationStatus(result.Success, result.Code), Code: result.Code,
	})
}

func (a *App) recordPublishOperation(connID, code string) {
	name, db := a.operationTarget(connID, -1)
	success := code == ""
	a.recordOperation(config.OperationRecord{
		Kind: "publish", ConnID: connID, ConnName: name, DB: db, Total: 1,
		Succeeded: boolInt(success), Failed: boolInt(!success),
		Status: operationStatus(success, code), Code: code,
	})
}

func taskOperationCode(task OperationTask) string {
	if task.State == "outcome_unknown" || task.Message == "outcome_unknown" {
		return "outcome_unknown"
	}
	if task.Failed > 0 {
		return "failed"
	}
	if task.State == "cancelled" {
		return "cancelled"
	}
	return ""
}
