# openRun: design plan

How openRun looks and behaves. Features are in PRODUCT.md. This file covers the visual system,
the core components, and each screen.

## 1. Principles

1. **Colour means effort, nothing else.** The UI itself is monochrome (ink on paper). The only
   colour on screen tells you how hard something is. A glance at a week tells you where the hard
   days are.
2. **Read it, don't decode it.** Sessions are described in sentences ("Tempo, 8 km. Building your
   threshold."), not tiles and icons. Numbers are big and tabular.
3. **Every change is visible and reversible.** Whether you, the plan engine or the AI change the
   plan, it shows as the same before/after preview, with a reason and undo.
4. **Calm by default.** No confetti, badges, points or streak pressure. Progress shows as records
   and trends.
5. **The watch does the running.** The phone prepares, explains and reviews. During a run the
   Apple Watch (through WorkoutKit) is the interface.

## 2. Visual foundations

### Colour

**Base (light, the default)**

| Token | Value | Use |
| --- | --- | --- |
| `paper` | `#F5F2EC` | background |
| `surface` | `#FFFFFF` | raised areas (sheets, the occasional card) |
| `ink` | `#1C1B18` | text, primary buttons, strength sessions |
| `ink-2` | `#5F5B53` | secondary text |
| `ink-3` | `#9A958B` | tertiary text, axis labels |
| `line` | `#E3DED4` | dividers, chart grid |

**Dark (warm, not navy)**

| Token | Value |
| --- | --- |
| `paper` | `#14130F` |
| `surface` | `#1E1C17` |
| `ink` | `#F1ECE2` |
| `ink-2` | `#ADA799` |
| `ink-3` | `#6F6A5F` |
| `line` | `#2C2A23` |

**The effort scale** (the only colours in the app)

| Level | Name | Light | Dark | Typical sessions |
| --- | --- | --- | --- | --- |
| 1 | Recovery | `#93A6B4` slate | `#7F94A3` | recovery jog, walking rests |
| 2 | Easy | `#5FA88A` sage | `#6DBB9A` | easy, long (easy part), warm-up, cool-down |
| 3 | Steady | `#D4A93A` ochre | `#E0B84E` | marathon pace, steady long-run finish |
| 4 | Threshold | `#E0703A` orange | `#EC8350` | tempo, threshold, cruise intervals |
| 5 | Hard | `#C23B36` brick | `#DA5550` | VO2 intervals, hills, strides, race |

- **Strength** has no effort colour. It's drawn in `ink` with diagonal hatching, so it reads as
  "load, but not running".
- **Rest days** are drawn as empty.
- **Colour is never the only signal.** Effort is also shown by bar height, and labelled in text.

### Typography

- **Text:** Inter (OFL), with the system font as fallback.
- **Numbers:** IBM Plex Mono (OFL) for paces, times, distances and heart rates. It's tabular, so
  columns line up and numbers don't jump while they update. This mono-numbers-on-paper look is a
  big part of the "training notebook" identity.

| Style | Size / line height | Use |
| --- | --- | --- |
| Display | 34/40, Inter semibold | Today's sentence headline |
| Title | 22/28 semibold | screen and section titles |
| Body | 16/24 regular | descriptions, "why" text |
| Label | 13/16 medium, +2% tracking, uppercase | small section labels |
| Number XL | 44/48 Plex Mono medium | hero stats (distance, time) |
| Number M | 20/24 Plex Mono | stat rows, paces in step lists |

Dynamic Type is supported; layouts reflow rather than truncating.

### Space, shape and motion

- **Spacing:** a 4 pt grid, with steps 4, 8, 12, 16, 24, 32, 48. Screen margins are 20.
- **Corner radius:** 6 for small elements, 12 for sheets. Mostly **dividers instead of cards**,
  so content sits on the paper.
- **Buttons:**
  - Primary: an ink-filled rectangle, radius 6, full width at the bottom of the flow.
  - Secondary: text with an underline on press.
- **Icons:** thin line icons (Lucide, ISC licence), 1.5 px stroke, used sparingly.
- **Motion:** short (150–250 ms) and functional: sheets slide, preview rows cross-fade. Reduced
  Motion turns everything into fades.

## 3. Signature components

### 3.1 The workout shape

A drawing of a session's structure, used everywhere a session appears.

- **x axis:** time (estimated duration of each step).
- **Bar height:** effort level (1–5).
- **Bar colour:** the effort colour. Rests are thin level-1 bars; repeats are visible as a rhythm.
- **Strength:** a single hatched ink block, sized by duration.

| Size | Height | Where |
| --- | --- | --- |
| Micro | 12 pt | week strip, calendar month cells |
| Row | 20 pt | week list rows |
| Hero | 64 pt | Today, workout detail (with step labels on tap) |
| Overlay | 120 pt | activity detail: the planned shape behind the actual pace trace |

Shapes are generated from the same structured workout that goes to WorkoutKit, so the picture
always matches what the watch will do.

### 3.2 The week strip

Seven columns, Mon–Sun, each showing that day's micro shapes stacked (run above, strength below).

