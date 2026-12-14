#!/usr/bin/env bash
# Simulator UI tests. Usage: scripts/ios-simtest.sh [TestClass]
# Each test class runs in its own xcodebuild invocation on a freshly
# reinstalled App, then its file checks run. HealthSeeder is built and installed first.
# Needs Node 24 and a booted iPhone simulator.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
ios="$root/packages/app/ios"
dd="$ios/build/dd"
stamp="$(date +%Y%m%d-%H%M%S)"
out="$ios/build/simtest/$stamp"
classes=(SetupTests SeederTests)

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" != "24" ]; then
  echo "Node 24 is required (found $(node -v)); run: nvm use 24" >&2
  exit 1
fi

udid="$(xcrun simctl list devices booted | grep -E '^ +iPhone' | head -1 | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' || true)"
if [ -z "$udid" ]; then
  echo "No booted iPhone simulator; boot one first (xcrun simctl boot <name>)" >&2
  exit 1
fi

if [ $# -gt 0 ]; then
  case " ${classes[*]} " in
    *" $1 "*) classes=("$1") ;;
    *) echo "Unknown test class: $1 (known: ${classes[*]})" >&2; exit 1 ;;
  esac
fi

cd "$root"
npm run ios:sync
xcodebuild build-for-testing -project "$ios/App/App.xcodeproj" -scheme AppUITests \
  -destination "id=$udid" -derivedDataPath "$dd"
xcodebuild build -project "$ios/App/App.xcodeproj" -scheme HealthSeeder \
  -destination "id=$udid" -derivedDataPath "$dd"

# The seeder is installed over itself only when its build changed, so its Health authorization persists.
seeder_path="$dd/Build/Products/Debug-iphonesimulator/HealthSeeder.app"
seeder_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$seeder_path/Info.plist")"
seeder_stamp="$dd/seeder-$udid.cksum"
seeder_sum="$(find "$seeder_path" -type f -exec cksum {} + | sort | cksum)"
if ! xcrun simctl get_app_container "$udid" "$seeder_id" >/dev/null 2>&1 || [ "$(cat "$seeder_stamp" 2>/dev/null)" != "$seeder_sum" ]; then
  xcrun simctl install "$udid" "$seeder_path"
  echo "$seeder_sum" > "$seeder_stamp"
fi

app_path="$dd/Build/Products/Debug-iphonesimulator/App.app"
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app_path/Info.plist")"
mkdir -p "$out"

check_files() {
  case "$1" in
    # Per-class file checks go here, e.g. SomeTests) check_file_absent ... ;;
    *) ;;
  esac
}

# The export names files by UUID; give the PNGs the names the tests gave them.
name_screenshots() {
  python3 - "$1" <<'PY'
import json, os, re, sys
d = sys.argv[1]
for test in json.load(open(os.path.join(d, "manifest.json"))):
    for a in test["attachments"]:
        name = re.sub(r"_\d+_[0-9A-F-]{36}(\.\w+)$", r"\1", a["suggestedHumanReadableName"])
        if name.endswith(".png"):
            os.rename(os.path.join(d, a["exportedFileName"]), os.path.join(d, name))
PY
}

for class in "${classes[@]}"; do
  xcrun simctl uninstall "$udid" "$bundle_id" 2>/dev/null || true
  xcrun simctl install "$udid" "$app_path"
  bundle="$ios/build/simtest/$stamp-$class.xcresult"
  status=0
  xcodebuild test-without-building -project "$ios/App/App.xcodeproj" -scheme AppUITests \
    -destination "id=$udid" -derivedDataPath "$dd" \
    -only-testing:"AppUITests/$class" -resultBundlePath "$bundle" \
    -collect-test-diagnostics never || status=$?
  xcrun xcresulttool export attachments --path "$bundle" --output-path "$out/$class" || true
  name_screenshots "$out/$class"
  if [ "$status" -ne 0 ]; then
    echo "Screenshots: $out" >&2
    exit "$status"
  fi
  check_files "$class"
done

echo "Screenshots: $out"
