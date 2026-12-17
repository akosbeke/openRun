# openRun: design plan

How openRun looks and behaves. Features are in PRODUCT.md. This file covers the visual system,
the core components, and each screen.

## 1. Principles

1. **Colour means effort, nothing else.** Today's session fills its panel with its effort colour;
   everything around it is neutral. One look at the screen tells you how hard the day is, one look
   at the week tells you where the hard days are. The exceptions are the check mark and
   a switch that is on: both in the easy green.
2. **Read it, don't decode it.** The session is the biggest thing on the screen, in words
   ("Tempo, 8 km"), with one sentence on what it is for. Numbers are big and tabular. Everything
   you can tap looks tappable: a panel, a row with a chevron, or a button.
3. **Every change is visible and reversible.** Whether you, the plan engine or the AI change the
   plan, it shows as the same before/after preview, with a reason and undo.
4. **Calm by default.** No confetti, badges, points or streak pressure. Progress shows as records
   and trends.
5. **The watch does the running.** The phone prepares, explains and reviews. During a run the
   Apple Watch (through WorkoutKit) is the interface.

## 2. Visual foundations

Every screen has this look. A final pass over all of them is still to come (section 9).

### Colour

**Base**

| Token        | Light      | Dark       | Use                                                         |
| ------------ | ---------- | ---------- | ----------------------------------------------------------- |
| `bg`         | `#F3F3F1`  | `#0E0E10`  | background; text on an `ink` fill                           |
| `panel`      | `#FFFFFF`  | `#1B1B1F`  | panels, sheets, round buttons in a header                   |
| `inset`      | `#ECECE9`  | `#29292E`  | icon circles, segmented track, quiet buttons                |
| `ink`        | `#141416`  | `#FFFFFF`  | text, primary buttons, the chosen segment and day, strength |
| `ink-2`      | `#62626A`  | `#A5A5AE`  | secondary text, chevrons                                    |
| `line`       | `#E3E3E0`  | `#303036`  | dividers, rest days, chart grid                             |
| `bar`        | `#FFFFFF`  | `#28282D`  | tab bar, at 96%                                             |
| `bar-active` | `#ECECE9`  | `#48484F`  | the open tab                                                |
| `backdrop`   | black, 40% | black, 65% | behind a sheet                                              |

Light and dark are both designed. The app follows the phone, or the Theme setting.

**The effort scale**

| Level | Name      | Light            | Dark, and every fill | Typical sessions                           |
| ----- | --------- | ---------------- | -------------------- | ------------------------------------------ |
| 1     | Recovery  | `#93A6B4` slate  | `#7F94A3`            | recovery jog, walking rests                |
| 2     | Easy      | `#5FA88A` sage   | `#6DBB9A`            | easy, long (easy part), warm-up, cool-down |
| 3     | Steady    | `#D4A93A` ochre  | `#E0B84E`            | marathon pace, steady long-run finish      |
| 4     | Threshold | `#E0703A` orange | `#EC8350`            | tempo, threshold, cruise intervals         |
| 5     | Hard      | `#C23B36` brick  | `#DA5550`            | VO2 intervals, hills, strides, race        |

- **`effort-1` to `effort-5`** are for week bars, shapes, step ticks and heart rate zones. They
  follow the theme.
- **`fill-1` to `fill-5`** are for filled panels: the day's session, the top of its page and the next
  run. They are the same in both themes, always with `on-fill` (`#150703`) for text and icons.
- **Never** use an effort colour for text, a button or a notice. The check mark in a row is
  `effort-2`.
- **A day has one effort:** a quality run, a race and a tune-up count as their hardest part; every
  other run as the effort it spends the most time at. An easy run with strides is Easy and green, and
  its strides show in the shape and the steps. A run with any easy running is never Recovery, however
  long its walks and jogs are: a first run/walk is Easy. Recovery is for a walk and for a run that has
  no easy part.
- **Strength** has no effort colour. It's a neutral panel, an `ink` bar in the week, and diagonal
  hatching in a shape, so it reads as "load, but not running".
