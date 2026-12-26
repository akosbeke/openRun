# Export format

Plan Says Run keeps your data on your device. "Export everything" and "Export runs", under "Your data" in Settings, write it to two files you can open
without Plan Says Run:

| File                          | What it holds                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| `plan-says-run-YYYY-MM-DD.json`     | Everything Plan Says Run keeps: plans, past plans, logs, fitness history, runs with tracks, activities. |
| `plan-says-run-runs-YYYY-MM-DD.csv` | One row per run, for a spreadsheet. A summary of the runs in the JSON, without tracks.            |

`YYYY-MM-DD` is the local date of the export, for example `plan-says-run-2026-12-16.json`.

This page describes both. An example is in
[`packages/app/src/lib/export/example-export.json`](../packages/app/src/lib/export/example-export.json).
It holds invented data, with most optional fields filled in (not `racePlanId`, which needs a recovery
plan). Its one outdoor run has a track cut to 12 points to keep the file short, so its distance and
`bests` don't match its track. The example is reformatted for reading, so its runs
span several lines; in a real file each run is on one line.

## Versions

The JSON has `"format": "plansays-export"` and a `"version"`, now `7`. Plan Says Run reads version 5 and newer
versions up to its own; versions 1 to 4 were test versions.

The rules for versions:

- Every change to the format gets a new version, also an added optional field. A reader can then
  trust a version number to mean one exact layout.
- Check `format` and `version` before you read anything else. If `version` is higher than the
  one you wrote your code for, stop or read with care.
