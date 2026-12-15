package main

import (
	"context"
	"errors"
	"strings"
	"testing"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

func TestChooseRestorableExport(t *testing.T) {
	for _, tc := range []struct {
		answers []string
		filter  bool
		cancel  bool
	}{
		{[]string{"Yes"}, true, false},
		{[]string{"No", "Yes"}, false, false},
		{[]string{"No", "No"}, false, true},
		{[]string{"Cancel"}, false, true},
	} {
		questions := 0
		filter, err := chooseRestorableExport(context.Background(), "en", "%s\x00\n", func(_ context.Context, opts wailsruntime.MessageDialogOptions) (string, error) {
			if opts.DefaultButton != "No" || strings.ContainsAny(opts.Message, "%\x00") || questions >= len(tc.answers) {
				t.Fatalf("unexpected question: %+v", opts)
			}
			questions++
			return tc.answers[questions-1], nil
		})
		if questions != len(tc.answers) || filter != tc.filter || errors.Is(err, context.Canceled) != tc.cancel || (!tc.cancel && err != nil) {
			t.Fatalf("answers=%v: filter=%v err=%v", tc.answers, filter, err)
		}
	}
}

func TestOperationReportsShortTTLSkips(t *testing.T) {
	run, err := NewApp().beginOperation("copy", "src", 0, "dst", 0, 2)
	if err != nil {
		t.Fatal(err)
	}
	result := run.batch([]string{"short", "existing"}, func(key string) (bool, error, bool) {
		return false, nil, key == "existing"
	})
	if run.snapshot().Skipped != 2 || result.Affected != 0 || result.Failed != 0 || !strings.Contains(result.Message, "其中 1 个 Key") {
		t.Fatalf("unexpected transfer result: %+v", result)
	}
}