- **Rest, strength and skipped runs** have a neutral panel.
- **Colour is never the only signal.** Effort is also shown by bar height in a shape, and labelled
  in text.

### Typography

Apple's system font (`-apple-system`) on iPhone and in Safari, and Inter, which comes with the app, on
Android and in every other browser. Both serve text and numbers, with tabular figures where numbers line
up in a row or column. Inter is up to 6% wider, so check a tight layout with it.

| Style             | Size / line height, weight | Use                                                                    |
| ----------------- | -------------------------- | ---------------------------------------------------------------------- |
| Hero              | 50/50, 800                 | the session on its panel and page                                      |
| Hero, small       | 38/40, 800                 | a hero that needs more than two lines                                  |
| Screen title      | 36/40, 800                 | the tabs                                                               |
| Page title        | 30/36, 800                 | pages with a back button                                               |
| Sheet title       | 26/32, 800                 |                                                                        |
| Figure            | 24/29, 650                 | time, pace, heart rate, the status of the pace check                   |
| Panel title       | 20/26, 650                 |                                                                        |
| Row title, button | 17/22, 600                 |                                                                        |
| Body              | 16/22, 400                 | notices, sentences, sub lines of a screen                              |
| Secondary         | 14–15                      | sub lines of a row or sheet, the word above a hero, segments and chips |
| Small             | 13                         | figure labels, day numbers, text in the pace chart                     |
| Tab label         | 12                         | also the week numbers in Plan's chart                                  |

- No uppercase labels. Titles are set tight (-2.5%, the hero -4%).
- Long names wrap; they are never cut off.
- Sizes are fixed. Dynamic Type is not supported yet; it belongs to the final pass (section 9).

### Space and shape

- **Spacing:** a 4 pt grid, with steps 4, 8, 12, 16, 24, 32, 48. Panels stand 18 apart and 16 from the
  edge of the screen; their own padding is 18, or 22 on a filled panel. The content is at most 430
  wide.
- **Corner radius:** 28 for panels, 36 for sheets and the bottom of the workout's hero, 14 for fields.
  Buttons, segments, chips, steppers and the tab bar are pills.
- **Icons:** our own line icons in one file, on a 24 grid with a 1.8 stroke. No icon package.

### Motion and haptics

| Change                                 | Motion                                                     |
| -------------------------------------- | ---------------------------------------------------------- |
| Another tab                            | cross-fade, 150 ms                                         |
| Opening a page, or the next setup step | slides in from the right, 280 ms; Back slides it out again |
| Today to its workout, and back         | the day's panel grows into the top of the page, 320 ms     |
| Sheet                                  | slides up, 250 ms, and follows the finger down             |

- Another day or week on Today changes at once, and so do Plan's earlier weeks when they open.
- A week tapped in Plan's chart scrolls into view. With Reduced Motion it jumps there.
- **Reduced Motion** turns everything into fades. Without view transitions a page changes at once.
- A tap on another tab lands while a fade still runs.
- **Haptics:** a light tap on another tab, another segment and Apply in a change preview. Only in the
  iOS app.

### Status bar

- On a workout the effort colour reaches the top of the screen, so the clock and icons over it are
  dark in both themes, and light while a sheet is open over it.
- A strip in the same colour stays under the clock, so the hero's text scrolls behind it.
- Everywhere else the status bar follows the theme.

### Parts

Every screen with the new look is built from the same parts (`components/ui/`), and every sheet from the
same form (section 3.5).

- **Screen header:** title, one sub line, at most one round button. Today adds a "Today" pill.
- **Page header:** a round back button, a title or the date, at most one round button.
- **Panel:** a surface for rows or text, with an optional title. A title that opens a page is one link,
  with a chevron at the right edge.
- **Row:** optional icon in a 40 pt circle, title, sub line, value, then a chevron or a control. At
  least 52 high, 68 with an icon. A row that opens something is one link or button as a whole.
  - **Disabled:** the icon and the title fade to 40% and the chevron goes. The sub line stays readable,
    as it can say why the row is off.
