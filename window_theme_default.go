//go:build !windows && (!linux || !cgo || (!dev && !production))

package main

// On macOS the WebView draws the title under the transparent native title bar.
func prepareTitleBar() {}

func applyTitleBarPalette(captionPalette) {}
