package main

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

func prepareTitleBar() {}

// Wails v2 exposes light/dark switches but no dynamic caption colours. Match
// both process and window class: two editions can have identical titles.
var findMainWindow = windows.NewCallback(func(hwnd windows.HWND, result *windows.HWND) uintptr {
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(hwnd, &pid); err != nil || pid != windows.GetCurrentProcessId() {
		return 1
	}
	var name [256]uint16
	if _, err := windows.GetClassName(hwnd, &name[0], int32(len(name))); err != nil || windows.UTF16ToString(name[:]) != mainWindowClass {
		return 1
	}
	*result = hwnd
	return 0
})

func applyTitleBarPalette(palette captionPalette) {
	// Caption and text COLORREFs require Windows 11. Wails handles light/dark
	// mode (including caption buttons) independently on Windows 10 and later.
	if windows.RtlGetVersion().BuildNumber < 22000 {
		return
	}
	var hwnd windows.HWND
	_ = windows.EnumWindows(findMainWindow, unsafe.Pointer(&hwnd))
	if hwnd == 0 {
		return
	}
	setColor := func(attribute, rgb uint32) {
		color := (rgb&0xff)<<16 | rgb&0xff00 | rgb>>16
		if palette == (captionPalette{}) {
			color = 0xffffffff // DWMWA_COLOR_DEFAULT
		}
		_ = windows.DwmSetWindowAttribute(hwnd, attribute, unsafe.Pointer(&color), 4)
	}
	setColor(windows.DWMWA_CAPTION_COLOR, palette.background)
	setColor(windows.DWMWA_TEXT_COLOR, palette.text)
}
