#!/usr/bin/env bash
# Simulator UI tests. Usage: scripts/ios-simtest.sh [TestClass | TestClass/testMethod]
# Each test method runs in its own xcodebuild invocation on a freshly
# reinstalled App that already holds a plan, except in the tests of setup; then its file checks
# run. HealthSeeder is built and installed first.
# Needs Node 24 and a booted iPhone simulator.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
ios="$root/packages/app/ios"
dd="$ios/build/dd"
stamp="$(date +%Y%m%d-%H%M%S)"
out="$ios/build/simtest/$stamp"
classes=(SetupTests RunScreenTests DeletionTests HistoryTests ActivityTests ThemeTests LaunchTests ExportTests RestoreTests DeleteDataTests)
tests_dir="$ios/App/AppUITests"

for file in "$tests_dir"/*Tests.swift; do
  class="$(basename "$file" .swift)"
  case " ${classes[*]} " in
    *" $class "*) ;;
    *) echo "Test class $class is not in the classes list of $0" >&2; exit 1 ;;
  esac
done
for class in "${classes[@]}"; do
  [ -f "$tests_dir/$class.swift" ] || { echo "Listed test class $class has no $tests_dir/$class.swift" >&2; exit 1; }
done

methods_of() { grep -oE '^[[:space:]]*func test[A-Za-z0-9_]+' "$tests_dir/$1.swift" | sed -E 's/^[[:space:]]*func //'; }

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

tests=()
if [ $# -gt 0 ]; then
  class="${1%%/*}"
  case " ${classes[*]} " in
    *" $class "*) ;;
    *) echo "Unknown test class: $class (known: ${classes[*]})" >&2; exit 1 ;;
  esac
  if [ "$class" != "$1" ]; then
    class_methods="$(methods_of "$class")"
    grep -qx "${1#*/}" <<< "$class_methods" || { echo "Unknown test: $1" >&2; exit 1; }
    tests=("$1")
  else
    classes=("$class")
  fi
fi
if [ ${#tests[@]} -eq 0 ]; then
  for class in "${classes[@]}"; do
    for method in $(methods_of "$class"); do tests+=("$class/$method"); done
  done
fi
[ ${#tests[@]} -gt 0 ] || { echo "No tests found" >&2; exit 1; }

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

# Tests that start in setup. The others get a plan first, as tapping through setup takes 35 s.
starts_without_plan() {
  case "$1" in
    SetupTests/testFreshInstallReachesToday | SetupTests/testTheRegionPicksTheUnitSetupStartsIn) return 0 ;;
    *) return 1 ;;
  esac
}

# Written before each test, so the plan starts on the day the test runs.
write_plan() {
  local data
  data="$(xcrun simctl get_app_container "$udid" "$bundle_id" data)"
  node "$root/packages/app/scripts/simtestPlan.ts" "$data/Library/openrun"
}

check_file() {
  [ -e "$1" ] || { echo "Missing file: $1" >&2; exit 1; }
}

# File checks per test, run right after it passes, against openRun's data container.
check_files() {
  local data
  data="$(xcrun simctl get_app_container "$udid" "$bundle_id" data)"
  case "$1" in
    RunScreenTests/testRunScreensShowWhatHealthHas)
      check_file "$data/Library/openrun/openrun.runSummaries.json"
      [ "$(grep -oE '"id":"[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}"' "$data/Library/openrun/openrun.runSummaries.json" | wc -l)" -eq 3 ] || { echo "openrun.runSummaries.json should list three runs" >&2; exit 1; }
      [ "$(find "$data/Library/openrun-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 3 ] || { echo "Expected three openrun-tracks/<id>.json files" >&2; exit 1; }
      ;;
    DeletionTests/*)
      check_file "$data/Library/openrun/openrun.runSummaries.json"
      [ "$(tr -d '[:space:]' < "$data/Library/openrun/openrun.runSummaries.json")" = "[]" ] || { echo "openrun.runSummaries.json should be empty" >&2; exit 1; }
      [ "$(find "$data/Library/openrun-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 0 ] || { echo "A deleted run's openrun-tracks/<id>.json file is left" >&2; exit 1; }
      ;;
    DeleteDataTests/*)
      [ ! -e "$data/Library/openrun-delete" ] || { echo "The delete marker Library/openrun-delete is left" >&2; exit 1; }
      [ "$(find "$data/Library/openrun-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 0 ] || { echo "An openrun-tracks/<id>.json file is left after the delete" >&2; exit 1; }
      local runs="$data/Library/openrun/openrun.runSummaries.json"
      [ ! -e "$runs" ] || [ "$(tr -d '[:space:]' < "$runs")" = "[]" ] || { echo "openrun.runSummaries.json should be missing or empty" >&2; exit 1; }
      check_file "$data/Library/openrun/openrun.plan.json"
      [ -z "$(find "$data/tmp" -maxdepth 1 -name 'WKFileUploadPanel*' 2>/dev/null)" ] || { echo "A picked file tmp/WKFileUploadPanel* is left after the delete" >&2; exit 1; }
      ;;
    ActivityTests/*)
      check_file "$data/Library/openrun/openrun.activities.json"
      grep -q '"type":"hike"' "$data/Library/openrun/openrun.activities.json" || { echo "openrun.activities.json should hold the hike" >&2; exit 1; }
      ;;
    SetupTests/* | HistoryTests/* | ThemeTests/* | LaunchTests/* | ExportTests/* | RestoreTests/*) ;;
    *) echo "No file-check rule for $1" >&2; exit 1 ;;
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

# Leave no seeded run in the simulator's Health, whatever the outcome; never changes the exit status.
clear_seed() {
  xcrun simctl launch --terminate-running-process "$udid" "$seeder_id" -clear >/dev/null 2>&1 && sleep 5 \
    || echo "Warning: could not clear the seeded Health data" >&2
}
trap clear_seed EXIT

for test in "${tests[@]}"; do
  name="${test/\//-}"
  xcrun simctl uninstall "$udid" "$bundle_id" 2>/dev/null || true
  xcrun simctl install "$udid" "$app_path"
  if ! starts_without_plan "$test"; then write_plan; fi
  bundle="$ios/build/simtest/$stamp-$name.xcresult"
  status=0
  xcodebuild test-without-building -project "$ios/App/App.xcodeproj" -scheme AppUITests \
    -destination "id=$udid" -derivedDataPath "$dd" \
    -only-testing:"AppUITests/$test" -resultBundlePath "$bundle" \
    -collect-test-diagnostics never || status=$?
  xcrun xcresulttool export attachments --path "$bundle" --output-path "$out/$name" || true
  [ -f "$out/$name/manifest.json" ] && name_screenshots "$out/$name" || true
  if [ "$status" -ne 0 ]; then
    echo "Screenshots: $out" >&2
    exit "$status"
  fi
  summary="$(xcrun xcresulttool get test-results summary --path "$bundle")"
  counts="$(python3 -c 'import json, sys; s = json.load(sys.stdin); print(s["totalTestCount"], s["passedTests"], s["failedTests"], s["skippedTests"])' <<< "$summary")"
  [ "$counts" = "1 1 0 0" ] || { echo "Expected 1 passed test in $test, got total/passed/failed/skipped: $counts" >&2; exit 1; }
  check_files "$test"
done

echo "Screenshots: $out"
