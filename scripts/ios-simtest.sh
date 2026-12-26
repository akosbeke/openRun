#!/usr/bin/env bash
# Simulator UI tests. Usage: scripts/ios-simtest.sh [TestClass | TestClass/testMethod]
# Each test method runs in its own xcodebuild invocation on a freshly
# reinstalled App that already holds a plan, except in the tests of setup; then its file checks
# run. HealthSeeder is built and installed first. ServerConnectUITests gets a Plan Says Run server in
# Docker on a fresh data folder (port SIMTEST_SERVER_PORT, default 18081), stopped on exit.
# The tests are shared between SIMTEST_SIMULATORS simulators (default 2): the booted iPhone and
# copies of it named "Plan Says Run simtest N", which are created once and shut down after the run.
# With more than one iPhone booted, SIMTEST_UDID names the one to use.
# A failed test doesn't stop the others; the run then ends with a list of them and exit status 1.
# Needs Node 24 and a booted iPhone simulator; Docker too for ServerConnectUITests.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
ios="$root/packages/app/ios"
dd="$ios/build/dd"
stamp="$(date +%Y%m%d-%H%M%S)"
out="$ios/build/simtest/$stamp"
# ServerConnectUITests is the longest, so it comes first
classes=(ServerConnectUITests SetupTests RunScreenTests DeletionTests HistoryTests ActivityTests ThemeTests LaunchTests ExportTests RestoreTests DeleteDataTests WelcomeTests CalendarTests RealCalendarTests)
# AppUITests taps through the app; AppTests runs inside it
target_of() {
  case "$1" in RealCalendarTests | RealCalendarTests/*) echo AppTests ;; *) echo AppUITests ;; esac
}
file_of() { echo "$ios/App/$(target_of "$1")/$1.swift"; }

for file in "$ios/App/AppUITests"/*Tests.swift "$ios/App/AppTests"/*Tests.swift; do
  class="$(basename "$file" .swift)"
  case " ${classes[*]} " in
    *" $class "*) ;;
    *) echo "Test class $class is not in the classes list of $0" >&2; exit 1 ;;
  esac
done
for class in "${classes[@]}"; do
  [ -f "$(file_of "$class")" ] || { echo "Listed test class $class has no $(file_of "$class")" >&2; exit 1; }
done

methods_of() { grep -oE '^[[:space:]]*func test[A-Za-z0-9_]+' "$(file_of "$1")" | sed -E 's/^[[:space:]]*func //'; }

node_major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$node_major" != "24" ]; then
  echo "Node 24 is required (found $(node -v)); run: nvm use 24" >&2
  exit 1
fi

copy_name="Plan Says Run simtest"
booted="$(xcrun simctl list devices booted)"
udid="${SIMTEST_UDID:-$(grep -E '^ +iPhone' <<< "$booted" | head -1 | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' || true)}"
if [ -n "${SIMTEST_UDID:-}" ] && ! grep -qF "($udid)" <<< "$booted"; then
  echo "SIMTEST_UDID is not a booted simulator: $udid" >&2
  exit 1
fi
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

simulators="${SIMTEST_SIMULATORS:-2}"
case "$simulators" in
  [1-9]) ;;
  *) echo "SIMTEST_SIMULATORS must be 1 to 9, got: $simulators" >&2; exit 1 ;;
esac
[ "$simulators" -le ${#tests[@]} ] || simulators=${#tests[@]}

needs_server=false
case " ${tests[*]} " in *" ServerConnectUITests/"*) needs_server=true ;; esac
if $needs_server && ! docker info >/dev/null 2>&1; then
  echo "ServerConnectUITests needs Docker running" >&2
  exit 1
fi

# The udid of copy N of the booted simulator, and "new" if it was just created. Same model and iOS,
# with a paired Watch if that one has one, as the Watch sheet shows only then.
copy_udid() {
  python3 - "$udid" "$copy_name $1" <<'PY'
import json, subprocess, sys
source, name = sys.argv[1:]
def simctl(*args):
    return subprocess.run(["xcrun", "simctl", *args], check=True, capture_output=True, text=True).stdout.strip()
listed = json.loads(simctl("list", "--json"))
devices = [(runtime, d) for runtime, ds in listed["devices"].items() for d in ds if d["isAvailable"]]
runtime, model = next((r, d["deviceTypeIdentifier"]) for r, d in devices if d["udid"] == source)
udid = next((d["udid"] for r, d in devices if (r, d["name"], d["deviceTypeIdentifier"]) == (runtime, name, model)), None)
new = udid is None
udid = udid or simctl("create", name, model, runtime)
watches = {p["phone"]["udid"]: p["watch"]["udid"] for p in listed["pairs"].values()}
if source in watches and udid not in watches:
    runtime, watch = next((r, d) for r, d in devices if d["udid"] == watches[source])
    simctl("pair", simctl("create", name + " Watch", watch["deviceTypeIdentifier"], runtime), udid)
print(udid, "new" if new else "")
PY
}

udids=("$udid")
shut_down_copies() {
  for copy in "${udids[@]:1}"; do xcrun simctl shutdown "$copy" 2>/dev/null || true; done
}
trap shut_down_copies EXIT

# Before the build, which gives them time to settle: a simulator uses a lot of the Mac after it starts
created=false
for ((number = 2; number <= simulators; number++)); do
  copy="$(copy_udid "$number")"
  case "$copy" in *new) created=true ;; esac
  copy="${copy%% *}"
  udids+=("$copy")
  echo "Starting $copy_name $number"
  xcrun simctl bootstatus "$copy" -b >/dev/null
done

cd "$root"
npm run ios:sync
xcodebuild build-for-testing -project "$ios/App/App.xcodeproj" -scheme AppUITests \
  -destination "id=$udid" -derivedDataPath "$dd"
xcodebuild build -project "$ios/App/App.xcodeproj" -scheme HealthSeeder \
  -destination "id=$udid" -derivedDataPath "$dd"

# The seeder is installed over itself only when its build changed, so its Health authorization persists.
seeder_path="$dd/Build/Products/Debug-iphonesimulator/HealthSeeder.app"
seeder_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$seeder_path/Info.plist")"
seeder_sum="$(find "$seeder_path" -type f -exec cksum {} + | sort | cksum)"
install_seeder() {
  local seeder_stamp="$dd/seeder-$udid.cksum"
  if ! xcrun simctl get_app_container "$udid" "$seeder_id" >/dev/null 2>&1 || [ "$(cat "$seeder_stamp" 2>/dev/null)" != "$seeder_sum" ]; then
    xcrun simctl install "$udid" "$seeder_path"
    echo "$seeder_sum" > "$seeder_stamp"
  fi
}

app_path="$dd/Build/Products/Debug-iphonesimulator/App.app"
bundle_id="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app_path/Info.plist")"
mkdir -p "$out"

# Tests that start without a plan. The others get a plan first, as tapping through setup takes 35 s.
starts_without_plan() {
  case "$1" in
    SetupTests/testFreshInstallReachesToday | SetupTests/testTheRegionPicksTheUnitTheAppStartsIn | WelcomeTests/* | RealCalendarTests/*) return 0 ;;
    *) return 1 ;;
  esac
}

# Written before each test, so the plan starts on the day the test runs. ServerConnectUITests skips
# a missed run, so its plan started a week earlier.
write_plan() {
  local data days_back=0
  data="$(xcrun simctl get_app_container "$udid" "$bundle_id" data)"
  case "$1" in ServerConnectUITests/*) days_back=7 ;; esac
  node "$root/packages/app/scripts/simtestPlan.ts" "$data/Library/plansays" "$days_back"
}

check_file() {
  [ -e "$1" ] || { echo "Missing file: $1" >&2; exit 1; }
}

# File checks per test, run right after it passes, against Plan Says Run's data container.
check_files() {
  local data
  data="$(xcrun simctl get_app_container "$udid" "$bundle_id" data)"
  case "$1" in
    RunScreenTests/testRunScreensShowWhatHealthHas)
      check_file "$data/Library/plansays/plansays.runSummaries.json"
      [ "$(grep -oE '"id":"[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}"' "$data/Library/plansays/plansays.runSummaries.json" | wc -l)" -eq 3 ] || { echo "plansays.runSummaries.json should list three runs" >&2; exit 1; }
      [ "$(find "$data/Library/plansays-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 3 ] || { echo "Expected three plansays-tracks/<id>.json files" >&2; exit 1; }
      ;;
    DeletionTests/*)
      check_file "$data/Library/plansays/plansays.runSummaries.json"
      [ "$(tr -d '[:space:]' < "$data/Library/plansays/plansays.runSummaries.json")" = "[]" ] || { echo "plansays.runSummaries.json should be empty" >&2; exit 1; }
      [ "$(find "$data/Library/plansays-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 0 ] || { echo "A deleted run's plansays-tracks/<id>.json file is left" >&2; exit 1; }
      ;;
    DeleteDataTests/*)
      [ ! -e "$data/Library/plansays-delete" ] || { echo "The delete marker Library/plansays-delete is left" >&2; exit 1; }
      [ "$(find "$data/Library/plansays-tracks" -name '*.json' 2>/dev/null | wc -l)" -eq 0 ] || { echo "An plansays-tracks/<id>.json file is left after the delete" >&2; exit 1; }
      local runs="$data/Library/plansays/plansays.runSummaries.json"
      [ ! -e "$runs" ] || [ "$(tr -d '[:space:]' < "$runs")" = "[]" ] || { echo "plansays.runSummaries.json should be missing or empty" >&2; exit 1; }
      check_file "$data/Library/plansays/plansays.plan.json"
      [ -z "$(find "$data/tmp" -maxdepth 1 -name 'WKFileUploadPanel*' 2>/dev/null)" ] || { echo "A picked file tmp/WKFileUploadPanel* is left after the delete" >&2; exit 1; }
      ;;
    ActivityTests/*)
      check_file "$data/Library/plansays/plansays.activities.json"
      grep -q '"type":"hike"' "$data/Library/plansays/plansays.activities.json" || { echo "plansays.activities.json should hold the hike" >&2; exit 1; }
      ;;
    ServerConnectUITests/*) check_server ;;
    WelcomeTests/*) check_file "$data/Library/plansays/plansays.welcomed.json" ;;
    SetupTests/* | HistoryTests/* | ThemeTests/* | LaunchTests/* | ExportTests/* | RestoreTests/* | CalendarTests/* | RealCalendarTests/*) ;;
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

server_port="${SIMTEST_SERVER_PORT:-18081}"
# The app accepts http only for localhost, which the simulator shares with this Mac
server_url="http://localhost:$server_port"
server_tmp=""
runner_name="Runner"
runner_password="simulator test password"
server_compose() {
  PORT="$server_port" PUBLIC_URL="$server_url" TRUST_PROXY=false docker compose -p plansays-simtest \
    -f "$root/packages/server/docker-compose.yml" -f "$server_tmp/compose.override.yml" "$@"
}

json_field() {
  python3 -c 'import json, sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"
}

# Its own Compose project and data folder, as in packages/server/scripts/smoke.sh. The runner
# account is created through the setup link, and its sign-in goes to the test through
# TEST_RUNNER_ variables, which xcodebuild hands to the test runner without the prefix.
start_server() {
  server_tmp="$(mktemp -d)"
  mkdir "$server_tmp/data"
  chmod 777 "$server_tmp/data"
  # Published on this Mac's loopback only, not on the network
  printf 'services:\n  server:\n    ports: !override\n      - "127.0.0.1:%s:%s"\n    volumes:\n      - %s/data:/data\n' \
    "$server_port" "$server_port" "$server_tmp" >"$server_tmp/compose.override.yml"
  echo "Starting the Plan Says Run server on $server_url"
  server_compose up -d --build
  local ok=false setup_url="" code status
  for _ in $(seq 1 30); do
    curl -sf "$server_url/health" >/dev/null && { ok=true; break; }
    sleep 1
  done
  $ok || { echo "The Plan Says Run server did not answer on $server_url/health" >&2; exit 1; }
  for _ in $(seq 1 10); do
    setup_url="$(server_compose logs server | grep -o "$server_url/setup?code=[A-Za-z0-9_-]*" | tail -1 || true)"
    [ -n "$setup_url" ] && break
    sleep 1
  done
  [ -n "$setup_url" ] || { echo "No setup link in the Plan Says Run server's log" >&2; exit 1; }
  code="${setup_url##*code=}"
  local jar="$server_tmp/cookies"
  status="$(curl -s -o /dev/null -w '%{http_code}' -c "$jar" -b "$jar" "$setup_url")"
  [ "$status" = 200 ] || { echo "The server's setup page answered $status" >&2; exit 1; }
  status="$(curl -s -o /dev/null -w '%{http_code}' -c "$jar" -b "$jar" -H "Origin: $server_url" \
    --data-urlencode "code=$code" --data-urlencode "name=$runner_name" \
    --data-urlencode "password=$runner_password" "$server_url/setup")"
  [ "$status" = 303 ] || { echo "Creating the runner on the server answered $status" >&2; exit 1; }
  export TEST_RUNNER_PLANSAYS_TEST_SERVER="$server_url"
  export TEST_RUNNER_PLANSAYS_TEST_RUNNER="$runner_name"
  export TEST_RUNNER_PLANSAYS_TEST_PASSWORD="$runner_password"
}

stop_server() {
  [ -n "$server_tmp" ] || return 0
  local problem
  problem="$(server_compose down --volumes 2>&1 >/dev/null)" || echo "Warning: could not stop the Plan Says Run server (Compose project plansays-simtest): $problem" >&2
  rm -rf "$server_tmp" || echo "Warning: could not remove $server_tmp" >&2
}

# The server's log holds the skip the test made. Read with a key of its own, through the sign-in
# session start_server kept; the key goes to curl from a private file.
check_server() {
  local jar="$server_tmp/cookies" auth="$server_tmp/auth" access_token verifier challenge query token location auth_code answer generation
  verifier="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')"
  # The verifier and the code go to curl from private files, not its command line
  (umask 077 && printf '%s' "$verifier" >"$server_tmp/verifier")
  challenge="$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | openssl base64 | tr '+/' '-_' | tr -d '=\n')"
  query="client_id=plansays-app&redirect_uri=run.plansays.app%3A%2F%2Fconnected&state=check&code_challenge=$challenge&code_challenge_method=S256&device_name=Simtest"
  token="$(curl -s -c "$jar" -b "$jar" "$server_url/authorize?$query" | sed -n 's/.*name="token" value="\([^"]*\)".*/\1/p' | head -1)"
  [ -n "$token" ] || { echo "The server's authorize page has no form token" >&2; exit 1; }
  location="$(curl -s -o /dev/null -D - -c "$jar" -b "$jar" -H "Origin: $server_url" \
    --data-urlencode "token=$token" --data-urlencode "client_id=plansays-app" \
    --data-urlencode "redirect_uri=run.plansays.app://connected" --data-urlencode "state=check" \
    --data-urlencode "code_challenge=$challenge" --data-urlencode "code_challenge_method=S256" \
    --data-urlencode "device_name=Simtest" "$server_url/authorize" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p')"
  auth_code="$(sed -n 's/.*[?&]code=\([^&]*\).*/\1/p' <<<"$location")"
  [ -n "$auth_code" ] || { echo "The server gave no authorisation code" >&2; exit 1; }
  (umask 077 && printf '%s' "$auth_code" >"$server_tmp/code")
  answer="$(curl -sf --data-urlencode "grant_type=authorization_code" \
    --data-urlencode "code@$server_tmp/code" --data-urlencode "code_verifier@$server_tmp/verifier" \
    --data-urlencode "client_id=plansays-app" --data-urlencode "redirect_uri=run.plansays.app://connected" \
    "$server_url/api/token")" || { echo "The server refused the token exchange" >&2; exit 1; }
  access_token="$(json_field access_token <<<"$answer" 2>/dev/null)" || access_token=""
  [ -n "$access_token" ] && [ "$access_token" != None ] || { echo "The server's token answer has no access_token" >&2; exit 1; }
  (umask 077 && printf 'Authorization: Bearer %s\n' "$access_token" >"$auth")
  generation="$(curl -sf -H "@$auth" -H 'PlanSays-Client-Version: 0.6.0' "$server_url/api/status" | json_field generation)" \
    || { echo "The server has no training for the runner" >&2; exit 1; }
  curl -sf -H "@$auth" -H 'PlanSays-Client-Version: 0.6.0' "$server_url/api/operations?generation=$generation&after=0" |
    python3 -c '
