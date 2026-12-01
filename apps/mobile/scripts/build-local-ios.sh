#!/usr/bin/env bash
# Prepare & build the native iOS app against this Mac's local LAN gateway.
#
# Usage:
#   ./scripts/build-local-ios.sh [LAN_IP] [BUNDLE_ID]
# Example:
#   ./scripts/build-local-ios.sh 192.168.1.6 local.yourname.paradev
#
# Prerequisites (once):
#   1. Install Xcode from the Mac App Store and run:
#        sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
#        sudo xcodebuild -license accept
#   2. Install CocoaPods: brew install cocoapods
#   3. Open Xcode -> Settings -> Accounts -> sign in with your Apple ID.
#   4. Plug your iPhone via USB, trust this Mac, and enable Developer Mode on iPhone
#      (Settings -> Privacy & Security -> Developer Mode).
set -euo pipefail

cd "$(dirname "$0")/.."

XCODE_DEV_DIR="${DEVELOPER_DIR:-$(xcode-select -p 2>/dev/null || true)}"
if ! echo "$XCODE_DEV_DIR" | grep -qE "Xcode[^/]*\.app/Contents/Developer"; then
  # Auto-discover versioned Xcode installs from Xcodes.app (e.g. /Applications/Xcode-26.3.0.app)
  FOUND_XCODE="$(ls -d /Applications/Xcode*.app/Contents/Developer 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$FOUND_XCODE" ]; then
    export DEVELOPER_DIR="$FOUND_XCODE"
    XCODE_DEV_DIR="$FOUND_XCODE"
    echo "Using discovered Xcode: $DEVELOPER_DIR"
  else
    echo "ERROR: Full Xcode is not selected (current: ${XCODE_DEV_DIR:-none})."
    echo "Install Xcode and run:"
    echo "  sudo xcode-select -s /Applications/Xcode.app/Contents/Developer"
    exit 1
  fi
fi

if ! command -v pod >/dev/null 2>&1; then
  echo "ERROR: CocoaPods not found. Install with: brew install cocoapods"
  exit 1
fi

LAN_IP="${1:-$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "")}"
if [ -z "$LAN_IP" ]; then
  echo "ERROR: Could not detect LAN IP. Pass it explicitly: $0 192.168.1.6"
  exit 1
fi

BUNDLE_ID="${2:-local.paradev.mobile}"
API_PORT="${API_PORT:-3001}"
RELAY_PORT="${RELAY_PORT:-3013}"
REALTIME_PORT="${REALTIME_PORT:-3018}"

export MOBILE_LOCAL_IOS=1
export MOBILE_LOCAL_IOS_BUNDLE_ID="$BUNDLE_ID"
export EXPO_PUBLIC_NO_APPLE_AUTH=1
export EXPO_PUBLIC_API_URL="http://${LAN_IP}:${API_PORT}"
export EXPO_PUBLIC_RELAY_URL="http://${LAN_IP}:${RELAY_PORT}"
export EXPO_PUBLIC_REALTIME_URL="http://${LAN_IP}:${REALTIME_PORT}"
export EXPO_PUBLIC_WEB_URL="http://${LAN_IP}:3000"
export EXPO_PUBLIC_POSTHOG_KEY="phc_local_dev_disabled"
export EXPO_PUBLIC_SENTRY_DSN_MOBILE="${EXPO_PUBLIC_SENTRY_DSN_MOBILE:-https://public@example.ingest.sentry.io/1}"

echo "Generating native iOS project..."
echo "  Bundle ID:    $BUNDLE_ID"
echo "  API URL:      $EXPO_PUBLIC_API_URL"
echo "  Relay URL:    $EXPO_PUBLIC_RELAY_URL"
echo "  Realtime URL: $EXPO_PUBLIC_REALTIME_URL"

bunx expo prebuild --platform ios --clean
# Strip paid-account-only entitlements (Push Notifications, Sign in with Apple)
# so Xcode Personal Team signing succeeds cleanly.
cat > ios/Superset/Superset.entitlements <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict/>
</plist>
EOF
# Bake LAN env vars & standalone bundling flags into .xcode.env.local so clicking
# Cmd+R directly in Xcode embeds the JS bundle with the right server URLs and
# skips Sentry sourcemap upload.
cat > ios/.xcode.env.local <<EOF
export NODE_BINARY=$(command -v node)
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:$(dirname "$(command -v node)"):$PATH"
export MOBILE_LOCAL_IOS=1
export MOBILE_LOCAL_IOS_BUNDLE_ID="$BUNDLE_ID"
export EXPO_PUBLIC_NO_APPLE_AUTH=1
export EXPO_PUBLIC_API_URL="$EXPO_PUBLIC_API_URL"
export EXPO_PUBLIC_RELAY_URL="$EXPO_PUBLIC_RELAY_URL"
export EXPO_PUBLIC_REALTIME_URL="$EXPO_PUBLIC_REALTIME_URL"
export EXPO_PUBLIC_WEB_URL="$EXPO_PUBLIC_WEB_URL"
export EXPO_PUBLIC_POSTHOG_KEY="$EXPO_PUBLIC_POSTHOG_KEY"
export EXPO_PUBLIC_SENTRY_DSN_MOBILE="$EXPO_PUBLIC_SENTRY_DSN_MOBILE"
export SENTRY_DISABLE_AUTO_UPLOAD=true
export FORCE_BUNDLING=1
unset SKIP_BUNDLING
EOF
(cd ios && pod install)

echo ""
echo "Ready! Now:"
echo "  1. Open ios/Superset.xcworkspace in Xcode (or run with the same EXPO_PUBLIC_* env vars: 'MOBILE_LOCAL_IOS=1 EXPO_PUBLIC_NO_APPLE_AUTH=1 EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL EXPO_PUBLIC_RELAY_URL=$EXPO_PUBLIC_RELAY_URL EXPO_PUBLIC_REALTIME_URL=$EXPO_PUBLIC_REALTIME_URL bunx expo run:ios --device')"
echo "  2. In Xcode -> Signing & Capabilities, select your Apple ID Personal Team"
echo "  3. Select your connected iPhone and press Cmd+R to install"