- A filled dot under a day means it's done; a hollow dot means it was missed.
- Today is marked by an ink underline, not a filled circle.
- Swipe left or right to change weeks; tap a day to jump to it.

### 3.3 The change preview

One component for every plan change: an adjustment you make, an adaptation the engine suggests,
or an AI proposal (in-app or through MCP).

- **Header:** what and why. Example: "Holiday 23–29 Dec. Easing the week before and after."
- **Body:** affected days as before → after rows, each showing the shape, name and distance.
  Unchanged days are collapsed.
- **Footer:**
  - Apply and Cancel.
  - "Edit" for manual tweaks.
  - Warnings in plain text, e.g. "Leg day is now 30 h before your long run."
- Every applied change is kept in **Plan → History**, with undo. Undo keeps the runs
  done since the change and gives back the days after them.

MCP tools return the same preview as structured data, so Claude can show it before you agree.

### 3.4 Effort and feel check-in

After a run, one sheet shows:
- An RPE slider from 1 to 10, with a word at each level ("easy chat" … "all out").
- Three quick tags: legs heavy / felt strong / pain somewhere.
- An optional note.

It takes about 5 seconds, is never gated behind anything, and feeds adaptation.

### 3.5 Stat block

A label in small caps above a mono number, laid out in a 2–3 column grid with no boxes.

## 4. Navigation

Four tabs at the bottom: **Today · Plan · Activity · Coach**.

- **Coach** is hidden if no AI is set up. It then reappears as a "Set up coach" link in Settings.
- **Settings** opens from a small profile button on Today. It's not a tab.

## 5. Screens

Distances, paces and speeds follow the runner's unit: km, /km and km/h, or mi, /mi and mph. The
examples below are in km. Race names (5K, 10K) and short track reps (800 m) read the same in both.

### Today
- **Header:** the date in small caps and a week strip that collapses on scroll.
- **Headline sentence** in Display type: "Tempo, 8 km." Under it, in body text: "Building your
  threshold. 45–55 min."
- **Hero shape**, then three stat blocks: distance, time, main pace (4:59–5:09 /km).
- **"Why this session"** in two lines, with a link to the full workout.
- **Watch status line:**
  - "On your Apple Watch ✓" when scheduled.
  - "Open openRun once to sync" if stale.
  - "Start on watch" explains how.
- **Readiness note** (only when relevant): "HRV is below your usual. Want an easier version?"
  It opens a change preview.
- **Strength block** on strength days: type and intensity ("Lower, heavy, after your run"), then
  either the checklist or an **Open in openGym** button with sync status.
- **When the run is done,** the run's summary replaces the plan: actual vs target, and the
  check-in.
- **Rest days:** "Rest. Tomorrow: long run, 16 km." Nothing else.
- **Quick session** ("Not on the plan? Give me a session"): a small text link at the bottom.

### Plan
- **Header:** race name, date and countdown ("6 weeks 4 days"), plus the estimated finish
  range.
- **Plan timeline:** phases (Base / Build / Peak / Taper) as labelled bands behind weekly volume
  bars. Done volume is filled ink; planned volume is an outline. The race is a flag at the end.
  Tap a week to scroll to it.
- **Week list:** each week has a heading (dates, total km, "cutback week" if relevant), then day
  rows with day, row shape, name and distance (or time for strength).
  - Long-press to drag a session; the preview appears on drop.
- **List / Month toggle:** the month view shows micro shapes in a grid.
- **Adjust** (a button in the header) opens a sheet:
  - Holiday, not feeling 100%, add a tune-up race.
  - Change days, change volume or difficulty, update race time.
  - Every option ends in a change preview.
  - A change never touches a run that is done: days off and easing skip its day, and days, volume,
    difficulty and units start from a later Monday.
  - If a run arrives while a preview is open, the preview asks to make the change again.
- **Plan details:** setup answers, pace zones table, HR zones, strength setup, export (JSON, ICS
  feed URL), History, and the plan queue (next plan, recovery plan).

### Workout detail
- **Hero:** shape, headline, then stat blocks.
- **Outdoor / Treadmill switch:** paces become km/h or mph, and rests become "walk 90 s".
- **Steps:**
  - Grouped as Warm-up / Main / Cool-down, with each step's pace or speed in mono.
  - Repeats are drawn as a bracket with "3×".
  - Each step has a small effort tick in its colour.
- **Options:** open warm-up, track mode, pace targets on/off. Changes update the shape and resend
  to the watch.
- **Why and briefing:** the engine's explanation, plus the AI's briefing if enabled. No persona,
  no avatar.
- **Notes.**
- **Watch:** status, "Send again", "Open in Workout app".

