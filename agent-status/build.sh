#!/bin/sh
# Builds "Agent Status.app" into ~/Applications: the floating panel (main.swift) and,
# inside it, the desktop widget (widget/widget.swift). Signed locally (ad hoc).
set -e
cd "$(dirname "$0")"
APP="/Applications/Agent Status.app"
WX="$APP/Contents/PlugIns/AgentStatusWidget.appex"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$WX/Contents/MacOS" "$WX/Contents/Resources"
rm -rf "$APP/Contents/Resources/chibi" && cp -R chibi "$APP/Contents/Resources/chibi"
rm -rf "$WX/Contents/Resources/chibi" && cp -R chibi "$WX/Contents/Resources/chibi"

swiftc -O main.swift -o "$APP/Contents/MacOS/AgentStatus" -framework AppKit -framework SwiftUI -framework WidgetKit
swiftc -O -parse-as-library widget/widget.swift -o "$WX/Contents/MacOS/AgentStatusWidget" \
  -framework AppKit -framework SwiftUI -framework WidgetKit -target arm64-apple-macos14.0 \
  -application-extension -Xlinker -e -Xlinker _NSExtensionMain

cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Agent Status</string>
  <key>CFBundleDisplayName</key><string>Agent Status</string>
  <key>CFBundleIdentifier</key><string>local.herdr.agent-status</string>
  <key>CFBundleExecutable</key><string>AgentStatus</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
  <key>CFBundleShortVersionString</key><string>1.1</string>
  <key>CFBundleVersion</key><string>4</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>CFBundleURLTypes</key>
  <array><dict>
    <key>CFBundleURLName</key><string>local.herdr.agent-status</string>
    <key>CFBundleURLSchemes</key><array><string>agentstatus</string></array>
  </dict></array>
</dict>
</plist>
PLIST

cat > "$WX/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>AgentStatusWidget</string>
  <key>CFBundleDisplayName</key><string>Agent Status</string>
  <key>CFBundleIdentifier</key><string>local.herdr.agent-status.widget</string>
  <key>CFBundleExecutable</key><string>AgentStatusWidget</string>
  <key>CFBundlePackageType</key><string>XPC!</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
  <key>DTPlatformName</key><string>macosx</string>
  <key>DTSDKName</key><string>macosx26.0</string>
  <key>DTPlatformVersion</key><string>26.0</string>
  <key>CFBundleShortVersionString</key><string>1.1</string>
  <key>CFBundleVersion</key><string>4</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSExtension</key>
  <dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>
</dict>
</plist>
PLIST

# Widgets must run sandboxed; this one may only read the status file the app writes.
cat > widget/widget.entitlements <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.app-sandbox</key><true/>
  <key>com.apple.security.temporary-exception.files.home-relative-path.read-only</key>
  <array><string>/Library/Application Support/AgentStatus/</string></array>
</dict>
</plist>
PLIST

codesign --force -s - --entitlements widget/widget.entitlements "$WX"
codesign --force -s - "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"
pluginkit -a "$WX" 2>/dev/null || true
echo "built: $APP"
