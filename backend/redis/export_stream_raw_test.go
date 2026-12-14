package redis

import (
	"context"
	"strings"
	"testing"
)

func TestExportStreamRejectsDuplicateSourceFields(t *testing.T) {
	ctx := context.Background()
	client := testRedisClient(t)
	if err := client.Do(ctx, "XADD", "s", "1-0", "f", "first", "f", "second").Err(); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadKeyForExport(ctx, client, "s"); err == nil || !strings.Contains(err.Error(), "重复字段") {
		t.Fatalf("duplicate source fields silently exported: %v", err)
	}
}

func TestExportJSONTokenPassRejectsFanOutEarly(t *testing.T) {
	// Deliberately incomplete JSON: the fan-out limit should fire before the
	// parser reaches the malformed suffix or allocates the full typed array.
	data := []byte(`[{"key":"k","type":"list","ttl":-1,"list":[` + strings.Repeat(`"",`, ImportMaxKeyItems+1))
	if _, err := ParseExportJSON(data); err == nil || !strings.Contains(err.Error(), "数组超过") {
		t.Fatalf("no early fan-out rejection: %v", err)
	}
}