import json, sys
log = json.load(sys.stdin)["operations"]
skips = [e for e in log if e["operation"].get("op") == "logSession" and e["operation"]["args"]["entry"].get("status") == "skipped"]
sys.exit(0 if len(skips) == 1 else "The server should hold one skipped log, found %d in %d operations" % (len(skips), len(log)))
'
}

xctestrun="$(ls -t "$dd"/Build/Products/AppUITests_*.xctestrun | head -1)"

run_test() {
  local test="$1" name="$2" bundle="$ios/build/simtest/$stamp-$2.xcresult" status=0 summary counts
  xcrun simctl uninstall "$udid" "$bundle_id" 2>/dev/null || true
  xcrun simctl install "$udid" "$app_path"
  if ! starts_without_plan "$test"; then write_plan "$test"; fi
  case "$test" in RealCalendarTests/*) xcrun simctl privacy "$udid" grant calendar "$bundle_id" ;; esac
  # Without the project, whose build folder only one xcodebuild at a time can use
  xcodebuild test-without-building -xctestrun "$xctestrun" \
    -destination "id=$udid" -derivedDataPath "$ios/build/dd-$udid" \
    -only-testing:"$(target_of "$test")/$test" -resultBundlePath "$bundle" \
    -collect-test-diagnostics never || status=$?
  xcrun xcresulttool export attachments --path "$bundle" --output-path "$out/$name" || true
  [ -f "$out/$name/manifest.json" ] && name_screenshots "$out/$name" || true
  [ "$status" -eq 0 ] || exit "$status"
  summary="$(xcrun xcresulttool get test-results summary --path "$bundle")"
  counts="$(python3 -c 'import json, sys; s = json.load(sys.stdin); print(s["totalTestCount"], s["passedTests"], s["failedTests"], s["skippedTests"])' <<< "$summary")"
  [ "$counts" = "1 1 0 0" ] || { echo "Expected 1 passed test in $test, got total/passed/failed/skipped: $counts" >&2; exit 1; }
  check_files "$test"
}

# One simulator: takes the next test nobody has taken until none is left. A test's output goes to
# its log, and its result to $results.
run_tests_on() {
  local number="$1" i test name status began
  udid="${udids[$((number - 1))]}"
  trap clear_seed EXIT
  install_seeder
  for i in "${!tests[@]}"; do
    mkdir "$results/$i" 2>/dev/null || continue
    test="${tests[$i]}"
    name="${test/\//-}"
    began=$SECONDS
    # Not in an if or with ||: that would switch set -e off inside
    set +e
    (set -e; run_test "$test" "$name") >"$out/$name.log" 2>&1
    status=$?
    set -e
    echo "$status" >"$results/$i/status"
    [ "$status" -eq 0 ] && echo "passed  $test ($((SECONDS - began)) s, simulator $number)" \
      || echo "FAILED  $test ($((SECONDS - began)) s, simulator $number), see $out/$name.log"
  done
}

results="$(mktemp -d)"
workers=()
# Each step warns instead of failing, so the exit status stays the tests'
cleanup() {
  [ ${#workers[@]} -eq 0 ] || kill "${workers[@]}" 2>/dev/null || true
  wait
  shut_down_copies
  stop_server
  rm -rf "$results"
}
trap cleanup EXIT
if $needs_server; then start_server; fi

if $created; then
  echo "New simulators: waiting 5 minutes, once, as iOS sets itself up and no app opens in time"
  sleep 300
fi

echo "Running ${#tests[@]} tests on $simulators simulators"
for ((number = 1; number <= simulators; number++)); do
  run_tests_on "$number" &
  workers+=($!)
done
# A simulator that can't be used leaves its tests to the others, but still fails the run
broken=0
for worker in "${workers[@]}"; do wait "$worker" || broken=$((broken + 1)); done
workers=()

failed=()
for i in "${!tests[@]}"; do
  [ "$(cat "$results/$i/status" 2>/dev/null)" = 0 ] || failed+=("${tests[$i]}")
done
echo "Logs and screenshots: $out"
if [ ${#failed[@]} -gt 0 ] || [ "$broken" -gt 0 ]; then
  echo "${#failed[@]} of ${#tests[@]} tests did not pass: ${failed[*]:-}" >&2
  [ "$broken" -eq 0 ] || echo "$broken of $simulators simulators stopped early" >&2
  exit 1
fi
echo "All ${#tests[@]} tests passed"
