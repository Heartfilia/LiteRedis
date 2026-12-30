package config

import (
	"os"
	"strings"
	"testing"
	"time"
)

func TestOperationHistoryFiltersAndDoesNotStoreSensitivePayload(t *testing.T) {
	path := useTestConfigPath(t)
	if err := AppendOperationRecord(OperationRecord{
		At: time.Date(2026, 12, 30, 10, 0, 0, 0, time.UTC), Kind: "set", ConnID: "conn-a", ConnName: "dev",
		DB: 2, Total: 1, Succeeded: 1, Status: "completed",
	}); err != nil {
		t.Fatal(err)
	}
	if err := AppendOperationRecord(OperationRecord{
		At: time.Date(2026, 12, 30, 11, 0, 0, 0, time.UTC), Kind: "delete", ConnID: "conn-b", ConnName: "prod",
		DB: 5, Total: 3, Succeeded: 1, Skipped: 1, Failed: 1, Status: "partial_success",
	}); err != nil {
		t.Fatal(err)
	}
	page, err := GetOperationRecords(OperationRecordQuery{ConnID: "conn-b", DB: 5, Status: "partial_success", Limit: 10})
	if err != nil || page.Total != 1 || len(page.Records) != 1 || page.Records[0].Kind != "delete" {
		t.Fatalf("page=%+v err=%v", page, err)
	}
	data, err := os.ReadFile(path + ".operations.json")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "password") || strings.Contains(string(data), "secret") || strings.Contains(string(data), "key:") {
		t.Fatalf("operation history contains sensitive data: %s", data)
	}
	if err := ClearOperationRecords(); err != nil {
		t.Fatal(err)
	}
	page, err = GetOperationRecords(OperationRecordQuery{DB: -1})
	if err != nil || page.Total != 0 {
		t.Fatalf("clear page=%+v err=%v", page, err)
	}
}

func TestOperationHistoryIsBounded(t *testing.T) {
	useTestConfigPath(t)
	for i := 0; i < maxOperationHistoryRecords+20; i++ {
		if err := AppendOperationRecord(OperationRecord{Kind: "set", ConnID: "c", Status: "completed", Total: 1}); err != nil {
			t.Fatal(err)
		}
	}
	page, err := GetOperationRecords(OperationRecordQuery{DB: -1, Limit: 200})
	if err != nil || page.Total != maxOperationHistoryRecords || len(page.Records) != 200 {
		t.Fatalf("bounded page=%+v err=%v", page, err)
	}
}
