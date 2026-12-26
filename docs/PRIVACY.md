# Privacy

Plan Says Run is an open-source running coach without accounts, ads or tracking. Its developer
receives none of your data: there is no Plan Says Run service that the app reports to. This page says
what the app keeps, and where it goes when you connect something.

Last changed on 26 December 2026.

## On your device

- **What it keeps.** Your plan and settings, your answers in setup (such as age, injuries and race
  results), your logs, and the runs and activities you bring in, with their heart rate and route.
- **Where.** On your iPhone, or in your browser if you use the app there. If you back up your iPhone,
  the backup can include it.
- **Apple Health (iPhone).** If you allow it, the app reads your workouts, with heart rate, route and
  effort, and your date of birth to estimate your maximum heart rate. It writes nothing to Health, and
  never uses this data for advertising.
- **Apple Watch.** If you allow it, your planned workouts go to the Workout app on your Watch.
- **Calendar (iPhone).** If you turn it on, your sessions go to a calendar of their own in your calendar
  account, such as iCloud. This includes the time and distance of finished runs.

## intervals.icu, Garmin, COROS and Suunto

This connection is off until you connect it, and only the iPhone app has it.

- **What is sent.** Your planned runs of the next 14 days: the date, the name, a short description and the
  steps with their paces. If intervals.icu has no threshold pace for your running, the app adds the one
  from your plan. Your finished runs, heart rate and routes are not sent.
- **What is read.** Your name and athlete number there, your calendar from today to a year ahead, your
  running threshold pace, and whether a Garmin, COROS or Suunto watch is connected. The app uses the
  calendar to find the workouts it added. It never changes or removes your other entries.
- **Where it goes next.** intervals.icu passes your planned workouts on to Garmin, COROS or Suunto if you
  connected them there. What these services do with your data is up to their own privacy policies.
- **The access.** You sign in on the page of intervals.icu, so the app never sees your password. The
  access it gets is kept in the Keychain of your iPhone, and goes only to intervals.icu.
- **Disconnecting.** The app removes its upcoming workouts from intervals.icu and gives up the access.
  If the access has already ended it can't, and tells you. Workouts of past days stay there until you
  delete them. You can also take the access away in the settings of intervals.icu.

## Your own server and an assistant

- **A server.** If you connect one, your training is kept there too, so that your devices show the
  same. Whoever runs that server can reach what is on it. The developer of Plan Says Run can't, unless
  they run it.
- **An AI assistant.** If you connect one to your server, it gets what you allow it to see: your plan,
  runs, fitness, profile or strength sessions. It then goes to the company behind that assistant, under
  its privacy policy.
- **A calendar link.** Whoever has the link can see your sessions. You can replace or remove it.

## This website and the demo

- **No cookies and no analytics.** The website and the demo use neither. Cloudflare hosts both, and
  handles technical data such as your IP address to deliver them.
- **The demo.** It shows an example runner. What you change there stays in your browser.
- **GitHub.** The code, the downloads and the reports of problems are on GitHub, under GitHub's own
  privacy policy.

## Seeing and deleting your data

- **Export.** Under Your data in Settings you get everything as one file.
- **Delete.** Delete my data in the same place removes it all from the device. The app then also removes
  its upcoming workouts from intervals.icu and its calendar, as soon as it can.
- **On a server.** A connected server keeps its copy until it is deleted there.

## Questions

Ask in [an issue on GitHub](https://github.com/akosbeke/plan-says-run/issues). Issues are public, so
leave out anything about your health. If this page changes, the date at the top changes with it, and
[its history](https://github.com/akosbeke/plan-says-run/commits/main/docs/PRIVACY.md) shows what is
different.
