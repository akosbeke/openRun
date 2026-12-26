# Plan Says Run server

An optional, self-hosted server for Plan Says Run: accounts by invite, sync of each runner's training between
their devices, and the app itself in any browser. The app works without it.

**To set one up, follow [Run your own Plan Says Run server](../../docs/SELF_HOSTING.md).** It covers
installing, HTTPS, connecting a phone, updates, backups, moving, troubleshooting and what the server
stores. This file is the reference behind it.

## Versions

The database upgrades itself when the server starts after an update. An upgrade can't be undone: an
older version refuses to start on the upgraded database, so going back means restoring a backup.
Version 1.0.1 and earlier don't refuse: they know the database only as `openrun.db`, so without the
backup they start empty.

The server has the release version of Plan Says Run. `/health`, the admin page, the start line in the
log and the assistants' connector show it. A build from `main` can add its commit, as in
`1.0.0+28247f5b`: Docker has no git history, so pass it in yourself with
`COMMIT=$(git rev-parse HEAD) docker compose up -d --build`.

Sync has its own version, which only goes up when what phone and server exchange changes. The server
and the app must both speak sync version 0.6.0 or later. An older app can't sync with this server, and
the app asks for an update of an older server.

### Data from before 0.2.0

Training saved by a server older than 0.2.0 can't be upgraded. The server then changes nothing and
stops, and Compose starts it again and again. `docker compose logs server` repeats this line:

```
The training data in /data is from an earlier test version of Plan Says Run and can't be upgraded. Move the folder away and start with an empty one.
```

`/data` is `./data` on the host. Move it away and start with an empty one (on Linux, make it writable
for uid 1000):

```
docker compose down
mv data data-old
mkdir data
docker compose up -d --build
```

The new log prints a setup link. Create the accounts again and connect each device again. A database
with accounts but no training upgrades as usual and keeps them.

## Start

Needs Docker with Compose and BuildKit (the default in current Docker; the build reads
`Dockerfile.dockerignore`). From `packages/server`, `docker compose up -d --build` builds and starts
it, and `docker compose logs server` shows the one-time setup link (`…/setup?code=…`) for the first
account, the admin. A restart before that prints a new link, and the old one stops working.

`docker-compose.caddy.yml` adds Caddy for HTTPS: set
`COMPOSE_FILE=docker-compose.yml:docker-compose.caddy.yml` in `.env`.

## Invite a runner

On the admin page (`/admin`), create an invite link and send it to the runner. It works once, for 48
hours. The runner opens it and picks a username and password.

## Connect a device

In the iPhone app, Settings, Your server connects it: the app opens `/authorize` on the server, the
runner signs in and presses Connect, and the app exchanges the code at `/api/token` for its own device
key. `scripts/smoke.sh` drives the same flow with curl. The runner can disconnect a device on their
account page (`/account`).

Changing the password on `/account` keeps every connected device. After changing a password that
leaked, also disconnect the devices on `/account`, and replace or remove the calendar link. A password
reset by the admin disconnects all devices and removes the calendar link.

## Calendar link

On `/account`, a runner can make a link to their sessions, `<PUBLIC_URL>/calendar/<secret>.ics`, and
subscribe to it in any calendar app. It follows the plan, but the calendar app decides how often it
looks: a change can take hours to show, and longer in Google Calendar.

- Anyone with the link can see the sessions, and when and how far the runner ran. It gives no heart
  rate, effort rating or notes, and nothing can be changed through it.
- It is in the language and time zone the runner's app last synced with.
- The page shows the address only once, and the database has only its hash. Each account has one link:
  replacing or removing it on `/account` ends the old address at once.
- A password change keeps the link. A password reset by the admin removes it, and a disabled account's
  link answers "not found".
- Deleting the training on the server keeps the link. The calendar is empty until new training is
  uploaded.
- Google Calendar loads the address from Google's own servers, so it only works if the server can be
  reached from the internet.
- The server's log shows `/calendar/…` in place of the address. The access log of a reverse proxy may
  hold it in full, so keep that log private or leave these paths out of it.

## The web view

A runner who signs in at `PUBLIC_URL` gets the app in the browser, with the same training as their
phone. A change goes through the same preview and reaches the phone at its next sync.

- The training stays in the page's memory and is gone when the tab closes. The browser keeps only the
  theme and the language, and a cookie that signs the runner in for 14 days.
- The page needs the server: it doesn't open without it, and a change made while the server is away
  waits until it is back. Closing the tab before that loses the change; the browser asks first.
- Runs are recorded and imported on the phone only. Your data in Settings has the export.
- A session can use `/api/` as a device key can. A change by session needs the server's own `Origin`.

The image has the web view built in. `npm start` serves it when `npm run build:server -w @plansays/app`
has made it.

## Languages

Pages are in English, Hungarian or German: the browser's language, or the app's when the app opens
them to connect. An assistant gets sentences, dates and numbers in the language the runner's app
last synced with, before that in the browser's from their first sign-in. English is used when
neither is known. The admin pages, first-run setup, the log, tool names and instructions for the
assistant are always English.

## Assistants

An AI assistant can connect to the server and read and change a runner's training. The server's
connector address is `<PUBLIC_URL>/mcp`. Each runner connects their own assistant and signs in with
their own account; the assistant never sees another runner's data.

### Add the connector

- **Claude Code:** `claude mcp add --transport http plan-says-run <PUBLIC_URL>/mcp`, then sign in when it
  asks.
- **Claude Desktop and claude.ai:** in Settings, Connectors, add a custom connector and paste the URL.
  The server must be reachable from the internet on port 443 (see below).
