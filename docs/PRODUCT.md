# openRun: product direction (draft)

Based on the Runna screenshots in `reference/screenshots` (42 screens) plus `RESEARCH.md`. The goal:
the same core value (a plan that fits you, adapts, and guides you on the watch), but its own
product and its own look. No points, no shop, no marketing.

## What makes it ours

1. **Coach you can talk to.** Through MCP (Claude, ChatGPT) or in the app with your own key:
   "move Saturday's intervals, I'm travelling", "my calf hurts", "why is this week lighter?". The AI
   never invents paces; it calls the plan engine, shows a preview, and you confirm.
2. **Explainable plan.** Every session has a "why it's here" line (phase, purpose, what it builds).
   Adaptations say what changed and why, and you can undo them.
3. **Readiness-aware.** It reads sleep, HRV and resting HR from Apple Health, which Runna doesn't.
   It _suggests_ easing a session and never silently rewrites the plan.
4. **Your data, open formats.** Local-first, with an optional self-hosted server. Everything you have
   in openRun exports to JSON and your runs to CSV, from Settings, and the JSON file restores it
   (format in [`docs/DATA_FORMAT.md`](DATA_FORMAT.md)). Settings can also delete it all; openRun then
   asks again before it reads Apple Health. Calendar (ICS) and (later) FIT workout files follow.
5. **Strength is part of the plan, not an add-on.** The engine places strength days around the
   runs on purpose (see "Strength and running together"). Each strength day is a simple checklist
   in openRun, with a link to openGym for real tracking.

## Feature selection

### Keep (core)