- **Effort panel:** the filled panel: a word, the hero, a sentence, the shape and the figures.
- **Figures:** a small label above a big number, side by side and without boxes. A word such as
  "about" or "no faster than" joins the label. In two or three columns they line up over several rows.
- **Table:** a small `ink-2` label over each column, the first column on the left in 600, the others on the
  right with tabular figures, and a `line` between rows. Rows are 52 high, or 44 in a dense table.
- **Group:** a panel with a small `ink-2` label above it and, if needed, a note under it. Settings and the
  options in setup use it.
- **Switch row:** a row that ends in a switch. The whole row turns it on or off.
- **Segmented:** a pill track, with the chosen segment filled in `ink`.
- **Button:** primary (filled `ink`) or quiet (`inset`), 52 high and full width; 44 high and as wide as
  its text in a header or row. Links inside a sentence are underlined.
- **Notice:** a panel with a message and up to three buttons.
- **Fields and choices** have no border. They are filled with `panel` on a page and `inset` in a sheet.
  A chosen day or chip is filled with `ink`.
  - **Field:** 52 high, with its label above it. A placeholder is `ink-2`.
  - **Stepper:** a pill with round minus and plus buttons around the value.
  - **Weekdays:** a row of seven circles.
  - **Chips:** pills in a grid, for short answers such as a distance.
  - **Lines:** rows with a ring in front, for answers that need a few words. The ring of the chosen one is
    thick.
    On a page they stand in a panel, in a sheet directly on it.
  - **Tag:** a small `inset` pill beside a name, such as "Recommended".

## 3. Signature components

### 3.1 The workout shape

A drawing of a run's structure, used everywhere a run appears.

- **x axis:** time (estimated duration of each step).
- **Bar height:** effort level (1–5).
- **Bar colour:** the effort colour. Rests are level-1 bars; repeats are visible as a rhythm.
- **On a filled panel,** and in Plan's row of today: separate rounded blocks in `on-fill`, from 48%
  opacity at level 1 to 100% at level 5.
- **On the run page:** separate rounded blocks in their effort colours.
- **In a row:** small blocks in their effort colours. With more than eight, the gaps go.
- **Strength:** a single hatched ink block, in lists only.
- **Race and tune-up:** a single level-5 block in lists, no shape on their panel.

| Size                   | Height | Where                                                           |
| ---------------------- | ------ | --------------------------------------------------------------- |
| Micro                  | 12 pt  | change preview                                                  |
| Row                    | 20 pt  | Plan's day rows, the list of runs in Activity                   |
| Panel                  | 80 pt  | Today, the planned shape on the run page                        |
| Hero                   | 88 pt  | workout detail                                                  |
| Overlay, not built yet | 120 pt | activity detail: the planned shape behind the actual pace trace |

Shapes are generated from the same structured workout that goes to WorkoutKit, so the picture
always matches what the watch will do.

### 3.2 The week strip

Seven days, Mon–Sun, each with a bar over its date number.

- **Height** is planned duration, not distance, as run/walk sessions have no distance. The longest
  run or race of the week is 56 pt, but the scale is at least an hour. No bar is under 10.
- **Colour** is the day's effort (section 2); a race or tune-up is level 5.

| Day                                            | Bar                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Run done                                       | full colour with a check                                                                         |
| Run recorded, waiting for its treadmill speeds | full colour, no check                                                                            |
| Today, not done yet                            | full colour                                                                                      |
| To come                                        | 40%                                                                                              |
| Run skipped or missed                          | outline only                                                                                     |
| Race or tune-up in the past                    | full colour; the goal race gets a check once its result is saved                                 |
| Strength                                       | a 10 pt `ink` bar, under the run's if there is one; 40% when still to come, never done or missed |
| Rest                                           | a thin `line`                                                                                    |
| Outside the plan                               | nothing                                                                                          |

- The selected day has its number in a filled pill. Today, when not selected, has a ring.
- **Tap** a day to show it. **Swipe** sideways for other weeks; the same weekday stays selected.
- The arrow keys move by a day. Previous and next week are also buttons: visible with a mouse from
  420 pt wide, elsewhere only for VoiceOver and the keyboard.
