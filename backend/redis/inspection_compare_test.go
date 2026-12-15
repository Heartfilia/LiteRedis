package redis

import (
	"errors"
	"fmt"
	"io"
	"reflect"
	"testing"

	"github.com/redis/go-redis/v9"
)

type metricDenied struct{}

func (metricDenied) Error() string { return "NOPERM MEMORY" }
func (metricDenied) RedisError()   {}

func TestInspectMemoryDeniedDoesNotHideTransportFailure(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	if err := client.Set(ctx, "k", "abc", 0).Err(); err != nil {
		t.Fatal(err)
	}
	var later error
	client.AddHook(exportCommandHook{beforePipeline: func(cmds []redis.Cmder) error {
		if cmds[0].Name() != "memory" {
			return nil
		}
		cmds[0].SetErr(metricDenied{})
		cmds[1].(*redis.IntCmd).SetVal(3)
		cmds[1].SetErr(later)
		return metricDenied{}
	}})
	rows, err := InspectLoadedKeys(ctx, client, []string{"k"})
	if err != nil || len(rows) != 1 || rows[0].Count != 3 || rows[0].Bytes != -1 {
		t.Fatalf("partial metrics: %+v %v", rows, err)
	}
	later = io.ErrUnexpectedEOF
	if rows, err := InspectLoadedKeys(ctx, client, []string{"k"}); !errors.Is(err, later) || rows != nil {
		t.Fatalf("hidden error: %+v %v", rows, err)
	}
}

func TestCompareStreamFieldIdentityAndBudget(t *testing.T) {
	ctx, client := t.Context(), testRedisClient(t)
	add := func(key string, values []string) {
		t.Helper()
		if err := client.XAdd(ctx, &redis.XAddArgs{Stream: key, ID: "1-0", Values: values}).Err(); err != nil {
			t.Fatal(err)
		}
	}
	add("ok", []string{"z", "2", "a", "1"})
	result, err := ReadCompareSnapshot(ctx, client, "ok")
	if err != nil || result.State != "ok" || !reflect.DeepEqual(result.Rows, [][]string{{"1-0 / a", "1"}, {"1-0 / z", "2"}}) {
		t.Fatalf("stream: %+v %v", result, err)
	}
	add("duplicate", []string{"a", "first", "a", "second"})
	values := make([]string, 0, 2*compareMaxItems)
	for i := 0; i < compareMaxItems; i++ {
		values = append(values, fmt.Sprint(i), "v")
	}
	add("large", values) // one message plus 5,000 fields
	for _, key := range []string{"duplicate", "large"} {
		if result, err := ReadCompareSnapshot(ctx, client, key); err != nil || result.State == "ok" || len(result.Rows) != 0 {
			t.Fatalf("%s: %s %d rows %v", key, result.State, len(result.Rows), err)
		}
	}
}