| Area            | What                                                                                                                                                                                                                                                                                                                                                        | Notes                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Plan setup      | See "Plan setup (onboarding)"                                                                                                                                                                                                                                                                                                                               |                                                                                    |
| Plan engine     | Daniels VDOT pace zones, phases (base/build/peak/taper), 3:1 build/cutback, quality sessions alternating 2/1 per week, a time trial in a cutback week to recalibrate, easy pace as a ceiling only, ±10 s windows on hard steps, a session library with purposes                                                                                             | Pure, unit-tested, shared by phone and server. Benchmark: `docs/BENCHMARK_PLAN.md` |
| Workout types   | Easy, recovery, long, long with fast finish, tempo, threshold, intervals, hills, strides, fartlek, race, time trial                                                                                                                                                                                                                                         |                                                                                    |
| Workout detail  | Warm-up / main set / cool-down steps; outdoor pace vs **treadmill speed (km/h or mph)** toggle; "why this session"; private notes                                                                                                                                                                                                                           | The treadmill toggle is a nice touch                                               |
| Workout actions | **Skip** (with a reason, feeds adaptation), **link activity** (match a run by hand when automatic matching misses), **Shorten** (a shorter version of the same session when time is short, as a proposal), **Hot day** (the runner sets the temperature for a day; paces ease by Daniels' heat table, and from 32 °C the run goes by effort and heart rate) | Runna's "add route", music button and phone "Start workout" are left out for now   |
| Workout options | Pace targets on/off, pace targets on easy runs on/off, **open warm-up** (press to continue), **track mode** (open-distance reps for bad GPS)                                                                                                                                                                                                                | All map cleanly onto WorkoutKit                                                    |
| Adapt           | B-race, holiday, **At altitude** (the runner sets dates and elevation; paces ease by Daniels' altitude rule, rep speed stays, and above 2,500 m the run goes by effort and heart rate), "not feeling 100%", missed-week realignment, pace update suggestion, move sessions by drag                                                                          | Always as a proposal with a diff and undo                                          |
| Plan lifecycle  | Queue: current → post-race recovery → next plan; plan history (completed / abandoned)                                                                                                                                                                                                                                                                       |                                                                                    |
| Activity detail | Summary, laps vs target, km or mile splits, pace/speed chart, elevation, HR chart, time in HR zones, best efforts in that run, shoe used                                                                                                                                                                                                                    | Data from HealthKit                                                                |
| Progress        | Volume over W/M/Y/All, PRs, estimated race times, all-time totals                                                                                                                                                                                                                                                                                           |                                                                                    |
| Shoes           | Mileage per shoe with a retirement threshold; default shoe; per-activity shoe                                                                                                                                                                                                                                                                               | Cheap and loved by runners                                                         |
| HR zones        | Age-based default, editable, or set from lactate-threshold HR                                                                                                                                                                                                                                                                                               |                                                                                    |
| Quick session   | "Give me a session now": easy / tempo / intervals / hills / long, sized to your plan                                                                                                                                                                                                                                                                        | Runna's "Choose a workout" grid                                                    |
| Settings        | Units (km or miles; the plan can follow), theme, haptics, reminder time, data export, restore and delete, your server (sync between your devices)                                                                                                                                                                                                           | Only what's needed                                                                 |
| Watch           | WorkoutKit scheduling of the next 7–14 days; read results back from HealthKit                                                                                                                                                                                                                                                                               | Own watch app later                                                                |
| Calendar feed   | ICS subscription for your calendar                                                                                                                                                                                                                                                                                                                          |                                                                                    |

### Change

| Runna                                                | openRun                                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Thumbs up/down "to unlock Workout Insights"          | Quick **effort (RPE 1–10) + how it felt** after each run, with no gating. Feeds adaptation |
| Named "Founding Coach" briefing (a persona)          | A plain session briefing generated from the engine (and the AI, if enabled). No fake human |
| Five tabs (Today, Plan, Calendar, Progress, Support) | Four: **Today, Plan, Activity, Coach**. Calendar is a view inside Plan                     |
| Colour per workout type, hexagon badges, navy cards  | See "Look and feel"                                                                        |
| PDF export                                           | Later, as print-friendly HTML                                                              |

### Leave out

- Points, levels (Diamond/Champion), achievement badges, 100 pts per run
- Refer a friend, offers, merch, subscription, email marketing, "What's new" notifications
- Community, podcasts, support chat
- Yoga, Pilates and video-led strength content (needs a media library; strength is a checklist or openGym)
- Race database / "find your race" (no open data source; races are entered by hand)
- "What else are you interested in?" (nutrition, sleep content); only strength and mobility stay
- Strava integration (its API policy bans AI use; read from Apple Health instead)
- parkrun barcode, Connect Calendar OAuth (an ICS feed is enough)
- Phone GPS recording with audio cues, for now (the watch does the recording; revisit later)

## Strength and running together

The engine plans strength days with the same rules a coach would use, so that recovery covers
both.

**Rules (engine, unit-tested)**

- **Hard days hard, easy days easy.** Lower-body or heavy strength goes on the _same day_ as a
  quality run (tempo, intervals, hills), ideally after the run or at least ~6 h apart. Recovery
  days stay truly easy. This is the user's own pattern: legs on tempo day.
- **No heavy legs within 48 h before** the long run or the next quality session. No lower-body
  strength the day after a long run.
- **Upper body and core** can go on easy-run days or rest days.
- **Volume follows the plan's phases.** Strength builds in base, holds in build, gets lighter in
  peak, is minimal in taper, and drops lower-body work in race week. In a cutback week, strength
  is lighter too.
- **A strength day has a type** (lower, upper, full, core/mobility) and an intensity (light,
  moderate, heavy), so the engine can reason about it. Each day's fatigue counts both run and
  strength.
- **Moving a session respects these rules.** If you drag tempo to Friday, the app suggests
  moving leg day with it, and warns you if the move breaks the 48 h rule.

**The two ways to do a strength day**

- **Checklist (built in):** a list of exercises with sets and reps or times, such as "Back squat
  4 × 5, Romanian deadlift 4 × 5, calf raise 3 × 8, Pallof press 3 × 12", with tick boxes and a
  done button. No weights or timers; that's openGym's job.
  - The list follows the focus (overall or for running), equipment (gym, dumbbells at home, none)
    and length (20 to 75 min). Exercises change at phase changes and after cutback weeks; when a
    type comes twice in a week, the two days differ (A and B).
  - The plan stores only the slot (type, intensity, length, A or B); the engine derives the list.
- **openGym link (optional):** the power-user path. openRun plans the strength slots and openGym
  picks the exercises (the hand-off is future work). Connect your openGym server with a scoped
  token.
  - openRun proposes a slot ("Lower, heavy, Thu after tempo"), and you map it to an openGym
    routine, once per slot type.
  - Today shows "Open in openGym". When openGym logs the session, openRun reads it back
    (`list_workouts` / API) and ticks the day off.
  - openRun also reads the actual load from openGym (e.g. a heavier-than-planned leg day), so it
    can soften the next run.
  - Later, openRun could hand openGym its weekly strength slots, so openGym's week plan follows
    the running plan.

## Plan setup (onboarding)

Our own flow, informed by Runna's.

On the first iPhone launch, two welcome pages come before Today. Page 1 explains the plan, the
Apple Watch and Apple Health, and why openRun needs them; its Continue asks iOS for both (Settings
can ask later too), and Not now confirms what is missed and asks nothing. Page 2 asks where the
training lives: this phone, the runner's own server, or a file from before. The web and Android
open on Today. The welcome shows once per install, and again from page 1 after Delete my data.
Page 1 is left out only when the Watch was asked before (or there is no WorkoutKit) and Health
read-back was asked and not reset since (or Health is unavailable).

The app works without a plan. After the welcome on a first iPhone launch, or at once on the web and
Android, it opens on Today, where "Start a plan" opens step 1; the Plan tab has the same action.
Activity (with its progress pages) and Settings work as with a plan. There is no plan on first
launch, after Delete my data, or when a server's training has none; setup never opens by itself and
always closes back to the app. Units come from the phone's region until chosen in Settings, which
also holds restore, export and delete.

1. **What next?** Train for a race or distance / build a base without a race / recover.
2. **The race.** Name, date, distance (5K, 10K, half, marathon, custom), elevation profile (flat,
   rolling, hilly). Entered by hand. There's no race database: no good open source, and it isn't
   needed.
3. **You.**
   - Ability (5-step slider, each step described).
   - Runs per week. Gentle warning if it's more than +1 over what you do now.
   - Days you can run.
   - Long-run day.
   - Injury history (optional, stays on the device or your server).
4. **Current fitness.**
   - openRun **estimates your current race time from Apple Health** (recent best efforts) and you
     confirm or edit it.
   - Optionally add a second, longer-distance time for more accurate paces.
   - Also: current weekly volume and longest run.
5. **When to start.**
   - Choose today, tomorrow or next Monday; the plan length follows from the race date.
   - If another plan overlaps, choose between "replace", "after current plan" and "save as draft".
6. **Strength and mobility.** Off / checklist / openGym. Sessions per week, available days, and
   leg-day preference ("with my hard runs", the recommended default). Focus (overall / for
   running), equipment (gym / dumbbells / none) and session length (20 to 75 min).
7. **Training style.** Volume (steady / progressive) and difficulty (comfortable / balanced /
   challenging). Prefilled with a recommendation that explains _why_.
8. **Preview, then create.**
   - The plan's whole timeline: phases, weekly volume, race at the end.
   - "Built from: …" in plain sentences, each one tappable to edit.

Runna's "Setup from last time, still right?" summary is worth keeping. For a second plan,
onboarding is one screen of prefilled answers.

## Look and feel (deliberately unlike Runna)

Runna is a dark navy UI with saturated gradient tiles, one colour per workout type, hexagon
badges and card stacks.

openRun's direction:

- **Effort as the colour system, not workout type.** One scale from calm to hard (e.g. cool
  grey-blue → green → amber → red). A tempo run and a hard long run use the same colours as
  their effort does.
- **The workout "shape".** Every session shows a small silhouette of its structure: bar height
  for intensity, width for duration. It appears on Today, in the week list and in the calendar,
  so you can read a whole week at a glance.
- **Light-first, typographic.** A warm off-white base with a proper dark mode, big numbers in a
  monospace or tabular typeface, few cards, and generous spacing. It should feel closer to a
  training log or notebook than to a game.
- **Today is a sentence.** "Tempo, 8 km. Building your threshold. 45–55 min." Then the shape,
  then the steps. No grid of tiles.
- **Plan as a timeline.** Phases drawn as bands over the weekly volume chart, with planned vs
  done volume and the race at the end.
- **No badges.** PRs are shown as plain records with dates.

## Decisions

- Name: **openRun**.
- Strength: a simple checklist in openRun plus an optional openGym link. The plan schedules
  strength around runs ("Strength and running together").
- Visual design: see DESIGN.md.
- Assistants (Claude and others) connect to the runner's own server through the server's sign-in page.
  The runner picks, per category (plan, runs, fitness, profile, strength), nothing, see, or see and
  change. The server's account page lists connected assistants and disconnects them at once.

## Plan engine decisions

**Safety at the edges**

- The MCP server loads plans by id from storage. It never accepts a whole plan from an AI, since
  the engine trusts the sessions of a stored plan.
- Plan and session text (race names, injury notes, checklists, explanations) is escaped
  wherever it is displayed.
- A request with an unknown field is rejected. Every plan operation re-checks the plan it is
  given, and extending a base plan returns a proposal to confirm, like the other operations.

**Rule changes made while building the engine**

- Quality sessions shrink to fit the week's time per run; long runs in the first 3 weeks are
  plain; after run/walk weeks, volume starts from the last run/walk week, and a longest run stated
  before those weeks no longer caps the first long run; easy runs are at least 15 min at levels
  1–2 and 20 min otherwise.
- Easy runs have a maximum length by level, so weekly volume stops at what the run days can
  hold; a week too small for every run drops runs, and a time trial that does not fit moves to
  a later week or is left out. Each case carries a reason.
- The race counts toward race-week volume, and the taper factor is a ceiling there. When the
  race plus one easy run at the minimum length already exceeds it, the week holds only short easy
  runs before the race.
- A Monday-to-Wednesday race leaves its week with only the race; the taper factors apply to the
  full weeks before it.
- When the pre-race rest days take run days of the week before race week (a Monday or Tuesday
  race), that week's taper factor is a ceiling only, as in race week; it may be empty.
- The first week is never smaller than the planned runs at the easy minimum, with a reason when
  that raises the volume the runner gave.
- The longest run the runner gave caps the first long run, but never below the easy minimum.
- A result may be dated during the plan (for recalibration). For a race plan it must not be after
  the race.
- A new result changes paces, never volume; changing volume inputs needs a new plan.
- A result must imply a VDOT between 15 and 90; anything else is treated as a typo.
- A race plan needs at least 2 runs a week, and custom race distances stop at 50 km.
- A style change applies from a Monday; later weeks grow from the last loaded week at the new rate,
  so volume never jumps at the change.
