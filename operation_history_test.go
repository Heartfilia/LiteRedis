package main

import (
	"testing"

	"LiteRedis/backend/config"
)

func TestOperationHistoryStatusAndBatchCounts(t *testing.T) {
	if got := operationStatus(false, "outcome_unknown"); got != "outcome_unknown" {
		t.Fatalf("unknown status = %q", got)
	}
	if got := operationStatus(false, "permission_denied"); got != "failed" {
		t.Fatalf("failed status = %q", got)
	}
	result := config.BatchKeyResult{
		Affected: 1, Failed: 1,
		Outcomes: []config.BatchKeyOutcome{
			{Status: "success"}, {Status: "skipped"}, {Status: "failed"}, {Status: "unexecuted"},
		},
	}
	succeeded, skipped, failed := batchCounts(result, 4)
	if succeeded != 1 || skipped != 2 || failed != 1 {
		t.Fatalf("counts = %d/%d/%d", succeeded, skipped, failed)
	}
	if got := batchOperationStatus(result, succeeded, skipped, failed); got != "partial_success" {
		t.Fatalf("batch status = %q", got)
	}
}
