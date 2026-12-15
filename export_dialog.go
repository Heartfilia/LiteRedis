package main

import (
	"context"
	"strconv"
	"strings"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// Wails v2 on Windows and Linux only offers Yes/No. Never infer consent to
// save a non-restorable file from closing a dialog or selecting the default.
func chooseRestorableExport(ctx context.Context, language, key string, ask func(context.Context, wailsruntime.MessageDialogOptions) (string, error)) (bool, error) {
	// Wails passes the message to GTK as a printf format string on Linux.
	name := strings.ReplaceAll(strconv.Quote(key[:min(len(key), 100)]), "%", `\x25`)
	if len(key) > 100 {
		name += "…"
	}
	title := "JSON 回导检查"
	first := "包含 Key " + name + " 的文件无法直接回导到 LiteRedis。单个 Key 的导入上限为 5 MiB / 1 万项，还需满足格式和文件解析限制。\n\n是否仅导出符合回导要求的 Key？选择“否”可继续选择保留全部或取消。"
	second := "是否保留不符合回导要求的 Key？整个 JSON 文件将无法直接回导到 LiteRedis。选择“否”取消导出。"
	if language == "en" {
		title = "JSON restore check"
		first = "Including key " + name + " would prevent LiteRedis from importing this file. Each key must fit within 5 MiB and 10,000 items, and meet format and file parsing limits.\n\nExport only compatible keys? Choose No for options to keep all or cancel."
		second = "Keep incompatible keys? LiteRedis will not be able to import the resulting JSON file as a whole. Choose No to cancel the export."
	}
	for i, message := range []string{first, second} {
		if err := ctx.Err(); err != nil {
			return false, err
		}
		answer, err := ask(ctx, wailsruntime.MessageDialogOptions{
			Type: wailsruntime.QuestionDialog, Title: title, Message: message,
			Buttons: []string{"Yes", "No"}, DefaultButton: "No", CancelButton: "No",
		})
		if err != nil {
			return false, err
		}
		if answer == "Yes" {
			return i == 0, ctx.Err()
		}
		if answer != "No" {
			break
		}
	}
	return false, context.Canceled
}
