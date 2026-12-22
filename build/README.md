# Build Directory

The build directory is used to house all the build files and assets for your application. 

The structure is:

* bin - Output directory
* darwin - macOS specific files
* windows - Windows specific files

## Mac

The `darwin` directory holds files specific to Mac builds.
These may be customised and used as part of the build. To return these files to the default state, simply delete them
and
build with `wails build`.

The directory contains the following files:

- `Info.plist` - the main plist file used for Mac builds. It is used when building using `wails build`.
- `Info.dev.plist` - same as the main plist file but used when building using `wails dev`.
- `package-icons.sh` - Wails runs this hook for both Intel and Apple Silicon bundles. It installs the icons and renews the ad-hoc signature before distribution signing or packaging.
- `render-icons.swift` and `icon.json` - generate two representations from `build/appicon.png`. The compatibility ICNS uses a centered 824 px tile on a 1024 px canvas. The macOS 26+ catalog uses the original artwork without margins, so the system applies the mask only once.

With Xcode 26 or later selected, `LITEREDIS_REQUIRE_ICON_CATALOG=1 wails build` exercises the release path. Command Line Tools alone support local ICNS-only builds. To check sizing, compare the same app in Finder and the Dock on macOS 15 and 26+, including the 32 px and 128 px previews. Check the letters as well as the outer tile: a grey plate can hide a second reduction in size.

## Windows

The `windows` directory contains the manifest and rc files used when building with `wails build`.
These may be customised for your application. To return these files to the default state, simply delete them and
build with `wails build`.

- `icon.ico` - The icon used for the application. This is used when building using `wails build`. If you wish to
  use a different icon, simply replace this file with your own. If it is missing, a new `icon.ico` file
  will be created using the `appicon.png` file in the build directory.
- `installer/*` - The files used to create the Windows installer. These are used when building using `wails build`.
- `info.json` - Application details used for Windows builds. The data here will be used by the Windows installer,
  as well as the application itself (right click the exe -> properties -> details)
- `wails.exe.manifest` - The main application manifest file.