- Each day reads as its date, its sessions and their state: "Thursday 17 December, Tempo 8 km,
  planned". A day without a session ends in "rest" or "outside this plan".

### 3.3 The change preview

One component for every plan change: an adjustment you make, an adaptation the engine suggests,
or an AI proposal (in-app or through MCP, not built yet). It opens in a sheet.

- **Title:** the change, such as "Going away 23–29 Dec", with the weeks it touches under it: "Weeks 5–7".
- **Body:** a row per changed day: the day, before, an arrow, after. Each side shows the shape, the name
  and the size, or "Rest". The name before is struck through.
  - The rows are grouped by week. The first two weeks show, and "3 more weeks changed" opens the rest.
  - Days that don't change are left out.
- **Warnings** stand in one `inset` block, in plain text. When a change leaves too little time for the
  goal, the block has a "Change goal time" button.
- **Buttons:** Apply and Cancel. A line under them says where to undo the change.
- **Nothing changes:** the preview says so and has no Apply.
- **Out of date,** when a run arrives or the plan changes while it is open: it says so in `ink`, Apply is
  gone, and Close is left.
- Every applied change is kept in **Plan → History**, with undo. Undo keeps the runs
  done since the change and gives back the days after them.
- **Not built yet:** "Edit" for manual tweaks.

MCP tools will return the same preview as structured data, so Claude can show it before you agree.

### 3.4 Effort and feel check-in

After a run, one sheet shows:

- An RPE slider from 1 to 10, with a word at each level ("easy chat" … "all out").
- Three quick tags: legs heavy / felt strong / pain somewhere.
- An optional note.

It takes about 5 seconds, is never gated behind anything, and feeds adaptation.

### 3.5 Sheets

Every question, form and preview opens in a sheet: a panel 8 from the edges of the screen, at most
90% of its height, over a darkened page that doesn't scroll.

- **Closing:** swipe down from the grabber or from the top of the content, tap the grabber, tap
  outside, or press Escape. The grabber is a button named "Dismiss", so VoiceOver always has a way
  out.
- A swipe closes after 120 pt or with a flick; a shorter one springs back.
- **While it is busy,** such as during a restore, a sheet is locked: none of these close it, and the
  grabber is dimmed.
- The focus moves into the sheet, and back to what opened it.

**Inside,** every sheet has the same order:

- **Title,** with a sub line if it needs one.
- **Content:** text, rows, or fields and choices (section 2).
- **An error** in `ink`, 600, right above the buttons.
- **Buttons:** primary first, then quiet. They stand side by side when their texts fit, else one under the
  other. A sheet where a tap on a row is the answer, such as Adjust or Move, has none.

## 4. Navigation

A floating bar at the bottom with an icon and a label per tab: **Today · Plan · Activity · Coach**.

- It is hidden on every other page and in setup.
- **Coach** is not built yet. It is hidden if no AI is set up, and then reappears as a "Set up coach"
  link in Settings.
- **Settings** opens from the round button on Today and on Activity. It's not a tab.

**Back** goes to the page you came from, at the same scroll position: a workout opened from Plan
returns to Plan. The round back button says so to VoiceOver ("Back to Plan").

- With nothing before it, a page goes to its parent: a workout and the pace check to Today, a past plan's
  workout to that plan, a run, Fitness, Records and the zones to Activity. A reload keeps where you
  came from.
- Tabs and days leave no trail, so Back never walks through them.
- A moved session takes the place of the old one, so Back never lands on a session that is gone.
- Swipe back from the screen edge is not in the app yet.

