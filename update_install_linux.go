//go:build linux

package main

import (
	"os"
	"path/filepath"
	"strings"
)

func installDownloadedUpdate(assetPath string, asset ReleaseAsset, _ []byte) (string, bool, error) {
	execPath, err := os.Executable()
	if err != nil {
		return "", false, err
	}
	if resolved, err := filepath.EvalSymlinks(execPath); err == nil {
		execPath = resolved
	}

	// A rename within the target filesystem replaces the old binary in one
	// step, even when the user's home is on a different mount.
	stage, err := os.CreateTemp(filepath.Dir(execPath), ".literedis-stage-*")
	if err != nil {
		return "", false, err
	}
	stagePath := stage.Name()
	handedOff := false
	defer func() {
		if !handedOff {
			_ = os.Remove(stagePath)
		}
	}()
	if err := stage.Close(); err != nil {
		return "", false, err
	}
	if strings.HasSuffix(strings.ToLower(asset.Name), ".tar.gz") {
		if err := extractTarGzBinary(assetPath, filepath.Base(execPath), stagePath); err != nil {
			return "", false, err
		}
	} else if err := copyFile(assetPath, stagePath); err != nil {
		return "", false, err
	}
	if err := os.Chmod(stagePath, 0755); err != nil {
		return "", false, err
	}
	if err := runDetachedShell(buildBinaryApplyScript(os.Getpid(), execPath, stagePath)); err != nil {
		return "", false, err
	}
	handedOff = true
	return "更新已就绪，应用正在重启", true, nil
}