- Plan Says Run itself reads its own version and older ones from version 5 on. It refuses a newer file and a
  file of a test version (see [Restoring](#restoring)).
- A new kind of change, name of a run or reason code is a change to the format too, although no field is
  added: a reader that doesn't know it can't read the file.

| Version | What it added                                                     |
| ------- | ----------------------------------------------------------------- |
| `5`     | The first version that later versions of Plan Says Run read.      |
| `6`     | [`startTimes`](#starttimes), and the `missing` kind `startTimes`. |
| `7`     | A run or strength session [moved](#plans) to another week.        |

## Conventions

- Units are metric and named in the field: `distanceM` is metres, `movingS` is seconds, `kph` is
  kilometres per hour. Paces are seconds per kilometre. The unit setting (`km` or `mi`) changes
  how the app shows values and the unit new plans are built in, such as whole miles for a run.
  Stored values stay metric.
- Dates are ISO: `2026-12-15` for a day, `2026-12-15T07:00:00.000Z` for an instant (UTC).
  In a file to restore, an instant may also have an offset, such as `+01:00`, but not leave out the
  zone.
- A field marked optional is left out when it has no value. It is never `null`, with the three
  exceptions marked below (`settings.unit`, `settings.language` and `training`).
- The file is UTF-8 JSON. Each run and each activity is on one line of its own, so a large file can be
  read line by line.
- What Plan Says Run names itself is stored as a code, not as a text: a planned run has a `nameId`, a change a
  `note`. The other sessions are named by their `kind`. The app shows all of it in the runner's
  language. A `name` is only what the runner typed.
- There are no GPS positions. A track holds time, distance and heart rate only.

## Top level

The fields come in this order.

| Field        | Meaning                                                                                                                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`     | Always `"plansays-export"`. `"openrun-export"` in files up to app version 1.0.1, which can still be restored.                                                                                                                                      |
| `version`    | Format version, a whole number.                                                                                                                                                                                                                   |
| `exportedAt` | When the file was written, as an instant.                                                                                                                                                                                                         |
| `appVersion` | The Plan Says Run version that wrote it. A build between releases adds `+` and its commit. It is information only.                                                                                                                                |
| `settings`   | The runner's settings.                                                                                                                                                                                                                            |
| `training`   | The current plan, its history and what follows it. `null` when no plan is stored, when it could not be read (`missing` then says `plan`), or when stored files failed to load (`missing` then says `storedFiles`, so don't read it as "no plan"). |
| `pastPlans`  | Finished and abandoned plans, newest first.                                                                                                                                                                                                       |
| `fitness`    | The fitness (VDOT) history, oldest first.                                                                                                                                                                                                         |
| `startTimes` | Optional. The start times the runner gave to sessions, see [`startTimes`](#starttimes). Left out when there are none.                                                                                                                             |
| `runs`       | Every stored run, newest first, each with its `track`.                                                                                                                                                                                            |
| `activities` | Every stored activity, newest first.                                                                                                                                                                                                              |
| `missing`    | What could not be read and is not in the file. Empty for a complete export.                                                                                                                                                                       |

`missing` is last because lost tracks are only found while the runs are written.

### `settings`

| Field       | Meaning                                                                                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unit`      | `"km"`, `"mi"`, or `null` when the runner never chose one.                                                                                                                                       |
| `theme`     | `"system"`, `"light"` or `"dark"`.                                                                                                                                                               |
| `language`  | Optional. The language the runner chose, as a language tag: `"en"`, `"hu"` or `"de"`; `null` when the app follows the device. Left out when it isn't known, as in earlier files. A restore then keeps the setting of the device, also for a tag it doesn't know. |
| `heartRate` | Optional parts: `birthDate` (date), `maxHr` (bpm), `restHr` (resting bpm, 30-100; 60 is used when it is missing), `limits` (four numbers: the upper bpm of zones 1-4). `{}` when nothing is set. |

### `training`

| Field           | Meaning                                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`            | The id this plan gets in `pastPlans` once it is finished.                                                                                                                                                                                          |
| `plan`          | The current plan (see [Plans](#plans)).                                                                                                                                                                                                            |
| `history`       | Changes that can be undone, newest first, at most 20. Each has `id`, `note` (what changed, see [Changes](#changes)), `appliedAt` (instant) and `before` (the whole plan before the change).                                                        |
| `fallback`      | `true` when the current plan is an open-ended base plan that started because nothing else was lined up.                                                                                                                                            |
| `goalDismissed` | `true` when the runner dismissed the prompt to set a goal during a fallback plan.                                                                                                                                                                  |
| `next`          | Optional. The plan that follows the current one: `id` (the id it will get), `plan`, and `linedUp` (`true` when it is the plan the runner lined up, `false` when Plan Says Run built it, e.g. the recovery after a race).                                 |
| `linedUp`       | Optional. The request the runner lined up for after the current plan. It is a plan request (see below), not yet a plan.                                                                                                                            |
| `raceResult`    | Optional. The goal-race result, kept while the race plan or the recovery after it is the current plan, as `{ distanceM, timeS, date, source? }`. `source` is `"timeTrial"`, `"tuneUp"` or `"training"`; without it the runner typed the result in. |
| `racePlanId`    | Optional. While a race's recovery plan is current, the id the race plan gets in `pastPlans`.                                                                                                                                                       |

#### Changes

A `note` says what a change did: a `kind` and the values its text needs. The definition is `ChangeNote`
in [`packages/engine/src/changenote.ts`](../packages/engine/src/changenote.ts). Dates are days,
`session` is a `nameId` (see [Plans](#plans)) and `type` is one of the types of
[Activities](#activities). A `date` beside a `session` is the day of that session.

| `kind`              | Other fields                                                     | The change                                         |
| ------------------- | ---------------------------------------------------------------- | -------------------------------------------------- |
| `move`              | `session` (or `"strength"`), `fromDate`, `toDate`                | A session was moved to another day.                |
| `movedToRunDay`     | `session`, `fromDate`, `toDate`                                  | A session was moved to the day its run was done.   |
| `shorten`           | `session`, `date`, `target`: `{ metres, unit }` or `{ seconds }` | A run was shortened.                               |
| `easeOff`           | `start`, `days`                                                  | Some easier days.                                  |
| `goAway`            | `start`, `end`, `running` (`"none"` or `"easy"`)                 | A trip.                                            |
| `days`              | `from`                                                           | Other running days.                                |
| `style`             | `from`                                                           | Another plan style.                                |
| `unit`              | `from`, `unit`                                                   | The plan was rebuilt in the other unit.            |
| `tuneUp`            | `date`, `distanceM`, optional `name` (typed by the runner)       | A tune-up race was added.                          |
| `goalTime`          | optional `timeS`                                                 | The goal time was set, or cleared without `timeS`. |
| `easeBackIn`        |                                                                  | The plan eases back in after missed training.      |
| `pacesFromTraining` |                                                                  | Paces were updated from training.                  |
| `addActivity`       | `date`, `type`                                                   | A planned activity was added.                      |
| `removeActivity`    | `date`, `type`                                                   | A planned activity was removed.                    |
| `hotDay`            | `date`, `value`, `unit` (`"C"` or `"F"`)                         | A day was marked as hot.                           |
| `notHot`            | `date`                                                           | A day is no longer marked as hot.                  |
| `altitude`          | `start`, `end`, `value`, `unit` (`"m"` or `"ft"`)                | A stay at altitude.                                |
| `raceTime`          | `distanceM`, `timeS`, optional `source` (as in `raceResult`)     | Paces were updated from a race time.               |
| `shortenAfter`      | `session`, `date`, optional `type` (the activity's)              | A run was shortened after an activity.             |
| `easeAfter`         | `session`, `date`, optional `type` (the activity's)              | A run was made easy after an activity.             |

The `value` of `hotDay` and `altitude` is what the runner typed, in the `unit` beside it. It is the
exception to metric values. The `target` of `shorten` is in metres; its `unit` (`"km"` or `"mi"`) only
says how to show it.

### `pastPlans`

Each entry holds `id`, `plan`, `history` (as in `training`), `outcome` (`"completed"` or
`"abandoned"`), `archivedAt` (instant), and optionally `raceResult` and `end`. `end` is the day an
open-ended base plan stopped because its follower took over. The `plan` is stored whole, so it
still has weeks after `end`; ignore them.

### `fitness`

One entry each time the fitness value changed.

| Field    | Meaning                                                                                                                                                                                                                                                                                                                                |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `date`   | The day it took effect.                                                                                                                                                                                                                                                                                                                |
| `vdot`   | The VDOT value (Daniels), a number.                                                                                                                                                                                                                                                                                                    |
| `cause`  | `{ "kind": "plan", "planKind": ... }` a plan started; `{ "kind": "change", "note": ..., "changeId": ... }` an applied change (`note` as in [Changes](#changes); `changeId` matches a `history` entry `id`); `{ "kind": "raceResult" }` a race result recalibrated the recovery. `planKind` is `race`, `runWalk`, `base` or `recovery`. |
| `basis`  | Optional. The race result it was computed from, `{ distanceM, timeS, date, source? }`. Without it, the value was estimated from the runner's level.                                                                                                                                                                                    |
| `seeded` | Optional, `true`. The entry was rebuilt from older plans when the log was first created, so its date is approximate.                                                                                                                                                                                                                   |

### `startTimes`

An object with the time of day the runner gave to a session, such as
`{ "2026-12-16-race-1": "10:00" }`. A time is `HH:MM`, from `00:00` to `23:59`, in the local time of
wherever the runner is. A session without an entry has no start time.

The key is the id the session has on the day it was planned for, and it starts with that day as an
ISO date. A session keeps its key when it moves: for one with `movedFrom`, put that date in place of
the date its `id` starts with. The times are of the sessions of the current plan and of past plans. A
time can also stay without a session, when a change took the session out of the plan. When the next
plan becomes the current one, the times from its first day on are removed.

## Runs

Each element of `runs` is one run and sits on one line.

| Field          | Meaning                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Unique id (see [Ids](#ids)); it is what `log[].runId` points at.                                                                                                                                                                                                                                                                                                                                        |
| `source`       | `{ bundleId, app? }`: the app that recorded the run. `app` is its name; it is left out exactly for Apple's own apps, whose `bundleId` starts with `com.apple.`.                                                                                                                                                                                                                                         |
| `start`, `end` | Instants.                                                                                                                                                                                                                                                                                                                                                                                               |
| `date`         | The local day the run ended.                                                                                                                                                                                                                                                                                                                                                                            |
| `location`     | `"outdoor"` or `"indoor"`.                                                                                                                                                                                                                                                                                                                                                                              |
| `distanceM`    | Distance in metres.                                                                                                                                                                                                                                                                                                                                                                                     |
| `movingS`      | Moving time in seconds.                                                                                                                                                                                                                                                                                                                                                                                 |
| `elapsedS`     | Elapsed time in seconds, pauses included.                                                                                                                                                                                                                                                                                                                                                               |
| `ascentM`      | Optional. Total ascent in metres, from Apple Health. Absent when Health has none, which is usual for indoor runs.                                                                                                                                                                                                                                                                                       |
| `descentM`     | Optional. Total descent in metres, as above.                                                                                                                                                                                                                                                                                                                                                            |
| `effort`       | Optional. The Watch's effort rating, 1 to 10.                                                                                                                                                                                                                                                                                                                                                           |
| `steps`        | Optional. The workout steps the Watch recorded, each `{ durationS, distanceM }`.                                                                                                                                                                                                                                                                                                                        |
| `planned`      | Optional. The planned session this run was matched to: `nameId` (as in [Plans](#plans)), `where` (`"treadmill"` or `"outdoors"`), `reps` (each `{ band: { minKph, maxKph }, kph? }`, `kph` is the speed done), `repUnit` (optional, `"mi"`: the speeds were typed in mph), `shape` (optional: bars `{ weight, effort, rest }` of the workout's outline, with `effort` 1 to 5 unlike the run's 1 to 10). |
| `bests`        | Derived, for analysis. Best efforts over 1 km, 1 mile, 5 km, 10 km, half marathon and marathon: `{ distanceM, timeS }`. Empty for indoor runs and runs without a track, and when the track is too short for any of these distances.                                                                                                                                                                     |
| `track`        | The track, below.                                                                                                                                                                                                                                                                                                                                                                                       |

### `track`

A list of points, about one per 5 seconds of moving time. The list is empty for a run that never had
a track (for example an indoor run) and when a track could not be read (see `missing`).

| Field | Meaning                                                            |
| ----- | ------------------------------------------------------------------ |
| `t`   | Moving seconds since the start. Paused time does not count.        |
| `d`   | Metres run so far.                                                 |
| `hr`  | Optional. Average heart rate in bpm over the 5 seconds before `t`. |

Pace between two points is `(t2 - t1) / (d2 - d1) * 1000` seconds per kilometre.

## Activities

Each element of `activities` is a workout from Apple Health that is not a run, such as a walk, a
hike or a ride, and sits on one line. Activities have no track and no GPS.

| Field       | Meaning                                                                                                                                                                                                                                                                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | Unique id, as for runs (see [Ids](#ids)).                                                                                                                                                                                                                                                                                                   |
| `source`    | `{ bundleId, app? }`: the app that recorded the activity. `app` is its name; it is left out exactly for Apple's own apps, whose `bundleId` starts with `com.apple.`.                                                                                                                                                                        |
| `start`     | Instant.                                                                                                                                                                                                                                                                                                                                    |
| `end`       | Instant, not before `start`.                                                                                                                                                                                                                                                                                                                |
| `date`      | The local day the activity ended.                                                                                                                                                                                                                                                                                                           |
| `type`      | One of `walk`, `hike`, `cycle`, `swim`, `row`, `elliptical`, `stairs`, `crossCountrySki`, `downhillSki`, `snowboard`, `strength`, `hiit`, `yoga`, `pilates`, `dance`, `climbing`, `paddle`, `teamSport`, `racketSport`, `other`. In a file, another value fails the checks. Plan Says Run writes `other` for a workout of a kind it doesn't list. |
| `durationS` | Active time in seconds, pauses removed. At most 24 hours.                                                                                                                                                                                                                                                                                   |
| `distanceM` | Optional. Distance in metres, at most 1,000,000. Absent when Health has none, such as for yoga.                                                                                                                                                                                                                                             |
| `avgHr`     | Optional. Average heart rate in beats per minute.                                                                                                                                                                                                                                                                                           |
| `maxHr`     | Optional. Maximum heart rate in beats per minute, not below `avgHr`.                                                                                                                                                                                                                                                                        |
| `ascentM`   | Optional. Total ascent in metres, at most 30,000, from Apple Health.                                                                                                                                                                                                                                                                        |

## Plans

A plan is the engine's `Plan`. Its full definition, with comments, is in
[`packages/engine/src/types.ts`](../packages/engine/src/types.ts). The main fields:

| Field      | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `request`  | What the plan was made from: `kind` (`race`, `runWalk`, `base` or `recovery`), `startDate`, the runner, their fitness, style and strength preferences, and the race, base or recovery details. Optional `unit` is `km` or `mi`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `profile`  | The fitness the plan is built on: `vdot` and `paces` (both optional; paces are seconds per km: `easyCeiling`, `marathon`, `threshold`, `interval`, `repetition`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `phases`   | The phases and the weeks they cover.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `weeks`    | Each week has `index`, `startDate`, `phase`, `isCutback`, planned duration and distance, and its `sessions`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `sessions` | Inside a week. `kind` is `run`, `race`, `tuneUp`, `strength` or `activity`. A run has `id`, `date`, `templateId`, `nameId` (its name as a code, such as `easy` or `cruise-1mi`; the codes are `RunNameId` in `types.ts`), `purpose`, `effort` (1 to 5), warm-up, `blocks` of steps (with goal and pace or heart-rate target), cool-down, and `why` (reasons, each `{ code, params? }`). A run in heat or at altitude has eased paces; its sea-level steps are in `baseSteps`. A `race` and a `tuneUp` have `distanceM`, `targetTimeS` and an optional `name`, only when the runner typed one. An `activity` is one the runner planned, such as a hike: `id`, `date`, `type` (as in [Activities](#activities)), `minutes`, optional `effort` (1 to 5) and `why`. It is never logged; a stored activity of its `type` on its `date` makes it done. |
| `log`      | Optional. What the runner did with each session, sorted by date: `sessionId`, `date`, `status` (`done` or `skipped`), and optionally `skipReason`, `where`, `effort`, `repKph`, `repUnit`, `runId` and `runAttached` (`true` when the run was added to a log made without it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `warnings` | Reasons, each `{ code, params? }`, for things the engine adjusted or wants the runner to know. Not listed here: `engineVersion`, `openEnded`, `nextPlan`, `adjustments` and the `*Dismissed` fields. See `types.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

A run or strength session that was moved has `movedFrom`, the day it was planned for. Since version 7
that day can be in the week before or after. The session is then in the `sessions` of the week it
moved to, and the planned duration and distance of both weeks count it there.

A planned activity also has a record in `adjustments`: `{ "kind": "activity", date, type,
minutes, effort? }`, the same fields as its session. The plan keeps it from that record when it is
rebuilt.

Two efforts exist for a run, and they are separate:

- The **Watch rating** is `effort` on the run in `runs`, 1 to 10.
- The **typed effort** is `effort` in the plan's `log`, 1 to 10, entered by the runner.

They are joined by `runId`: a `log` entry with a `runId` is the log of the run with that `id`. Look
for the log in the current plan, then `training.next.plan`, then in each `pastPlans[].plan`.

## Ids

Compare ids, never parse them; the keys of [`startTimes`](#starttimes) are the exception. A run `id`
is unique across the file, and so is an activity `id`. An activity `id` is not used as a file name,
so it has no character rules beyond being 1 to 100 characters long.

Restoring uses the ids of runs and plans as file names, so they may hold only the letters `A` to `Z`
and `a` to `z`, digits and `-`, and 1 to 100 characters. This goes for the `id` of a run, of
`training`, of `training.next` and of a past plan, and for `racePlanId`.

A session id (the `sessionId` in a `log`, the `id` of a session) is unique inside its plan.

## `missing`

Nothing is dropped without a trace. When Plan Says Run cannot read a part of what it stored, it writes the
rest and lists the gap here. Each entry has a `kind` and sometimes `id` and `count`. `id` is the id
of a past plan or a run. `history`, `log` and `raceResult` entries have an `id` when they concern a
past plan, and none when they concern the current or next plan.

| `kind`        | `id`     | `count` | Meaning                                                                                                                                          |
| ------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storedFiles` |          |         | The device's stored files could not all be read. Anything in the file may be incomplete, and `training` may be `null` although a plan is stored. |
| `plan`        |          |         | The current plan could not be read. `training` is `null`.                                                                                        |
| `nextPlan`    |          |         | The plan that follows could not be read. `training.next` is left out.                                                                            |
| `linedUp`     |          |         | The lined-up request could not be read. `training.linedUp` is left out.                                                                          |
| `raceResult`  | optional |         | A stored race result could not be read and is left out.                                                                                          |
| `racePlanId`  |          |         | The id of the race plan before this recovery could not be read. `training.racePlanId` is left out.                                               |
| `history`     | optional | yes     | That many undoable changes could not be read and are left out.                                                                                   |
| `log`         | optional | yes     | That many `log` entries (session records) could not be read and are left out.                                                                    |
| `pastPlans`   |          |         | The list of past plans could not be read. `pastPlans` is empty.                                                                                  |
| `pastPlan`    | yes      |         | This past plan could not be read and is left out.                                                                                                |
| `fitness`     |          |         | The fitness history could not be read. `fitness` is empty.                                                                                       |
| `startTimes`  |          |         | The start times could not be read. `startTimes` is left out.                                                                                     |
| `unit`        |          |         | The unit setting could not be read. `settings.unit` is `null`.                                                                                   |
| `theme`       |          |         | The theme setting could not be read. `settings.theme` is `"system"`.                                                                             |
| `language`    |          |         | The language setting could not be read. `settings.language` is left out.                                                                         |
| `heartRate`   |          |         | The heart-rate settings could not be read. `settings.heartRate` is `{}`.                                                                         |
| `runs`        |          |         | The list of runs could not be read. `runs` is empty.                                                                                             |
| `run`         |          | yes     | That many runs could not be read and are left out.                                                                                               |
| `activities`  |          |         | The list of activities could not be read. `activities` is empty.                                                                                 |
| `activity`    |          | yes     | That many activities could not be read and are left out.                                                                                         |
| `track`       | yes      |         | The track of this run is missing, damaged or unreadable. The run is in the file with `track: []`.                                                |

## Not in the file

These belong to one device or are working state, so they are left out: the unfinished plan setup
(draft), the schedule of workouts on the Apple Watch and the record of what was sent, whether the Watch
connection is on, whether the calendar on the iPhone is on or still has to be removed, whether intervals.icu is
connected or the runs there still have to be removed, the list of the
entries in that calendar, the progress of importing and backfilling runs from Health, and which planned
runs are set to the treadmill. Whether the welcome pages were seen is also left out, and so is the version of the format the data on the device is
stored in (`plansays.format`). The state of syncing with a Plan Says Run server (its connection, the last
confirmed copy and the changes waiting to be sent) is also left out: the server holds the data.

Also left out:

- Why a next plan couldn't be built, or an open-ended plan couldn't be extended. Plan Says Run works it out
  again.
- The raw text of data Plan Says Run couldn't read. It stays on the device. A run list or a list of past
  plans that can't be read, or a run list with a run that can't be read, is copied aside before a
  restore replaces it. Only the latest copy of each list is kept. Start times that can't be read are
  copied aside before new ones replace them, in a restore too; only the latest copy is kept.
  The list of activities is not copied aside: a restore that has activities replaces an unreadable
  one, and a list with an activity that can't be read loses that activity when it is next saved.
- A dismissed suggestion whose `log` entry is gone. It no longer has an effect.

## Restoring

"Restore from a file", in Settings and on the first setup step when there is no plan, reads the JSON
file. The CSV can't be restored. Plan Says Run checks the whole file and shows a preview before it changes
anything. A restore is all or nothing: when it fails, the data on the device stays as it was.

### What is accepted

- A file that isn't JSON, has another `format`, or has a `version` that isn't a whole number from 1
  up is refused.
- A file of version 1 to 4 is refused: it is from an earlier test version of Plan Says Run.
- A newer Plan Says Run reads files of older versions from version 5 on. An older Plan Says Run refuses a file with
  a newer `version` and asks for an update.
- A part that fails its checks is left out and counted in the preview; the rest is restored. An
  activity that fails its checks, repeats an earlier `id` or has a field this page doesn't list is
  left out this way. A run or a past plan whose `id` breaks the rules in [Ids](#ids), or repeats an
  earlier one, is left out this way. So is a run with a field this page doesn't list.
- A run whose `track` fails its checks is kept without it, and the track is counted.
- `bests` is worked out again from the track, whatever the file says. A run without a track keeps the
  `bests` in the file, and is left out when they fail their checks.
- `training` counts as "couldn't be read" when it fails its checks, when its `id` or the `id` of
  `next` breaks the rules, or when it is `null` and `missing` lists `plan` or `storedFiles`. A `null`
  without those means the file has no plan. In all these cases only the runs and past plans are
  restored; the plan, start times, fitness history and settings on the device stay.

### What happens to the data on the device

- **Plan, history and next plan:** replaced by the file's. The plan on the device moves to past plans,
  unless it is the same plan. `training.next` is built again from the plan before it, with its `log`
  kept. If the file's plan has ended since, Plan Says Run moves on to the plan that follows, and the ended
  one goes to past plans.
- **Settings and fitness history:** replaced by the file's. `unit`, `theme`, `language` or
  `heartRate` stays as it is on the device when the file's value couldn't be read. So does `language`
  when the file has none. A fitness history that couldn't be read is built again from the
  plans.
- **Start times:** the file's come only with its plan. From the first day of that plan
  (`plan.request.startDate`) they replace those on the device, also when the file has none. Before
  that day both are kept, and the device's time wins for a session in both. When the file's times
  couldn't be read, or `missing` lists `startTimes`, or lists `storedFiles` and there are none, those
  on the device stay as they are if its plan has the same `id`; over another plan only those before
  the first day stay. If the file's plan has ended since, its times from the first day of the plan
  that follows are left out. The preview counts the times on the device, from today on, that are
  removed or changed.
- **Runs:** merged by `id`; none that can be read is deleted. For a run in both, the device's copy is
  kept. The file only fills in a missing `effort`, `steps`, `planned`, `ascentM`, `descentM` or track.
- **Activities:** merged by `id`; none that can be read is deleted. For an activity in both, the
  device's copy is kept. When the list of activities on the device can't be read, the file's
  activities replace it, and the preview says so. When the file has no activities, that list is left
  as it is.
- **Past plans:** merged by `id`; none that can be read is deleted. When two plans share an `id` but
  differ in `plan`, `raceResult` or `end`, both are kept and one gets a new `id`. This is usually the
  one on the device; it is the file's past plan when the `id` belongs to a current or next plan, to a
  plan in the file that has ended since, or to the race plan a recovery on the device points to. Equal
  plans are kept once. A past plan on the device that can't be read is replaced when the file has one
  with its `id`.
- Logs made after the file was saved aren't added to the restored plan. They stay with the plan that
  moved to past plans, and their runs stay.

In a browser, storage is usually limited to about 5 MB. A file that doesn't fit is refused whole;
restore it on an iPhone.

## Runs CSV

`plan-says-run-runs-YYYY-MM-DD.csv` has one row per stored run, newest first, and a header row. It is meant for a
spreadsheet and holds no tracks.

- UTF-8 **with a byte-order mark**, so Excel reads accents correctly. In Python open it with
  `encoding="utf-8-sig"`, or the first column is called `\ufeffid`.
- Comma-separated, lines end with CRLF (`\r\n`). A cell with a comma, a semicolon, a quote or a line
  break is in double quotes, with inner quotes doubled.
- A cell is empty when the value is unknown.
- In a text cell, `=`, `+`, `-` or `@` gets an apostrophe before it when it is at the start or after a
  `;`, also with spaces or double quotes in between: `X;=1+1` becomes `X;'=1+1`. A text cell that
  starts with a tab or a carriage return gets a leading apostrophe. App names come from other apps;
  the apostrophe stops a spreadsheet from running them as a formula, also one that splits cells at
  `;`, such as a German Excel.

| Column              | Meaning                                                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `id`                | The run's `id` in the JSON.                                                                                                 |
| `date`              | The local day the run ended.                                                                                                |
| `start`, `end`      | Instants.                                                                                                                   |
| `app`               | The name of the app that recorded the run, `Workout` for Apple's own.                                                       |
| `location`          | `outdoor` or `indoor`.                                                                                                      |
| `distance_m`        | Metres.                                                                                                                     |
| `moving_s`          | Moving seconds.                                                                                                             |
| `elapsed_s`         | Elapsed seconds.                                                                                                            |
| `avg_pace_s_per_km` | Average pace in whole seconds per kilometre. Empty for a run under 10 m.                                                    |
| `avg_hr`            | Average heart rate in bpm, from the track.                                                                                  |
| `max_hr`            | Highest heart rate in bpm, from the track.                                                                                  |
| `effort`            | The effort typed in the log linked to the run, otherwise the Watch rating. 1 to 10.                                         |
| `session_name`      | The name of the planned session the run was matched to, in the app's language. Use `planned.nameId` in the JSON for a code. |
| `ascent_m`          | Metres climbed.                                                                                                             |
| `descent_m`         | Metres descended.                                                                                                           |

## Examples

Both print the distance run in each week (weeks start on Monday). They read the example file, renamed `plan-says-run-2026-12-16.json`.

Python:

```python
import json
from collections import defaultdict
from datetime import date, timedelta

with open("plan-says-run-2026-12-16.json", encoding="utf-8") as f:
    data = json.load(f)

weeks = defaultdict(float)
for run in data["runs"]:
    day = date.fromisoformat(run["date"])
    weeks[day - timedelta(days=day.weekday())] += run["distanceM"]

for monday, metres in sorted(weeks.items()):
    print(monday, f"{metres / 1000:.1f} km")
```

JavaScript (Node):

```js
import { readFileSync } from "node:fs";

const data = JSON.parse(readFileSync("plan-says-run-2026-12-16.json", "utf8"));

const weeks = new Map();
for (const run of data.runs) {
  const day = new Date(`${run.date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const monday = day.toISOString().slice(0, 10);
  weeks.set(monday, (weeks.get(monday) ?? 0) + run.distanceM);
}

for (const [monday, metres] of [...weeks].sort()) {
  console.log(monday, `${(metres / 1000).toFixed(1)} km`);
}
```

With the example file, both print:

```
2026-11-23 4.8 km
2026-12-07 4.1 km
```
