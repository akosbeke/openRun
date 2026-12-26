#!/usr/bin/env bash
# Builds the image, starts it with Compose on a fresh data folder, and drives the first run:
# the setup link, the admin, a device key through /authorize and /api/token, an upload and two
# operations. Needs Docker, curl, openssl and git. Never prints the device key or the cookies.
set -euo pipefail

cd "$(dirname "$0")/.."

export PORT="${SMOKE_PORT:-18080}"
export PUBLIC_URL="http://localhost:$PORT"
export TRUST_PROXY=false
COMMIT="$(git rev-parse HEAD)"
export COMMIT
BASE="$PUBLIC_URL"
TMP="$(mktemp -d)"
mkdir "$TMP/data"
chmod 777 "$TMP/data"
JAR="$TMP/cookies"

# Its own project and data folder, so a server already running from ./data is not touched
cat >"$TMP/compose.override.yml" <<EOF
services:
  server:
    volumes:
      - $TMP/data:/data
EOF
compose() { docker compose -p plansays-smoke -f docker-compose.yml -f "$TMP/compose.override.yml" "$@"; }

cleanup() {
  compose down --volumes >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# The value of a string or number field: its first occurrence, which is the top-level one in these answers
field() {
  grep -o "\"$1\":\"\{0,1\}[^\",}]*" <<<"$2" | head -1 | sed "s/^\"$1\":\"\{0,1\}//" || true
}

echo "Building and starting the server on $BASE"
compose up -d --build

for _ in $(seq 1 30); do
  curl -sf "$BASE/health" >/dev/null && break
  sleep 1
done
health="$(curl -sf "$BASE/health")" || fail "no answer on /health"
root_version="$(sed -n 's/^ *"version": "\([^"]*\)",*$/\1/p' ../../package.json)"
[ "$(field version "$health")" = "$root_version+${COMMIT:0:8}" ] || fail "/health answered $health"
echo "ok: /health (version $(field version "$health"))"

setup_url=""
for _ in $(seq 1 10); do
  setup_url="$(compose logs server | grep -o "$BASE/setup?code=[A-Za-z0-9_-]*" | tail -1 || true)"
  [ -n "$setup_url" ] && break
  sleep 1
done
[ -n "$setup_url" ] || fail "no setup link in the log"
code="${setup_url##*code=}"
echo "ok: setup link in the log"

status="$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -b "$JAR" "$setup_url")"
[ "$status" = 200 ] || fail "setup page answered $status"
status="$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -b "$JAR" -H "Origin: $BASE" \
  --data-urlencode "code=$code" --data-urlencode "name=Admin" \
  --data-urlencode "password=smoke test password" "$BASE/setup")"
[ "$status" = 303 ] || fail "creating the admin answered $status"
echo "ok: admin created and signed in"

verifier="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')"
challenge="$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | openssl base64 | tr '+/' '-_' | tr -d '=\n')"
query="client_id=plansays-app&redirect_uri=run.plansays.app%3A%2F%2Fconnected&state=smoke&code_challenge=$challenge&code_challenge_method=S256&device_name=Smoke"
page="$(curl -s -c "$JAR" -b "$JAR" "$BASE/authorize?$query")"
token="$(sed -n 's/.*name="token" value="\([^"]*\)".*/\1/p' <<<"$page" | head -1)"
[ -n "$token" ] || fail "the authorize page has no form token"
location="$(curl -s -o /dev/null -D - -c "$JAR" -b "$JAR" -H "Origin: $BASE" \
  --data-urlencode "token=$token" --data-urlencode "client_id=plansays-app" \
  --data-urlencode "redirect_uri=run.plansays.app://connected" --data-urlencode "state=smoke" \
  --data-urlencode "code_challenge=$challenge" --data-urlencode "code_challenge_method=S256" \
  --data-urlencode "device_name=Smoke" "$BASE/authorize" | tr -d '\r' | sed -n 's/^[Ll]ocation: //p')"
[ -n "$location" ] || fail "Connect did not redirect"
[[ "$location" == run.plansays.app://connected\?* ]] || fail "Connect redirected elsewhere"
[[ "$location" == *state=smoke* ]] || fail "the redirect lost the state"
auth_code="$(sed -n 's/.*[?&]code=\([^&]*\).*/\1/p' <<<"$location")"
[ -n "$auth_code" ] || fail "no code in the redirect"
echo "ok: authorisation code"

answer="$(curl -s -w '\n%{http_code}' --data-urlencode "grant_type=authorization_code" \
  --data-urlencode "code=$auth_code" --data-urlencode "code_verifier=$verifier" \
  --data-urlencode "client_id=plansays-app" --data-urlencode "redirect_uri=run.plansays.app://connected" \
  "$BASE/api/token")"
[ "$(tail -1 <<<"$answer")" = 200 ] || fail "token exchange answered $(tail -1 <<<"$answer")"
key="$(field access_token "$answer")"
[ -n "$key" ] || fail "no device key in the token answer"
# The key goes to curl from a private file, never on its command line
(umask 077 && printf 'Authorization: Bearer %s\n' "$key" >"$TMP/auth")
unset key
echo "ok: device key"

# An API call: prints the body, then the status on its own line
api() {
  local method="$1" path="$2" body="${3:-}"
  local args=(-s -w '\n%{http_code}' -X "$method" -H "@$TMP/auth"
    -H 'PlanSays-Client-Version: 0.6.0')
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' --data-binary "$body")
  curl "${args[@]}" "$BASE$path"
}
expect_status() {
  local want="$1" what="$2" answer="$3"
  local got
  got="$(tail -1 <<<"$answer")"
  [ "$got" = "$want" ] || fail "$what answered $got: $(sed '$d' <<<"$answer")"
}

answer="$(api GET /api/status)"
expect_status 200 "status" "$answer"
engine="$(field engine "$answer")"
echo "ok: status (engine $engine)"

answer="$(api POST /api/document '{"document":{"pastPlans":[],"fitness":[],"runs":[],"activities":[],"hr":{}},"tracks":{}}')"
expect_status 201 "upload" "$answer"
generation="$(field generation "$answer")"
[ -n "$generation" ] || fail "no generation in the upload answer"
echo "ok: upload, version 0"

today="$(date -u +%Y-%m-%d)"
at="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
operation() {
  printf '{"op":"%s","args":%s,"today":"%s","at":"%s","waiting":[],"engineVersion":"%s"}' \
    "$1" "$2" "$today" "$at" "$engine"
}
send() {
  printf '{"id":"%s","generation":"%s","base":%s,"operation":%s}' "$1" "$generation" "$2" "$3"
}

first="$(send smoke-1 0 "$(operation setHr '{"setting":{"maxHr":190}}')")"
answer="$(api POST /api/operations "$first")"
expect_status 200 "the first operation" "$answer"
[ "$(field status "$answer")" = applied ] && [ "$(field version "$answer")" = 1 ] ||
  fail "the first operation was not applied as version 1: $(sed '$d' <<<"$answer")"
applied="$answer"
echo "ok: setHr applied, version 1"

answer="$(api POST /api/operations "$(send smoke-2 1 "$(operation setUnit '{"unit":"mi"}')")")"
expect_status 200 "the second operation" "$answer"
[ "$(field status "$answer")" = applied ] && [ "$(field version "$answer")" = 2 ] ||
  fail "the second operation was not applied as version 2: $(sed '$d' <<<"$answer")"
echo "ok: setUnit applied, version 2"

answer="$(api POST /api/operations "$first")"
[ "$answer" = "$applied" ] || fail "a retry did not get the first answer"
echo "ok: a retry gets the first answer"

answer="$(api GET /api/document)"
expect_status 200 "the document" "$answer"
[ "$(field version "$answer")" = 2 ] || fail "the document is not at version 2"
grep -q '"maxHr":190' <<<"$answer" || fail "the document lost maxHr"
grep -q '"unit":"mi"' <<<"$answer" || fail "the document lost the unit"
echo "ok: the document is at version 2 with both changes"

container="$(compose ps -q server)"
health=""
for _ in $(seq 1 30); do
  health="$(docker inspect --format '{{.State.Health.Status}}' "$container")"
  [ "$health" = healthy ] && break
  sleep 1
done
[ "$health" = healthy ] || fail "the container's health check says $health"
echo "ok: the container's health check passes"
echo "Smoke test passed"
