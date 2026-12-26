# Changelog

What is new in each release of Plan Says Run, newest first, and how to update to it.
In a version like 1.2.3, the last number goes up for fixes, the middle one for something new, and the first one when you have to do something by hand beyond the normal update.

## 1.1.0 - 2026-12-26

### New

- **Garmin and COROS (iPhone).** Connect a free [intervals.icu](https://intervals.icu) account in Settings, and your planned runs go to your watch, step by step with their paces. They stay up to date when your plan changes. Garmin gets the runs of the next seven days. COROS is experimental.

### Updating

Update phone and server together, on the same day.

1. [Back up](https://github.com/akosbeke/plan-says-run/blob/v1.1.0/docs/SELF_HOSTING.md#back-up) your server first. You need the backup if you ever want to go back.
2. [Update](https://github.com/akosbeke/plan-says-run/blob/v1.1.0/docs/SELF_HOSTING.md#update) the server and build the app again. Your data moves over by itself, and backup files you saved earlier still work.
3. If you use the app in a browser, sign in there once more.

Until both are updated, changes wait on the phone. An app that isn't updated yet only says that it can't reach the server.

## 1.0.1 - 2026-12-26

### New

- [A privacy page](https://plansays.run/privacy) that says what happens to your training and health data.

### Updating

Update in any order. The app and the server work as before.

## 1.0.0 - 2026-12-25

The first release of Plan Says Run, a free and open-source running coach.

### New

- **A plan for your goal.** Your first run/walk, a race up to 50 km, a base without a race, or an easy return after one. Every session says what it is for.
- **It adapts, but asks first.** When you miss runs, feel unwell, travel, or face heat or altitude, it suggests a change. You see it before it happens and can undo it.
- **On your Apple Watch.** Your runs appear in the Workout app, step by step, and finished runs come back into your plan through Apple Health.
- **Strength and other sports.** Leg day goes where it won't spoil your next hard run, and the plan makes room for a hike or a ride.
- **Your own server, if you want one.** It keeps your devices in sync, opens the app in any browser, and lets you connect an AI assistant that can change the plan after you say yes.
- **In English, German and Hungarian,** in kilometres or miles.

[Everything it does](https://github.com/akosbeke/plan-says-run/blob/v1.0.0/docs/FEATURES.md), and [a demo](https://demo.plansays.run) to try in your browser.

The iPhone app isn't in the App Store yet: [build it with a Mac and Xcode](https://github.com/akosbeke/plan-says-run/blob/v1.0.0/docs/SELF_HOSTING.md#build-the-iphone-app). Runs can't be recorded or imported in a browser.

### Updating

New here? [Set up a server](https://github.com/akosbeke/plan-says-run/blob/v1.0.0/docs/SELF_HOSTING.md) or build the app, and skip this part.

If you already run Plan Says Run from the branch `main`:

1. [Back up](https://github.com/akosbeke/plan-says-run/blob/v1.0.0/docs/SELF_HOSTING.md#back-up) your server.
2. Change to the releases, once: `git fetch origin`, then `git checkout release`.
3. [Update](https://github.com/akosbeke/plan-says-run/blob/v1.0.0/docs/SELF_HOSTING.md#update) the server and build the app again, both on the same day.
