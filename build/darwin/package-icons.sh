#!/bin/bash
# Wails runs postBuildHooks from build/bin, after its initial ad-hoc signature.
set -euo pipefail

binary=${1:?Expected the Wails output binary}
case "$binary" in
    *.app/Contents/MacOS/*) bundle=${binary%/Contents/MacOS/*} ;;
    *) exit 0 ;; # Unbundled wails dev / -nopackage.
esac
here=$(cd "$(dirname "$0")" && pwd)
resources="$bundle/Contents/Resources"
plist="$bundle/Contents/Info.plist"
work=$(mktemp -d "${TMPDIR:-/tmp}/literedis-icons.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/iconfile.iconset" "$work/Icon.icon/Assets" "$work/catalog"
cp "$here/icon.json" "$work/Icon.icon/icon.json"
xcrun swift "$here/render-icons.swift" "$here/../appicon.png" "$work"
iconutil -c icns -o "$work/iconfile.icns" "$work/iconfile.iconset"

# Only the catalog targets 26. The app keeps its original deployment target
# and CFBundleIconFile so older systems can continue to load the ICNS.
sdk=$(xcrun --sdk macosx --show-sdk-version)
if [[ ${sdk%%.*} -ge 26 ]] && xcrun --find actool >/dev/null 2>&1; then
    xcrun actool "$work/Icon.icon" --compile "$work/catalog" \
        --platform macosx --target-device mac --minimum-deployment-target 26.0 \
        --app-icon Icon --include-all-app-icons --enable-on-demand-resources NO \
        --development-region en --output-partial-info-plist "$work/catalog.plist"
    test -s "$work/catalog/Assets.car"
    cp "$work/catalog/Assets.car" "$resources/Assets.car"
    plutil -replace CFBundleIconName -string Icon "$plist"
elif [[ ${LITEREDIS_REQUIRE_ICON_CATALOG:-0} == 1 ]]; then
    echo 'macOS release icons require Xcode 26+ with actool.' >&2
    exit 1
else
    # Wails can reuse an existing Resources directory on incremental builds.
    rm -f "$resources/Assets.car"
    plutil -remove CFBundleIconName "$plist" 2>/dev/null || true
    echo 'Xcode 26+ not available; using the compatibility ICNS.' >&2
fi
cp "$work/iconfile.icns" "$resources/iconfile.icns"
codesign --force --sign - --timestamp=none "$bundle"
codesign --verify --deep --strict "$bundle"