**App-wide warnings** (a change, result or plan that couldn't be saved or restored) are notices at the
top of every page; on a workout they sit under the hero.

## 5. Screens

Distances, paces and speeds follow the runner's unit: km, /km and km/h, or mi, /mi and mph. The
examples below are in km. Race names (5K, 10K) and short track reps (800 m) read the same in both.

### Today

From top to bottom: header, week strip, notices, the day's panel, rows.

- **Header:** "Today", "Tomorrow", "Yesterday" or the weekday, with the date under it. On another day
  a "Today" pill goes back. The round button opens Settings.
- **A new day,** at midnight or when the app comes back: the page moves from the old today to the new
  one. Another day that was opened stays.
- **Other days** are reached through the week strip. Further away, Plan's rows open them: a session
  opens its workout, a rest day opens Today on that date.
- **Notices:** failed import, pace suggestion, skipped run, missed runs, next goal, race result.
- **The day's panel** opens the workout:
  - **Run:** the effort name, "Tempo" and "8 km", the purpose in a sentence, the shape, then time and
    the pace of the part that gives the day its effort: an easy run with strides shows its easy pace.
  - **Done:** "Done" with a check, and the recorded distance, time, average pace and heart rate; the
    planned figures when no run is linked.
  - **Waiting for treadmill speeds:** "Recorded" without a check, as it is not done yet, and the
    planned figures.
  - **Skipped:** a neutral panel with the reason.
  - **Race and tune-up:** name and distance, with a flag. A race shows goal, fitness today and
    estimated finish; a tune-up its target.
  - **Strength only:** a neutral panel with type, minutes and intensity.
- **Rest:** a neutral panel, not a link. "Yesterday was hard. Today is when it pays off." after a done
  run whose day was Threshold or Hard, a race or a tune-up, else "Nothing planned today." Under it,
  the next run in its own colour.
- **Rows:**
  - "Log run" today and on a missed run, "Add your treadmill speeds" on a waiting one, "How did it
    feel?" on a done run without an effort.
  - The day's other session, such as strength after the run.
  - Apple Watch, until the run is logged or recorded: "On your Apple Watch" with a check, when it will
    be sent, what went wrong, or "Turn on". Races are not sent.
- **Outside the plan:** a notice with the plan's dates and "Go to plan start".
- **Not built yet:**
  - A readiness note, only when relevant: "HRV is below your usual. Want an easier version?" It opens
    a change preview.
  - **Open in openGym** with sync status, for strength.
  - A quick session ("Not on the plan? Give me a session").

### Plan

From top to bottom: header, overview, weeks, your plans, history, details.

- **Header:** "Plan", with the race and its date under it ("Spring 10K, 14 March"). A plan without a race
  shows its name and its length. The round button opens Adjust.
- **Overview,** one panel:
  - **Figures,** for a race: the countdown ("Race in 6 weeks 4 days"), the estimated finish, and your goal if
    you have one.
  - **Chart:** a bar per week, as high as its planned distance, or its time when not every week has a
    distance. The bar is `inset` and fills with `ink` from the bottom by the share of its runs that are
    done.
    - This week has a ring and a bold number. From 17 weeks on, not every week has its number.
    - The phases, such as Base, Build, Peak and Taper, stand under their weeks; a name that doesn't fit becomes its
      first letter. The race is a flag over the last bar.
    - Tap a week to scroll to it. An earlier week opens first.
  - **Fitness today,** for a race: the time for the race distance and where it comes from. It opens the
    pace check.
- **Weeks,** a panel each: "Week 3" and its distance or time ("12 of 34 km" once something is done), then
  its dates, its phase, "Cutback week" and what was adjusted ("Away", "Easing off", "Tune-up race",
  "Building back").
  - **A row per day:** weekday, shape, name and size, then a check when done, else a chevron. Under the
    name: "Skipped", "Missed", "Recorded" for a run that waits for its treadmill speeds, the type and
    intensity of strength, or a tune-up's target.
  - **Today's row** is filled with the day's effort colour; on a day with strength, rest or a skipped run
    with `inset`.
  - A session opens its workout, a rest day opens Today on that date.
  - **Earlier weeks** are folded behind a button, "2 earlier weeks". They are still open when you come Back
    from a workout, and folded again after another tab. A plan that is over folds none.
- **Your plans:** the next plan with "Set up next plan", or Change and Remove; past plans with their dates,
  outcome, distance and race time; New plan and Plans.
- **History:** every applied change with its date and Undo. An older one first asks, as it also undoes the
  later ones.
- **Details:** pace zones, heart rate zones, VDOT and the plan's warnings.
- **A past plan and the next plan** open the same page with a back button: the chart, the weeks and the
  details, without actions. Nothing is folded and no row is today's.
- **Adjust** opens a sheet of rows:
  - Going away, Not feeling 100%, Add a tune-up race, Update race time, Goal time, Change running days,
    Volume and difficulty.
  - Goal time is only there for a race, and Update race time not for run/walk. A tune-up race is off
    without a goal race. Strength setup is off: "Coming later".
  - Every option ends in a change preview.
  - A change never touches a run that is done: days off and easing skip its day, and days, volume,
    difficulty and units start from a later Monday.
- **Pace check,** a page that opens from Fitness today, and from "Why" in a pace suggestion:
  - **The status** as a figure: "On target", "Running fast" or "Struggling", with "Since 2 Dec" under it.
    It judges the last three sessions with rep paces. Without one it reads "No paced runs since 2 Dec".
  - **Speed / Long** switches between the two kinds of session.
  - **Chart:** a column per session, with its slowest to fastest rep against the target band. The mark has
    the colour of the effort you logged, which also stands under the date. The chart scrolls sideways
    inside the panel when the sessions don't fit, and opens on the newest session at its right end.
    Switching between Speed and Long opens it there again.
  - Sessions without rep paces are listed under the chart.
  - A plan that sets paces by effort has no pace check, and the page says so.
- **Not built yet:**
  - Long-press to drag a session, with the preview on drop. Move to another day is on the workout.
  - A List / Month toggle: the month view shows micro shapes in a grid.
  - Strength setup.
  - In the details: your setup answers and export (an ICS feed URL). Export as JSON is in Settings.

### Workout detail

- **Hero:** the day's panel from Today as the top of the page, up to the edges of the screen: back,
  date, "More", then the same words, shape and figures. Strength and skipped runs have a neutral one.
  - **More** opens Move to another day. Without a possible move there is no button.
- **Outdoor / Treadmill switch:** paces become km/h or mph, and rests become "Walk".
- **Steps,** in one panel:
  - Warm-up, main part and cool-down, each step with its length and its pace or speed.
  - Repeats are grouped under "3 times".
  - Each step has a small tick in its effort colour; a harder step has a taller tick.
- **Watch:** the same row as on Today.
- **Why this session:** the engine's reasons, without the sentence the hero shows already.
- **Log:** "Log run" or "Add your treadmill speeds", then the log with Edit and "View run". A time
  trial also has "Add your result".
- **Race and tune-up:** where today's fitness comes from (race only), why, and the result. No steps.
- **Strength:** the checklist, then why.
- **Past and next plans:** the same page without actions.
- **Not built yet:** open warm-up, track mode, pace targets on/off (changes update the shape and
  resend to the watch), the AI's briefing (no persona, no avatar), notes, "Send again" and "Open in
  Workout app".

### Activity (history and progress)

From top to bottom: header, Health history, volume, records, fitness, all time, runs.

- **Header:** "Activity", with the distance of this month under it ("42.3 km in December") once there is
  a run this month. The round button opens Settings.
- **Notices:** saved runs that couldn't be read, and how many, as panels at the top.
- **Health history:** a panel that asks to read the runs ("Read my runs"), a progress bar while it reads
  ("Now at March 2019"; runs fill in as they come), or a notice that none were found or some failed.
- **Volume:** a Week / Month / Year / All switch (Month on first open) and, except for All, a ‹ period ›
  stepper; the distance, time and run count of the period; an `ink` bar chart. The bars are days, the
  month's Monday weeks, months and years. One without a run, also one still to come, has a short
  `inset` stub. Next stops at today.
  - The values stand over the bars up to 7 bars; over 16 bars the labels skip every second one.
  - The title row has the same height in every period, so the panel doesn't jump.
- **Records:** 5K, 10K and Longest run with the date of each, and the panel title opens the Records page.
  "–" where there is no run that long.
- **If you raced today:** 5K, 10K, half and marathon from the plan's fitness, a small 10K trend and its
  change. The panel title opens Fitness. It is hidden until the plan has recorded a fitness.
- **All time:** runs, distance and time, with the date of the first run.
- **Runs:** every run, newest first: its shape, name, weekday and date, distance, time and pace. A run
  from another app has the app's name after the date, and a run without a plan reads "Run".
- **No runs yet** shows in a panel; the volume, records and all time are hidden until there is a run.
- **Records page:** a row per distance (1K, 1 mile, 5K, 10K, half marathon, marathon) and the longest
  run, with the time, the run and its date. A row opens that run. Treadmill runs don't count. Until every run has
  been read it says so instead of the rows.
- **Fitness page:** the same four estimates with a note on where they come from, the 10K trend as a line
  chart ("Faster is higher") with its change, and "What changed it": a row for each time the fitness
  moved, newest first, with its cause, date and basis, and the 10K it gave.
- **Not built yet:**
  - Shoes.

### Activity detail

The page of one run. It opens from a run in the list, a record, or "View run" on a workout.

- **Header:** a round back button, the planned session's name ("Tempo 2-1-1") or "Run", and under it the
  weekday, date and "Outdoor" or "Indoor". A run from another app has no session name.
- **Figures:** distance, time, average pace, average heart rate and the effort you gave it, then the
  planned shape under "Planned". Heart rate and effort are left out when the run has none.
- **Plan vs actual,** for a run matched to a session with paced reps: a table with each rep's pace, its
  target and the result. A rep inside its target has a check mark and "in range"; a rep outside it just
  says "fast" or "slow", as the target is the point and not the colour.
- **Splits,** outdoors only: km or mile, pace, the change from the split before (a faster one is −) and
  heart rate. A last split that is not a full km or mile is labelled with its length.
- **Heart rate:** the average and max, and a thin `ink` line over distance (outdoors) or time (indoors).
- **Heart rate zones:** one bar in the effort colours with the time and share of each zone. Its row opens
  the zones page, or asks for your max heart rate while there are no zones.
- **Source,** "Apple Health" or another app, and **Delete run** (a quiet button, then a sheet). The
  sheet says the track and heart rate are removed, and that the session stays done when one is linked.
- **A track that can't be read** is said in a panel; the figures stay. Back to a run opens it at its
  full height.
- **Zones page:** the max heart rate (a stepper, with where it comes from: your age or set by you) and
  the five zones, each with an editable upper limit. Without a birth date the page asks for one, or for
  a max you know. An error stands under the control that caused it. A quiet button sets it all back.
- **Not built yet:**
  - The planned shape as a faint background with the pace line over it.
  - Pace, elevation and cadence charts, and one shared x-axis that scrubs all of them.
  - Elevation and cadence figures.
  - Check-in after the run, shoe and notes.

### Coach

- **A chat.** Proposals from the AI arrive as change-preview cards inline, with Apply right there.
- **Quick prompts:** "I missed today", "I'm travelling next week", "something hurts", "explain
  this week".
- **Header pill** showing where it runs (Your server / Your API key / Off), which opens a "what
  leaves the device" sheet.
- **For MCP users:** a "Connect Claude or ChatGPT" card with the server URL and a token button
  (server mode only).

### Plan setup (onboarding)

Pages without a tab bar, one topic each: plan kind, the race (or base, or the race you ran), you, your week,
fitness, start date, strength, style, then the preview.

- **Top:** a round back button, a progress line and, when there is a plan to return to, a round close
  button. Without a button on a side the line runs to that edge.
- **Heading:** a small word for the topic ("About you"), the question, and one sentence on why it is asked.
- **Answers** are rows with a ring in a panel, or chips, weekdays, steppers and fields on the page. A label
  that only repeats the question is there for VoiceOver alone.
- **Bottom:** Continue stays in view, and the page fades out above it. It is off until the step is answered.
  A double tap counts as one, so no step is skipped.
- **First step:** units (in the first setup only, preselected from the phone's region), then the plan kinds.
  Without a plan, "Your data" follows with Restore from a file, and Export and Delete while data is
  still stored. A message, such as that everything is deleted, is a notice at the top.
- **Preview:** the plan's name with its dates, length and distance, the weekly chart, the plan's warnings, and
  "Built from": a row per answer that opens its step. Create plan asks first when it replaces a plan.
  - A plan that can't be built says why in a notice, with a button to the answer to change.
  - The weeks of the chart open nothing here.
- **Second plan:** the same steps with your last answers filled in. A plan after the current one shows its start
  date instead of asking for it.
- **Not built yet:**
  - The fitness estimate from Apple Health: "Your recent runs suggest about 52:00 for 10K."
  - A second plan as a single summary screen.

### Settings

A page that opens from Today and Activity. Each group is a label above a panel of rows.

- **You:**
  - **Units:** km or miles. Labels change at once; the plan changes only after a preview.
    - When a plan by distance has weeks left to re-plan, the switch opens a sheet, "Plan in miles
      too?": one line of explanation, the Monday to start from, **Preview change** and **Not now**.
    - While the plan is in the other unit, a row under Units reads "Your plan is still in km" with
      "Change", and opens the same sheet.
  - **Heart rate zones:** the max heart rate and where it comes from. Opens the zones page.
- **Watch and Health,** on iPhone only:
  - **Workouts on your Watch:** a switch. When iOS or the device doesn't allow it, the row says why instead.
  - **Apple Health:** "Allow", or "Asked" with a sheet on where iOS keeps the permission.
- **Appearance:** the theme, as System, Light or Dark.
- **Your data:** Export everything (JSON) and Export runs (CSV) through the share sheet, Restore from a file with
  a preview, and Delete my data. Its sheet lists what is deleted and what isn't, and offers the export
  first. While one runs, the others are off. A note says what the files hold, and a message how it ended.
- **About:** source code and licence, with the version under it.
- **Not built yet:**
  - How far ahead to schedule workouts.
  - Workout defaults: pace targets on easy runs, open warm-up, track mode.
  - Reminders and their time, and a switch for haptics.
  - Connections: your server, openGym, AI.

**When the Watch is asked for:** a sheet explains it before iOS asks. When the Watch permission is refused, it
asks only to read back runs, and says where to allow workouts on the Watch.

### Plans and error pages

- **Plans** is a page for developers: example plans as rows, and a box for a request as JSON.
- **A page that can't be shown** says why in a notice, with a button that leads on.

## 6. On the watch (WorkoutKit)

The Workout app controls the screens, so openRun can only shape:

- **Names:** short and clear, e.g. "Tempo 2-1-1", "Long 16k".
- **Step structure:** warm-up, repeat blocks and cool-down, with open steps when "open warm-up"
  or "track mode" is on.
- **Alerts:** pace range per step from the plan's zones; heart-rate zone alerts for easy runs
  when pace targets are off.

Our own watch app, if built later, follows this design system: neutral, with the effort colour
filling the screen per step, and tabular numbers.

## 7. Accessibility

- Text has a contrast of at least 4.5:1 in both themes, on the base colours and on every fill. A test
  checks the tokens.
- Effort is always encoded twice: by colour and by height or label.
- Every gesture has a button or key that does the same.
- VoiceOver reads shapes as text, e.g. "Tempo. Warm-up 2 km easy, then 3 reps: 2 km, 1 km, 1 km
  at threshold, then cool-down."
- Hit targets are at least 44 pt. The grabber is 31 high, but a tap just above it closes the sheet too.
- Dynamic Type, up to the accessibility sizes, is still to come.

## 8. Build notes

- Design tokens live in one file (CSS variables). The React app and any native Swift views
  (widgets, watch later) are generated from it.
- Charts are hand-rolled SVG (shapes, timeline, plan-vs-actual) to stay lightweight and on-brand.

## 9. Next steps

The new look is on every screen. The mockups are in `design/mockups/`; some of their text is not in the
app, as it has no data for it.

Still to come: a final pass over every screen, for light mode, large text, VoiceOver, Reduced Motion and
small phones. The old styles and IBM Plex Mono go.
