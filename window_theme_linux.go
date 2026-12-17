//go:build linux && cgo && (dev || production)

package main

/*
#cgo pkg-config: gtk+-3.0
#include <gtk/gtk.h>

// Wails invokes Go bindings off the GTK thread. Apply only to our main window;
// native file dialogs and desktop-owned decorations keep their own styling.
static gboolean updateCaption(gpointer data) {
	static GtkCssProvider *provider;
	GdkScreen *screen = gdk_screen_get_default();
	if (!screen) return G_SOURCE_REMOVE;
	if (!provider) {
		provider = gtk_css_provider_new();
		gtk_style_context_add_provider_for_screen(screen, GTK_STYLE_PROVIDER(provider), GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
	}
	GList *windows = gtk_window_list_toplevels();
	for (GList *l = windows; l; l = l->next) {
		GtkWindow *window = GTK_WINDOW(l->data);
		if (!GTK_IS_DIALOG(window) && g_strcmp0(gtk_window_get_title(window), "LiteRedis") == 0) {
			gtk_style_context_add_class(gtk_widget_get_style_context(GTK_WIDGET(window)), "literedis-main");
		}
	}
	g_list_free(windows);
	gtk_css_provider_load_from_data(provider, (const gchar *)data, -1, NULL);
	return G_SOURCE_REMOVE;
}

static void queueCaption(unsigned int background, unsigned int text) {
	gchar *css = (background || text) ? g_strdup_printf(
		"window.literedis-main headerbar.titlebar { background-image: none; background-color: #%06x; color: #%06x; border-bottom: none; box-shadow: none; }"
		"window.literedis-main headerbar.titlebar .title, window.literedis-main headerbar.titlebar .titlebutton:not(:hover) { color: #%06x; text-shadow: none; }",
		background, text, text) : g_strdup("");
	g_idle_add_full(G_PRIORITY_DEFAULT_IDLE, updateCaption, css, g_free);
}
*/
import "C"

import "os"

func prepareTitleBar() {
	// Request GTK's native header bar unless the desktop/user opted out.
	if _, set := os.LookupEnv("GTK_CSD"); !set {
		_ = os.Setenv("GTK_CSD", "1")
	}
}

func applyTitleBarPalette(palette captionPalette) {
	C.queueCaption(C.uint(palette.background), C.uint(palette.text))
}