### Activity (history and progress)
- **Volume:** a W / M / Y / All switch (default M) and a ‹ period › stepper; distance, time and
  run count for the period; an ink bar chart (days, the month's Monday weeks, months, years).
  No effort colour. Future buckets have no bar.
- **Records:** 5K, 10K and the longest run, and "All records": a plain table of distance, time
  and the run it came from (1K, 1 mile, 5K, 10K, half, marathon, longest run), found inside any
  outdoor run from any app. No badges.
- **If you raced today:** 5K / 10K / half / marathon from the plan's fitness, a 10K trend line
  and a link to the Fitness page.
- **All time:** runs, distance, time, since the first run in Apple Health.
- **Runs:** name, date, distance, time and pace; runs from other apps read "Run" with the app's
  name after the date.
- **Shoes:** later, a separate feature.

### Activity detail
- **Header:** name, date, and the matched session ("Planned: Tempo 2-1-1"). Then hero stats in
  mono: distance, time, average pace, heart rate, elevation, cadence.
- **Plan vs actual:** the planned shape as a faint background with the actual pace line drawn
  over it. Each rep shows ✓ in range / fast / slow. This replaces lap bars and is the core
  "did I do it" view.
- **Splits table:** km or mile, pace, ± vs previous, heart rate. Mono columns, no coloured bars.
- **Charts:** pace (pace/speed switch), heart rate, elevation. Each is thin-lined and shares one
  x-axis, so scrubbing one moves the cursor on all three.
- **HR zones:** one stacked horizontal bar, with a minutes list under it.
- **Check-in, shoe, notes, and source** ("Apple Health").

### Coach
- **A chat.** Proposals from the AI arrive as change-preview cards inline, with Apply right there.
- **Quick prompts:** "I missed today", "I'm travelling next week", "something hurts", "explain
  this week".
- **Header pill** showing where it runs (Your server / Your API key / Off), which opens a "what
  leaves the device" sheet.
- **For MCP users:** a "Connect Claude or ChatGPT" card with the server URL and a token button
  (server mode only).

### Plan setup (onboarding)
- **One topic per screen,** with large type and a thin progress line at the top.
- **Answers are big, tappable rows,** not a form.
- **Each screen has one sentence of why it's asked** (e.g. injury history: "We'll ramp more
  gently and keep more easy days").
- **Units (km or miles)** sit above the plan kinds in the first setup only, preselected from the
  phone's region.
- **The fitness step shows the estimate from Apple Health** as a sentence: "Your recent runs
  suggest about 52:00 for 10K." It's editable inline.
- **Final screen:**
  - The plan timeline preview with phases and volume.
  - A "Built from" list of sentences, each tappable to edit.
  - "Create plan".
- **Second plan:** a single summary screen with your previous answers prefilled.

### Settings
- **Profile:** units, max HR and zones, birthday.
  - **Units:** km or miles. Labels change at once; the plan changes only after a preview.
  - When a plan by distance has weeks left to re-plan, the switch opens a sheet, "Plan in miles
    too?": one line of explanation, the Monday to start from, **Preview change** and **Not now**.
  - While the plan is in the other unit, a row under Units reads "Your plan is still in km ·
    Change" and opens the same sheet.
- **Watch & Health:** HealthKit permissions, WorkoutKit status, how far ahead to schedule.
- **Workout defaults:** pace targets on easy runs, open warm-up, track mode.
- **Reminders** and their time.
- **Connections:** your server, openGym, AI.
- **Appearance:** theme, haptics.
- **Data:** export is built (Export everything as JSON, Export runs as CSV, through the share
  sheet), and so is restore (Restore from a file, with a preview; also on the first setup step when
  there is no plan). The last row, Delete my data, opens a sheet that lists what is deleted and what
  isn't, offers the export first and then deletes everything; without a plan it is on the first setup
  step while data is still stored.
- **About:** licence and source link.

## 6. On the watch (WorkoutKit)

The Workout app controls the screens, so openRun can only shape:
- **Names:** short and clear, e.g. "Tempo 2-1-1", "Long 16k".
- **Step structure:** warm-up, repeat blocks and cool-down, with open steps when "open warm-up"
  or "track mode" is on.
- **Alerts:** pace range per step from the plan's zones; heart-rate zone alerts for easy runs
  when pace targets are off.

Our own watch app, if built later, follows this design system: monochrome, the effort colour as
a full-screen tint per step, mono numbers.

## 7. Accessibility

- Text meets WCAG AA contrast on both themes. Effort colours are checked against `paper` and
  `ink`, with text labels everywhere they matter.
- Effort is always encoded twice: by colour and by height or label.
- VoiceOver reads shapes as text, e.g. "Tempo. Warm-up 2 km easy, then 3 reps: 2 km, 1 km, 1 km
  at threshold, then cool-down."
- Hit targets are at least 44 pt. Dynamic Type is supported up to the accessibility sizes.

## 8. Build notes

- Design tokens live in one file (CSS variables). The React app and any native Swift views
  (widgets, watch later) are generated from it.
- Charts are hand-rolled SVG (shapes, timeline, plan-vs-actual) to stay lightweight and on-brand.

## 9. Next steps

1. Static HTML mockups of Today, Plan, Workout detail and Activity detail, in light and dark, to
   test the look with real data.
2. Adjust tokens after seeing them on a phone.
3. Onboarding mockups.
4. Then build the plan engine and wire the screens up.
