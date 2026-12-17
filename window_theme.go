package main

const mainWindowClass = "LiteRedisMainWindow"

// Native captions sit outside the WebView. Match --surface-base and --app-text
// after the eye-care overlay / terminal filter, which only affect the WebView.
type captionPalette struct {
	background uint32 // 0xRRGGBB
	text       uint32
}

func (a *App) SetTitleBarTheme(theme string) {
	var palette captionPalette
	switch theme {
	case "light":
		palette = captionPalette{0xf5f7fa, 0x0f172a}
	case "dark":
		palette = captionPalette{0x172131, 0xe2e8f0}
	case "green":
		palette = captionPalette{0xdcebbd, 0x29381f}
	case "geek":
		palette = captionPalette{0x002514, 0xe3f6ec}
	case "system": // Leave contrast and text colours to the desktop.
	default:
		return
	}
	applyTitleBarPalette(palette)
}