- **ChatGPT:** add an MCP server by URL in the custom connector setting (developer mode may be needed),
  and sign in when asked. The server must be reachable from the internet.
- **Gemini CLI:** add an entry with `httpUrl` set to the URL under `mcpServers` in its `settings.json`.

So far only Claude Code has been tried against this endpoint; other clients that follow the MCP
2025-11-25 spec should work.

Every client opens the server's sign-in page. The runner signs in and chooses, per category, what the
assistant may see and change, then presses Connect.

### Categories

| Category | Gives                                                                                                                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plan     | The plan, its weeks and sessions, and the log of changes. Change, for example: move or shorten sessions, ease off, plan a trip, change days or goal time, accept suggestions, undo a change. |
| Runs     | Recorded runs with splits and heart rate, and other workouts.                                                                                                                                |
| Fitness  | Current VDOT, race time estimates, VDOT history, best efforts and past plans.                                                                                                                |
| Profile  | Level, runs per week, age, heart rate and injury history.                                                                                                                                    |
| Strength | The strength sessions and their exercise checklists. Change: move them.                                                                                                                      |

A category set to none hides its tools from the assistant. Moving strength sessions works with Strength set to change alone.

### Changes

The assistant previews a change first, and nothing is saved until the runner agrees in the chat. A
confirmed change is saved on the server and lands on the phone at its next sync.

The Assistants group on `/account` lists every connected assistant with its categories, when it
connected and when it was last used. Disconnect ends its access at once.

### Reaching the server from the internet

Claude Desktop, claude.ai and the Claude mobile apps call the server from Anthropic's cloud, so the
server must be reachable on the internet over HTTPS on port 443, through a reverse proxy or a tunnel
(see Behind a reverse proxy), and `PUBLIC_URL` must be that address.

To allow only Claude, allow Anthropic's address ranges `160.79.104.0/21` and `153.61.208.0/20`. All
Anthropic customers share them, so they are not enough as the only protection.

## The data folder

Everything is in `./data`: `plansays.db`, and while the server runs its `plansays.db-wal` file. Copying
only `plansays.db` from a running server can lose recent changes, so stop it first. The
`plansays.db-shm` file is not needed in a backup.

After an older copy is put back, disconnect every device, so each connects again. A phone that is ahead
of the database notices it by itself and asks which training to keep, but one with an older app can
miss changes. The guide has the [steps](../../docs/SELF_HOSTING.md#restore-a-backup).

## Configuration

Set in the environment or a `.env` file beside `docker-compose.yml`:

| Variable      | Default                 | Meaning                                                                                              |
| ------------- | ----------------------- | ---------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`  | `http://localhost:8080` | The address clients and links use. Must be `https://` unless the host is `localhost` or `127.0.0.1`. |
| `PORT`        | `8080`                  | The port the server listens on (and Compose publishes).                                              |
| `DATA_DIR`    | `/data` in the image    | Where the database lives. Compose mounts `./data` there.                                             |
| `APP_DIR`     | the built web view      | Another folder with a build of the web view. For `npm start` only: Compose doesn't pass it on.       |
| `TRUST_PROXY` | `false`                 | Read the client's address from `X-Forwarded-For`. Only behind a proxy.                               |

## Disk space

There is no storage quota per account: each request is capped at 8 MB, except `POST /api/document` and
`POST /api/operations`, which are capped at 64 MB, but a runner can send as many as they like. Only invite runners you trust not to fill the disk, and watch the size of `./data`.

## Behind a reverse proxy

Put exactly one trusted proxy (Caddy, nginx, Traefik) in front for HTTPS, and set `TRUST_PROXY=true`.
The server takes the last `X-Forwarded-For` entry, the one your proxy adds; with more than one proxy in
the chain it would see a proxy's address.

The proxy must let requests of 64 MB through and pass on the client's address. For nginx, whose limit
is 1 MB by default:

```
location / {
    client_max_body_size 64m;
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

In `.env`, set `PUBLIC_URL` to the address the proxy serves and `TRUST_PROXY=true`. Keep the server's
own port closed to others (see
[Port 8080 on your network](../../docs/SELF_HOSTING.md#port-8080-on-your-network)).

Without `TRUST_PROXY` behind a proxy, every client has the proxy's address, so they all share one
rate-limit key for sign-in and token exchange. The same happens when many runners share one public
address (carrier-grade NAT).

## Health check and the app

`GET /health` answers `{"status":"ok","app":"plansays","server":"<sync version>","version":"<release>"}`;
see [Versions](#versions) for the two. The iPhone app calls `GET /health` and the `/api/` paths from the
origin `capacitor://localhost`, the only origin the server allows (CORS). A browser page on another
origin gets no CORS headers.

## Rate limits

- Sign-in allows 5 failed tries per 15 minutes per address and per username. Anyone can therefore lock a
  username out for 15 minutes by guessing wrong; it unlocks by itself. The setup link, invite links and the
  token exchange allow 5 failed tries per 15 minutes per address.
- At most 2 password checks run at once. Others get a "busy" page and can try again a moment later.

## What the admin can and cannot see

- The admin pages list accounts (username, created, last active, disabled) and invites. They never show
  training: no plans, runs or other data from the app.
- The admin can create a password-reset link for any runner. Using it sets a new password, ends all of
  that runner's sessions, disconnects every one of their devices and removes their calendar link. So
  taking an account over through a reset is visible to the runner: their devices stop syncing.
- Whoever runs the server can read the database file directly, training included. Only use a server
  run by someone you trust with that data.
