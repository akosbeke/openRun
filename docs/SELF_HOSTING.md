# Run your own Plan Says Run server

The server is optional: the app works without it. It keeps each runner's training in sync between
their devices, opens Plan Says Run in any browser, and lets an AI assistant read and change the plan.

This guide goes from nothing to a connected phone, then covers updates, backups, moving and
troubleshooting. You need to be able to use a terminal; you don't need to know Docker. For
assistants, settings, limits and the technical details, see the
[server reference](../packages/server/README.md).

This guide follows the newest [release](https://github.com/akosbeke/plan-says-run/releases). Back up
before each update.

## What you need

- A computer that stays on: a home server, a NAS that runs Docker, a small rented server or a
  64-bit Raspberry Pi. The server itself is small, but give it at least 512 MB of free memory: each
  password check takes about 128 MB for a moment, and two can run at once.
- [Docker](https://docs.docker.com/engine/install/) with Compose 2.24.4 or later
  (`docker compose version` shows it), and Git.
- An address that starts with `https://`. The iPhone app accepts nothing else. Step 2 shows three
  ways to get one. Use a name that no other service shares, also not on another port: a browser sends
  the sign-in of Plan Says Run to every service with that name.
- To use it on a phone, the iPhone app; a browser needs nothing. It isn't in the App Store yet, so for now you need a Mac with Xcode to
  [build it](#build-the-iphone-app).

On Linux, Docker needs root rights. Put `sudo` in front of every `docker` command in this guide, or
[let your user run Docker](https://docs.docker.com/engine/install/linux-postinstall/), which gives
that user root rights on the machine.

To only look at the server on your own computer, skip step 2. It then runs at
`http://localhost:8080`, where a phone can't reach it.

## 1. Get the files

```
git clone -b release https://github.com/akosbeke/plan-says-run.git
cd plan-says-run/packages/server
```

The branch `release` always holds the newest release. `main` holds what is being worked on.

Run every later command from this folder, `packages/server`.

On Linux, make the folder for the data and let the server write to it (it runs as user 1000):

```
mkdir data
sudo chown 1000:1000 data
```

## 2. Choose the address

Pick one. Each one ends with a file named `.env` in `packages/server`.

| Way                                          | Good when                                                     | Assistants in the cloud (claude.ai, ChatGPT) |
| -------------------------------------------- | ------------------------------------------------------------- | -------------------------------------------- |
| [A domain, with Caddy](#a-domain-with-caddy) | You have a domain, and the internet can reach your machine    | Work                                         |
| [Tailscale](#tailscale)                      | Only your own devices need the server                         | Don't work, unless you use Funnel            |
| [Cloudflare Tunnel](#cloudflare-tunnel)      | You have a domain on Cloudflare and can't or won't open ports | Work                                         |

If you already run a reverse proxy such as nginx or Traefik, see
[Behind a reverse proxy](../packages/server/README.md#behind-a-reverse-proxy) and write the `.env`
file from there.

### A domain, with Caddy

Caddy is a small web server that gets and renews the HTTPS certificate by itself. It is included as a
second Compose file.

1. At your domain provider, point a name such as `run.example.com` to your machine's public address.
2. Make ports 80 and 443 reachable from the internet. At home, forward both on your router.
3. Write `.env`, with your own name:

```
PUBLIC_URL=https://run.example.com
COMPOSE_FILE=docker-compose.yml:docker-compose.caddy.yml
```

On Windows, put `;` in place of the `:` between the two file names.

Only Caddy is then reachable from outside; port 8080 stays closed.

### Tailscale

[Tailscale](https://tailscale.com) connects your own devices in a private network. No port is opened
and you need no domain. Every phone that syncs needs the Tailscale app, signed in and turned on.

1. Install Tailscale on the machine and on the phone.
2. In Tailscale's admin console, on the DNS page, select Enable HTTPS. Your machine's name then
   appears in a public list of certificates, so don't use a name that should stay private.
3. On the machine, run `sudo tailscale serve --bg --https=443 localhost:8080`. It prints the address, such
   as `https://my-server.example.ts.net`. On a Mac, leave out `sudo`.
4. Write `.env` with that address:

```
PUBLIC_URL=https://my-server.example.ts.net
TRUST_PROXY=true
```

Assistants that run in the cloud can't reach this address. `sudo tailscale funnel --bg --https=443 localhost:8080` in
place of step 3 opens it to the internet; see [Tailscale Funnel](https://tailscale.com/kb/1223/funnel)
for what has to be allowed first.

### Cloudflare Tunnel

A tunnel connects your machine to Cloudflare from the inside, so you open no ports. Cloudflare
decrypts the traffic on its way, so it could read the training that passes through.

1. In the Cloudflare dashboard, open Networking, Tunnels and select Create Tunnel. Install
   `cloudflared` on the machine with the commands it shows.
2. On the tunnel, under Routes, select Add route, Published application. Enter the hostname, such as
   `run.example.com`, and the service URL `http://localhost:8080`.
3. Write `.env`:

```
PUBLIC_URL=https://run.example.com
TRUST_PROXY=true
```

### Port 8080 on your network

With Tailscale, Cloudflare Tunnel or your own proxy, the server also answers on port 8080, without
HTTPS, to everyone who can reach the machine. On Linux, Docker opens that port past a `ufw` firewall.
If the proxy or tunnel runs on the same machine, close the port to others: create a file named
`docker-compose.override.yml` with

```
services:
  server:
    ports: !override
      - '127.0.0.1:8080:8080'
```

Compose reads it by itself. This matters most on a rented server, and with `TRUST_PROXY=true`: someone
who goes around the proxy can pretend to have another address and so avoid the limit on password tries.

## 3. Start it

```
docker compose up -d --build
docker compose logs server
```

The first start builds the server and takes a few minutes. The log then shows:

```
Plan Says Run server 1.0.0 listening on port 8080 for https://run.example.com
No account yet. Open this link once to create the admin: https://run.example.com/setup?code=…
```

Open the link and create the first account. It becomes the admin. Until you do, anyone who has the
link can, so don't share the log. A restart prints a new link and the old one stops working.

The server starts again by itself after a crash or a reboot, as long as Docker starts with the
machine.

## 4. Connect your phone

1. On the phone, open `https://run.example.com/health` in the browser, with your own address. It
   should show `{"status":"ok","app":"plansays",…}`. If it doesn't, see
   [Troubleshooting](#troubleshooting).
2. In the app, open Settings, Your server, Connect a server, and enter the address.
3. Sign in on the server's page and press Connect.

If both the phone and the server have training, the app asks which to keep, and saves the other one as
a file first.

## 5. Open it in a browser

Open your address, such as `https://run.example.com`, on any computer or phone and sign in. You get
Plan Says Run with the same training, and can change the plan there. Nothing of it stays in the browser when
you close the tab, but on a computer you share, also sign out: Settings, Account page, Sign out.

Without an iPhone, this is all you need: skip step 4 and set up a plan here. Runs can't be recorded or
imported in a browser yet.

## 6. See your sessions in a calendar

On `<your address>/account`, under Calendar link, select Make a link. Copy the address, which is shown
only once, and subscribe to it in your calendar app. Changes can take hours to show there, and longer in
Google Calendar. Google Calendar also needs a server that can be reached from the internet, so it doesn't
work with an address that is only in your Tailscale network.

Anyone with the link can see your sessions, and when and how far you ran. If it got into the wrong hands,
replace or remove it on the same page: the old one stops working at once. Use the link or
Calendar in the iPhone app's Settings, not both, or you see each session twice.

The calendar is in the language and time zone your app last synced with. If you delete your training on
the server, the link stays, and the calendar is empty until new training is uploaded.

## 7. Invite others

On `<your address>/admin`, create an invite link and send it to one person. It works once, for 48 hours.
Before you do, read [What the server stores](#what-the-server-stores-and-who-can-see-it): you
could read their training.

## Back up

Everything is in the folder `data`: accounts, training and the history of changes. Stop the server
while you copy it, so the copy is complete:

```
docker compose stop
sudo cp -a data "data-backup-$(date +%F-%H%M)"
docker compose start
```

On a Mac, leave out `sudo` here and under Restore. The phones keep working meanwhile and sync later.

Then copy the backup to another machine: a copy on the same disk doesn't survive a broken disk. Keep
it as safe as the server, because it holds everyone's training. Back up `.env` too.

As a second safety net, each runner can export their own training in the app, under Settings.

## Update

What is new, and whether to update the server or the app first, is in the
[release notes](https://github.com/akosbeke/plan-says-run/releases). Your version is at the bottom of
Settings in the app, and for the server on `/admin` and `/health`.

1. Back up, as above.
2. Note the version you have, in case you need to go back: `git describe --tags --always`
3. Only if you set the server up before version 1.0.0, change to the releases once:
   `git fetch origin`, then `git checkout release`.
4. Only if you set the server up while the app was called openRun, stop it under its old name:
   `docker compose -p openrun down`. Your training is in the `data` folder and stays.
5. Get the new version and start it:

```
git pull
docker compose up -d --build
docker compose logs server
```

The database upgrades itself at the start. Update the app too (get the new files and build it again): when one side is too old, the app says
which one to update, and changes wait on the phone until then.

An app of version 1.0.1 or earlier can't tell this about a newer server: it only says that it can't reach
it. Its changes wait too.

**To go back,** an older server can't open an upgraded database, so you need the backup as well. Without
it, version 1.0.1 or earlier starts empty. Run
`git checkout` with the version you noted, such as `git checkout v1.0.0`, then follow [Restore](#restore-a-backup). A newer app may ask for
a newer server until you update again. To go back to a version from when the app was called openRun, first
run `docker compose -p plan-says-run down`. To follow new versions again later, run
`git checkout release`.

## Restore a backup

A backup is older than the phones. A phone with newer changes notices that and asks which training to
keep, but only when both the server and its app are from after this check was added. With an older
one, it could show "Up to date" while runs are missing. So step 3 disconnects every phone and
assistant and signs out every browser, and each connects again.

1. Stop the server and set the current data aside. Don't delete it yet.

```
docker compose down
sudo mv data "data-old-$(date +%F-%H%M)"
```

2. Put the backup in its place, with the name of your backup:

```
sudo cp -a data-backup-2026-01-31-0900 data
```

3. Disconnect every device and assistant, and sign out every browser. This changes no training:

```
docker compose run --rm server node -e "new (require('node:sqlite').DatabaseSync)(['/data/plansays.db', '/data/openrun.db'].find((f) => require('node:fs').existsSync(f))).exec(\"UPDATE devices SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ') WHERE revoked_at IS NULL; DELETE FROM sessions\")"
```

4. Start the server:

```
docker compose up -d --build
```

5. On each phone, open Settings, Your server. If it doesn't say "Disconnected" yet, select Sync now.
   Then select Connect, or Connect a server and enter the address again. The app asks which training
   to keep:
   - **You restored because the server or its disk broke:** start with the phone that has the newest
     training and keep **This phone's**. The server then has everything again. On the same runner's
     other devices, keep **The server's**.
   - **You restored to get older training back:** keep **The server's** on every device. Keeping This
     phone's would replace the backup.

   The training that isn't kept is saved as a file first.

6. Connect the assistants again.

Each runner has to do steps 5 and 6 for their own devices, so tell them.

The accounts are also as they were on the day of the backup. Passwords changed since then are the old
ones again, and accounts you disabled or deleted since are back. Check the list
on `/admin`, and revoke open links you don't recognise: invite links used since the backup may work
again. Runners who joined after the backup have no account any more. Send them a new invite; when they
connect, their phone uploads its training.

Calendar links are also those of that day: one that was replaced or removed since works again, and a newer
one doesn't. Whoever replaced theirs should replace it again on `/account`, and whoever removed theirs
should remove it again.

## Move to another machine

1. Open the app on every device and wait for "Up to date". Then run `docker compose down` on the old
   machine and leave it off: two running copies would drift apart.
2. On the new machine, install Docker and Git and do step 1 of this guide, without making `data`.
3. Copy `data`, `.env` and, if you made one, `docker-compose.override.yml` from the old
   `packages/server` to the new one. On Linux, then run `sudo chown -R 1000:1000 data`.
4. Point the address to the new machine.
   - Domain: change the DNS entry and, at home, the port forwarding.
   - Tailscale: in the admin console, remove or rename the old machine and give the new one its old
     name. Then run the `tailscale serve` command from step 2 of this guide on the new machine.
   - Cloudflare Tunnel: run the same tunnel's `cloudflared` command on the new machine, and remove it
     from the old one.
5. Run `docker compose up -d --build`.

**With the same address,** the phones and assistants go on by themselves.

**With a new address,** change `PUBLIC_URL` in `.env` before step 5. On each phone, open Settings, Your
server, select Disconnect, then connect to the new address. Start with the phone that has the newest
training and keep **This phone's**; on the same runner's other devices, keep **The server's**. Connect
the assistants again with the new address. Calendars don't follow either: replace the calendar link on
`/account` and subscribe to the new one.

## Troubleshooting

Start with these two:

```
docker compose ps
docker compose logs --tail 50 server
```

`docker compose ps` should say `healthy`. In the log, each line is one request with its `path` and
`status`. If you open a page and no line appears, the request never reached the server.

### The server doesn't start

If the container restarts again and again, the log says why:

| The log says                                                             | Do this                                                                                                        |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL must start with https://…`                                   | Use an `https://` address. `http://` works only for `localhost`.                                               |
| `PUBLIC_URL is not an address`                                           | Add `https://` in front.                                                                                       |
| `PUBLIC_URL must be a bare origin`                                       | Remove everything after the name. The server needs its own name; it can't run under a path such as `/plansays`. |
| `holds both plansays.db and openrun.db`                                   | `openrun.db` is the database's name up to version 1.0.1. It is there again when an older version ran on the data after the update. Move the one you don't want to keep out of `data`, together with its `-wal` and `-shm` files. |
| `openrun.db is still in use`                                             | A server from before the update still runs on the same data. Stop it, then start this one again. |
| `unable to open database file`                                           | The server can't write to `data`. On Linux: `sudo chown -R 1000:1000 data`                                     |
| `The database is at version …, newer than this server`                   | You went back to an older version. Update again, or see [Update](#update) for going back.                      |
| `The training data in /data is from an earlier test version of Plan Says Run…` | See [Data from before 0.2.0](../packages/server/README.md#data-from-before-020).                               |

After you change `.env`, run `docker compose up -d`. A restart alone doesn't read it.

If Docker says that a port is already in use, another program has it. For 8080, set another one with
`PORT=8090` in `.env` and use that number everywhere this guide says 8080. For 80 or 443, you probably
already have a web server: use it as the proxy in place of Caddy.

### The address doesn't open

- **It works on the machine but not on the phone.** Check with
  `curl https://run.example.com/health` from outside your network, for example with the phone on
  mobile data.
- **Caddy has no certificate.** `docker compose logs caddy` says why. Usually the name doesn't point to
  your machine yet, or port 80 or 443 isn't forwarded. Some internet providers don't give you a public
  address of your own; use Tailscale or a tunnel then.
- **The page says 502 or Bad Gateway.** The proxy works, but the server behind it doesn't answer. See
  whether it is running and whether the proxy uses the right port.
- **With Tailscale,** the phone needs the Tailscale app turned on.

### The app doesn't connect or sync

| What you see                                                                                    | Do this                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "No Plan Says Run server answered at this address."                                                   | Open `/health` at the address in the phone's browser. If that works, check for a typo in the app.                                                                  |
| "Form refused" on the server's page                                                             | The address in the browser differs from `PUBLIC_URL`. They must be the same, including `www` and the port.                                                         |
| "Too many tries"                                                                                | Wait 15 minutes. If it happens to everyone at once behind a proxy, set `TRUST_PROXY=true`.                                                                         |
| "Update your Plan Says Run server" or "Update Plan Says Run"                                                | Update the side it names.                                                                                                                                          |
| "Can't reach the server" or "Your server couldn't be reached", but `/health` opens on the phone | Your proxy may refuse large requests. Allow 64 MB; nginx allows only 1 MB unless you set `client_max_body_size 64m`.                                               |
| "It's too large for your server" or "Your training is too large for this server"                | It is over the server's own limit of 64 MB. A proxy setting doesn't change that.                                                                                   |
| "Can't sync" after you restored a backup                                                        | The phone is ahead of the server. Select Disconnect, then connect again and keep This phone's.                                                                     |
| "You're signed out, so nothing is saved here anymore." in the browser                           | Sign in again. A sign-in lasts 14 days, and ends earlier when you sign out in another tab or change the password.                                                  |
| "Disconnected"                                                                                  | The device was removed on `/account`, the password was reset, or the server was restored: connect again. If that fails, the admin disabled or deleted the account. |

### Passwords and links

- **The setup link doesn't work.** Run `docker compose restart server`, then use the last link in
  `docker compose logs server`.
- **A runner forgot their password.** On `/admin`, make a password-reset link for them. Using it
  disconnects all their devices and removes their calendar link.
- **You forgot the admin password.** There is no way to reset it yet. Your phone keeps syncing and has your
  training, but you can't invite or manage runners. Keep this password in a password manager.

## What the server stores, and who can see it

**It stores,** in `data/plansays.db` (`data/openrun.db` up to version 1.0.1; the first start after the update renames it):

- Each runner's training: plans and past plans, runs with their distance and heart rate over time (no map or route), other
  workouts, fitness history, and profile details such as age, heart rate settings and injury history.
- The history of changes to it. A run deleted in the app stays in this history until the account is
  deleted or its training on the server is replaced.
- Usernames, passwords as a hash (not readable), connected devices and assistants with when they were
  last used, open invite links and calendar links as a hash, and each runner's time zone and language.

The log holds the time each request took, its path and the number of the account. It holds no training and no
passwords, and leaves out the secret part of a calendar link. Your proxy may keep its own log, and that one
may hold the full address of a calendar link: keep it private.

**Who can see what:**

- **You, who run the server,** can read all of it by opening the file. It isn't encrypted. The admin
  pages don't show training, but that is no protection against the person who owns the machine.
- **A runner** sees only their own training.
- **Anyone with a runner's calendar link** sees that runner's sessions, and when and how far they ran, but
  no heart rate or notes.
- **An assistant** sees only what its runner allowed. What it reads goes to the company behind the
  assistant.
- **Anyone who gets a backup** can read all of it.
- **Cloudflare,** if you use its tunnel, handles the traffic unencrypted. Tailscale and Caddy don't pass it to
  anyone.

The server sends nothing to the makers of Plan Says Run: no statistics, no crash reports. When an assistant
connects, the server may fetch that assistant's public description from its website.

**Deleting:** a runner can delete their account and all its training on `/account`, and the admin can
delete any other account on `/admin`. The admin account can't be deleted: to remove it, stop the server
and delete the `data` folder, which removes everyone's training. Backups still hold it until you delete them. Training on the phone
stays.

## Build the iPhone app

Until Plan Says Run is in the App Store, you build the app on a Mac with Xcode, [Node](https://nodejs.org) 24
and an Apple account.

1. Get the files as in step 1 of this guide. In the top folder, `plan-says-run`, run:

```
npm ci
npm run ios:sync
```

2. Create the file `packages/app/ios/App/Signing.local.xcconfig` with your Apple team's ID and a name
   for the app that nobody else uses:

```
DEVELOPMENT_TEAM = ABCDE12345
PRODUCT_BUNDLE_IDENTIFIER = run.plansays.app.yourname
```

3. Open `packages/app/ios/App/App.xcodeproj` in Xcode, choose your connected iPhone at the top and
   press Run.

After an update, run `git pull` and do steps 1 and 3 again.
