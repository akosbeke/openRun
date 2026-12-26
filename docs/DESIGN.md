# Plan Says Run: design plan

How Plan Says Run looks and behaves. Features are in PRODUCT.md. This file covers the visual system,
the core components, and each screen.

## 1. Principles

1. **Colour means effort, nothing else.** Today's session fills its panel with its effort colour;
   everything around it is neutral. One look at the screen tells you how hard the day is, one look
   at the week tells you where the hard days are. The exceptions are the check mark and
   a switch that is on, both in the easy green, and the app icon, whose straight is always orange, as
   an icon can't know the day.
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

### Colour

**Base**

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#F3F3F1` | `#0E0E10` | background; text on an `ink` fill |
| `panel` | `#FFFFFF` | `#1B1B1F` | panels, sheets, round buttons in a header, fields on a page |
| `inset` | `#ECECE9` | `#29292E` | icon circles, segmented track, quiet buttons, fields in a sheet |
| `ink` | `#141416` | `#FFFFFF` | text, primary buttons, the chosen segment and day, strength, bars and lines in charts |
| `ink-2` | `#62626A` | `#A5A5AE` | secondary text, chevrons |
| `line` | `#E3E3E0` | `#303036` | dividers, rest days, chart grid, the target band |
| `bar` | `#FFFFFF` | `#28282D` | tab bar, at 96% |
| `bar-active` | `#ECECE9` | `#48484F` | the open tab |
| `backdrop` | black, 40% | black, 65% | behind a sheet |

Light and dark are both designed. The app follows the phone, or the Theme setting.

**The effort scale**

| Level | Name | Light | Dark, and every fill | Typical sessions |
| --- | --- | --- | --- | --- |
| 1 | Recovery | `#93A6B4` slate | `#7F94A3` | recovery jog, walking rests |
| 2 | Easy | `#5FA88A` sage | `#6DBB9A` | easy, long (easy part), warm-up, cool-down |
| 3 | Steady | `#D4A93A` ochre | `#E0B84E` | marathon pace, steady long-run finish |
| 4 | Threshold | `#E0703A` orange | `#EC8350` | tempo, threshold, cruise intervals |
| 5 | Hard | `#C23B36` brick | `#DA5550` | VO2 intervals, hills, strides, race |

- **`effort-1` to `effort-5`** are for week bars, shapes, step ticks and heart rate zones. They
  follow the theme.
- **`fill-1` to `fill-5`** are for filled panels: the day's session, the top of its page, the next run
  and Plan's row of today. They are the same in both themes, always with `on-fill` (`#150703`) for
  text and icons.
- **Never** use an effort colour for text, a button or a notice. The check mark in a row and
  a switch that is on are `effort-2`, and the straight of the app icon and the browser icon is always
  the orange of `fill-4`.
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

| Style | Size / line height, weight | Use |
| --- | --- | --- |
| Hero | 50/50, 800 | the session on its panel and page |
| Hero, small | 38/40, 800 | a hero that needs more than two lines |
| Screen title | 36/40, 800 | the tabs. 24/40 when a word is wider than its line, as "Donnerstag" beside the "Today" pill |
| Page title | 30/36, 800 | pages with a back button |
| Sheet title | 26/32, 800 | |
| Figure | 24/29, 650 | time, pace, heart rate, the status of the pace check |
| Next run | 22/26, 700 | the next run under a rest day |
| Panel title | 20/26, 650 | |
| Row title, button | 17/22, 600 | |
| Body | 16/20–24, 400 | notices, sentences, tables, sub lines of a screen |
| Secondary | 14–15 | sub lines of a row or sheet, the word above a hero, segments and chips |
| Small | 13 | labels of figures, fields and columns, day numbers, text in charts, notes, a step's target |
| Tab label | 12 | also the week numbers in Plan's chart |

- No uppercase labels. Titles of screens, pages and sheets are set tight (-2.5%, the hero -4%).
- Long names wrap; they are never cut off. A number stays on one line with its unit where it fits.

**Text size.** The sizes above are those at the normal text size. Text follows the size set on the
iPhone or in the browser, also while the app is open. Android's own setting is not checked yet:

| Text | Grows to |
| --- | --- |
| Most text | 2 times |
| Panel titles, the week titles in Plan | 1.75 times, so they stay under the title of the page |
| Text of 24 and more, the signs in a stepper, the value of a select | 1.3 times |
| The tab bar, the week strip, text in charts | keeps its size |

- With a smaller setting, text shrinks to 0.8 times at the least. Text in a field is never under 16.
- Icons, shapes, round buttons and spacing keep their size. Rows and buttons grow with their text.
- From 1.1 times on, the layout changes to give the text its width (section 7).

### Space and shape

- **Spacing:** a 4 pt grid, with steps 4, 8, 12, 16, 24, 32, 48. Panels stand 18 apart and 16 from the
  edge of the screen; their own padding is 18, 4 above and below rows, or 22 on a filled panel. The page
  is at most 430 wide.
- **Corner radius:** 28 for panels, 36 for sheets and the bottom of the workout's hero, 14 for fields,
  16 for Plan's row of today, 18 for the warnings in a change preview. Buttons, segments, chips,
  steppers and the tab bar are pills.
- **Icons:** our own line icons in one file, on a 24 grid with a 1.8 stroke, or a thicker one for
  checks, chevrons and the open tab. No icon package.

### Motion and haptics

| Change | Motion |
| --- | --- |
| Another tab | cross-fade, 150 ms |
| Opening a page, or the next setup step | slides in from the right, 280 ms; Back slides it out again |
| Today to its workout, and back | the day's panel grows into the top of the page, 320 ms |
| Sheet | slides up, 250 ms, and follows the finger down |
| Switch | the thumb slides, 150 ms |
| Rows of a change preview | fade in, 150 ms |
| A slow start | a light runs laps through the logo, 1 s each |
| The app is ready | a final lap fills the logo, and the day's colour grows into its panel, 1.3 s |

- Another day or week on Today changes at once. So do the week on Plan, and the earlier weeks on All
  weeks when they open.
- Leaving setup changes the page at once.
- A week tapped in a plan's chart scrolls into view. With Reduced Motion it jumps there.
- A page that opens under the loading screen, such as a workout from a notification, changes at once.
- **Reduced Motion:** pages and sheets only fade, and a switch changes at once. The logo stands still
  and then fades, 150 ms. Without view transitions a page changes at once.
- A tap on another tab lands while a fade still runs.
- **Haptics:** a light tap on another tab, another segment and Apply in a change preview. Only in the
  iOS app.

### Status bar

- On a workout the effort colour reaches the top of the screen, so the clock and icons over it are
  dark in both themes, and light while a sheet is open over it.
- A strip in the same colour stays under the clock, so the hero's text scrolls behind it.
- Everywhere else, and once the hero has scrolled away, the status bar follows the theme.

### Logo and loading

**The logo** is an open running track, with the straight that leaves it in colour. The slanted gap
between the two is empty, so the background shows through.

| Where | Track | Straight | Background |
| --- | --- | --- | --- |
| App icon, browser icon | `#FFFFFF` | `#EC8350` | `#141416` |
| App icon, dark | `#FFFFFF` | `#EC8350` | none: iOS puts its own behind it |
| App icon, tinted | `#FFFFFF` | `#B0B0B0` | black; iOS adds the tint |
| Loading screen | `ink` | `ink`, and the day's `fill` in the final lap | `bg` |

- The app icon has square corners, as iOS rounds them. The browser icon has round ones, and a wider gap
  that stays open at 16 px.
- The logo is not used inside the app.

**The loading screen** is the logo, 200 wide in the middle of the screen.

- **Launch, on iPhone:** iOS shows a still launch screen, and the page then draws the same logo in the
  same place, so the change can't be seen. The launch screen follows the phone. With another Theme, it
  fades to the colours of the Theme in 200 ms.
- **Waiting:** the logo stands still for 500 ms. Then it dims to 28%, and a light in `ink` runs laps,
  from the open end of the track, around the bend and out along the straight.
- **Ready** is when the first page is drawn. It doesn't wait for the Health import, the watch or the
  network. A lap that runs ends first. Then comes the final lap:

| From | To | What happens |
| --- | --- | --- |
| 0 | 600 ms | the track fills with `ink` from its open end to the gap; a logo that is not dim yet dims |
| 600 | 820 ms | the straight fills with the colour of the day |
| 860 | 1220 ms | the colour grows from the straight into the day's panel, and the rest of Today fades in |
| 860 | 1130 ms | the logo fades |
| 1030 | 1310 ms | the words in the panel fade in |

- **Colour and place** come from the day's panel on Today, as it is at that moment.
- **Without a colour,** the straight fills with `ink`, and from 860 ms on the logo fades into the page,
  360 ms. This is so for a neutral panel, for every page other than Today, and when less than half of
  the panel is on the screen.
- **When it plays:** in the iOS app at every fresh start, also after a restore or a delete. In a browser
  only when the page is not ready within 500 ms, so a quick refresh shows no logo. Never when the app
  comes back and still runs. When the app goes to the background, it ends at once.
- **Skip:** once the app is ready, a tap or a key shows the page at once, and does nothing else.
- **A sheet that opens by itself,** such as the question about the Apple Watch, waits until it is over.
- **VoiceOver** doesn't read the logo, and can read the page as soon as it is drawn.
- **A slow start:** after 10 s, "This is taking longer than usual." stands under the logo, with "Try
  again". The laps go on, and the app still opens when it is ready.
- **A failed start:** "Plan Says Run couldn't start." takes the place of the logo, with "Try again". It offers
  no reset, as the data may be fine. An error after the first page is drawn has the error page.

### Parts

Every screen is built from the same parts (`components/ui/`), and every sheet from the same form
(section 3.5).

- **Screen header:** title, one sub line, at most one round button. Today adds a "Today" pill.
- **Page header:** a round back button, a title or the date, at most one round button. Beside a
  title of more lines the back button stands at the first one.
- **Panel:** a surface for rows or text, with an optional title. A title that opens a page is one link,
  with a chevron at the right edge.
- **Row:** optional icon in a 40 pt circle, title, sub line, value, then a chevron or a control. At
  least 52 high, 68 with an icon. A row that opens something is one link or button as a whole.
  Segments or a button go under a title whose words don't fit beside them.
  - **Disabled:** the icon and the title fade to 40% and the chevron goes. The sub line stays readable,
    as it can say why the row is off.
- **Effort panel:** the filled panel: a word, the hero, a sentence, the shape and the figures.
- **Figures:** a small label above a big number, side by side and without boxes. A word such as
  "about" or "no faster than" joins the label. In two or three columns they line up over several rows.
- **Table:** a small `ink-2` label over each column where it needs one, the first column on the left
  in 600, the others on the right with tabular figures, and a `line` between rows. Rows are 52 high,
  or 44 in a dense table.
- **Group:** a panel with a small `ink-2` label above it and, if needed, a note under it. Settings and
  the options in setup use it.
- **Switch row:** a row that ends in a switch. A tap on its name or the switch turns it on or off; one
  on the text below does nothing.
- **Segmented:** a pill track, with the chosen segment filled in `ink`.
- **Button:** primary (filled `ink`) or quiet (`inset`; `panel` in a column of the page itself, in a
  screen header, in setup and on an `inset` block), 52 high and full width; 44 high and as wide as its
  text in a header or row. A button that is off fades to 40%. Links inside a sentence are underlined.
- **Notice:** a panel with a message and up to three buttons.
- **Fields and choices** have no border. They are filled with `panel` on a page and `inset` in a sheet
  or panel. A chosen day or chip is filled with `ink`.
  - **Field:** 52 high, with its label above it. A placeholder is `ink-2`.
  - **Stepper:** a pill with round minus and plus buttons around the value.
  - **Weekdays:** a row of seven circles.
  - **Chips:** pills beside each other, as many as fit, for short answers such as a distance.
  - **Lines:** rows with a ring in front, for answers that need a few words. The ring of the chosen
    one is thick. On a page they stand in a panel, in a sheet directly on it.
  - **Tag:** a small `inset` pill beside a name, such as "Recommended".
  - **Hint:** a line in `ink` under the fields, when an answer can't be right, such as a date in the
    future.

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
- **In a change preview:** bars in their effort colours without gaps.
- **Strength:** a single hatched ink block, in lists and the change preview only.
- **A run without a plan:** a single low grey block, in the list of runs.
- **Race and tune-up:** a single level-5 block in lists, no shape on their panel.

| Size | Height | Where |
| --- | --- | --- |
| Micro | 12 pt | change preview |
| Row | 20 pt | Plan's day rows, the list of runs in Activity |
| Panel | 80 pt | Today, the planned shape on the run page |
| Hero | 88 pt | workout detail |
| Overlay, not built yet | 120 pt | activity detail: the planned shape behind the actual pace trace |

From 1.15 times the normal text size, Plan's day rows and the list of runs have no shape.

Shapes are generated from the same structured workout that goes to WorkoutKit, so the picture
always matches what the watch will do.

### 3.2 The week strip

Seven days, Mon–Sun, each with a bar over its date number.

- **Height** is planned duration, not distance, as run/walk sessions have no distance. The longest
  run or race of the week is 56 pt, but the scale is at least an hour. No bar is under 10.
- **Colour** is the day's effort (section 2); a race or tune-up is level 5.

| Day | Bar |
| --- | --- |
| Run done | full colour with a check |
| Run recorded, waiting for its treadmill speeds | full colour, no check |
| Today, not done yet | full colour |
| To come | 40% |
| Run skipped or missed | outline only |
| Race or tune-up in the past | full colour; the goal race gets a check once its result is saved |
| Strength | a 10 pt `ink` bar, under the run's if there is one; 40% when still to come, never done or missed |
| Rest | a thin `line` |
| Outside the plan | nothing |

- The selected day has its number in a filled pill. Today, when not selected, has a ring.
- **Tap** a day to show it. **Swipe** sideways for other weeks; the same weekday stays selected.
- The arrow keys move by a day. Previous and next week are also buttons: visible with a mouse from
  420 pt wide, elsewhere only for VoiceOver and the keyboard.
- Each day reads as its date, its sessions and their state: "Thursday 17 December, Tempo 8 km,
  planned". A day without a session ends in "rest" or "outside this plan".

### 3.3 The change preview

One component for every plan change: an adjustment you make, an adaptation the engine suggests,
or an AI proposal (in-app or through MCP, not built yet). It opens in a sheet.

- **Title:** the change, such as "Going away 23–29 Dec", with the weeks it touches under it: "Weeks
  5–7".
- **Body:** a row per changed day: the day, before, an arrow, after. Each side shows the shape, the name
  and the size, or "Rest". The name before is struck through.
  - The rows are grouped by week. The first two weeks show, and "3 more weeks changed" opens the rest.
  - Days that don't change are left out.
- **Week totals,** when a move takes running into another week: one `inset` block with a line per week,
  "Week 6   39 → 55 km", the new total in bold. The title then has the date, "Move Long run to Sun 27
  Dec".
- **Warnings** stand in one `inset` block, in plain text. When a change leaves too little time for the
  goal, the block has a "Change goal time" button.
- **Buttons:** Apply and Cancel. A line under them says where to undo the change.
- **Nothing changes:** the preview says so and has no Apply.
- **Out of date,** when a run arrives or the plan changes while it is open: it says so in `ink`, Apply
  is gone, and Close is left.
- An applied change goes to **Plan → Changes**, with undo. Undo keeps the runs done since the
  change and gives back the days after them.
- **Re-check,** for a change made on the phone that the server worked out differently: the title is
  the change, a line says "Your plan changed on another device since you made this. This is what it
  does now.", and the preview shows the change on the server's plan. Apply makes it; "Drop it" replaces
  Cancel and discards it. A line says how many later changes wait until you choose (dropping keeps
  them). A started plan gets a sheet with Apply and "Drop it" ("This starts a new base plan in place of the plan on
  your server."); a change the phone can't work out on the server's plan gets a sheet with only "Drop
  it" ("This change can't be shown on your server's plan."). When the change no longer changes
  anything, the preview says "It no longer changes anything, so dropping it loses nothing." Both are locked while the call runs. A change the
  server refuses shows once as a notice at the top of every page: "“Change” couldn't be made on your
  server's plan. …".
- **Not built yet:** "Edit" for manual tweaks.

MCP tools will return the same preview as structured data, so Claude can show it before you agree.

### 3.4 Effort and feel check-in

One sheet, "Log run", logs a run and how it felt. It opens from Today and from the workout.

- **Done or Skipped.**
- **Treadmill or Outdoors,** for a done run. On the treadmill, a run with paced reps has a stepper for
  the speed of each rep, with the change from the plan beside it.
- **Effort** from 1 to 10, as chips. It can be left out.
- **The reason,** for a skipped run: no time, ill, injured, tired or sore, other.
- **The speeds step:** linking an indoor run to an open session with paced reps opens this sheet with
  only the speeds and the effort, which starts at the run's own and is needed here. Its title is the
  session's name, with the day of the run under it. Save links the run; Cancel links nothing.

The speeds and the effort feed the pace check. A skip can lead to a suggestion on Today.

- **Not built yet:** a word at each effort level ("easy chat" … "all out"), three quick tags (legs
  heavy / felt strong / pain somewhere) and a note.

### 3.5 Sheets

Every question, form and preview opens in a sheet: a panel 8 from the edges of the screen, at most
90% of its height, over a darkened page that doesn't scroll.

- **Closing:** swipe down from the grabber or from the top of the content, tap the grabber, tap
  outside, or press Escape. The grabber is a button named "Dismiss", so VoiceOver always has a way
  out.
- A swipe closes after 120 pt or with a flick; a shorter one springs back.
- **While it is busy,** such as during a restore, a sheet is locked: none of these close it, and the
  grabber is dimmed.
- The focus moves into the sheet, and back to what opened it when it closes (section 4).

**Inside,** every sheet has the same order:

- **Title,** with a sub line if it needs one.
- **Content:** text, rows, or fields and choices (section 2).
- **An error** in `ink`, 600, right above the buttons, or at the end of a sheet without them.
- **Buttons:** primary first, then quiet. They stand side by side when their texts fit, else one under
  the other. A sheet where a tap on a row is the answer, such as Adjust or Move, has none.

## 4. Navigation

A floating bar at the bottom with an icon and a label per tab: **Today · Plan · Activity**, and later
**Coach**.

- It is hidden on every other page and in setup.
- **Coach** is not built yet. It will be hidden if no AI is set up, and then appear as a "Set up coach"
  link in Settings.
- **Settings** opens from the round button on Today and on Activity. It's not a tab.

**Back** goes to the page you came from, at the same scroll position: a workout opened from Plan
returns to Plan. The round back button says so to VoiceOver ("Back to Plan").

- With nothing before it, a page goes to its parent: a workout, the pace check and Settings to Today,
  All weeks, Your plans, Paces and zones, Changes and a past or next plan to Plan, its workouts to
  that plan, a run, Fitness, Records and the zones to Activity, and the pages of Settings to Settings.
  A reload keeps where you came from.
- Tabs and days leave no trail, so Back never walks through them.
- A moved session takes the place of the old one, so Back never lands on a session that is gone.
- On iPhone a swipe from the left edge does what the back button does, with the page behind it
  showing underneath. It is off on the tabs (Today, Plan, Activity), on a page opened with nothing
  behind it, in setup after a jump back from the preview, and while a sheet is open. A swipe from
  the right edge (forward) or from the middle of the page does nothing. Android and browsers keep
  their own Back.
- Finishing or closing setup leaves no setup steps behind the page it goes to. Closing goes back to the
  page that opened setup, such as Your plans, or Plan with the week picked, at the same scroll position.
  When setup was the first page, the page it goes to takes the place of its first step.

**The focus** of VoiceOver and the keyboard moves along, without a scroll:

| After | It goes to |
| --- | --- |
| Opening a page, or the next setup step | the title of the page |
| Back | the row or panel that opened the page, never the page's own back button, or the title when there is none |
| A tab in the tab bar | nowhere: it stays on the tab |
| The "Today" pill | today in the week strip |
| A moved session | the title of its new page |
| A week in Plan's chart, or its previous and next | nowhere: it stays on the bar or the button, also when the button goes off at the end of the plan |
| Undo on Changes | the title of Changes. When undo asks first, the question; Keep goes back to Undo |
| Closing a sheet | what opened it, or the title of the page when that is gone |

The keyboard's focus has a ring in ink, 2 wide and 2 away from the control. On a filled panel that is a
link it stands inside, in the dark ink of the fill. A focus the app moves after a tap, a click or a swipe
has no ring.

**App-wide warnings** (a change, result or plan that couldn't be saved or restored) are notices at the
top of every page; on a workout they sit under the hero. Without a plan, they include that the data
was just deleted or that a stored plan couldn't be read.

### Wide screens

From 900 px wide and 500 high, on a computer or a tablet on its side, the same pages use the width. A
phone never gets there, also on its side.

- **Navigation:** the tabs stand in a column of 216 at the left edge, icon beside label, on every page
  but setup and the welcome. They have no bar behind them; the open tab keeps its pill. On a page that
  is no tab, none is marked.
- **Two columns** of the same width, 18 apart, in at most 960: Today, Plan, a past or next plan,
  Activity, a run and a workout. The left one holds the first half of the phone's page, so the order
  for the keyboard and a screen reader stays the same. The title, the week strip and notices take the
  whole width, and so does a column with nothing beside it, as on Activity without runs. On Today the
  day keeps its width, so it doesn't jump from one day to the next. Plan has the overview and the ways
  to adjust at the left, and the week, the rows and New plan at the right.
- **One column** of at most 560: every other page, such as All weeks and Your plans, starting at the
  same left edge. Setup and the welcome are in the middle.
- **A workout** has its hero at the left, with all corners round. It stays in view while the steps
  scroll, in windows at least 700 high and not with large text.
- **Sheets** are in the middle of the window, at most 480 wide, and still close by the bar on top, a
  click beside them or Escape. They rise from the bottom of the window.
- **Another page** fades in, as a slide would pass under the tabs.

## 5. Screens

Distances, paces and speeds follow the runner's unit: km, /km and km/h, or mi, /mi and mph. The
examples below are in km. Race names (5K, 10K) and short track reps (800 m) read the same in both.

### Today
From top to bottom: header, week strip, notices, the day's panel, rows.

- **Header:** "Today", "Tomorrow", "Yesterday" or the weekday, with the date under it. On another day
  a "Today" pill goes back. The round button opens Settings.
- **A new day,** at midnight or when the app comes back: the page moves from the old today to the new
  one. Another day that was opened stays.
- **Other days** are reached through the week strip. Further away, the rows on Plan and All weeks open
  them: a session opens its workout, a rest day opens Today on that date.
- **Notices:** failed import, re-check card, pace suggestion, skipped run, missed runs, next goal, race
  result.
- **Re-check card,** while connected to a server: "Check a change again", "Your plan has changed since
  “Change”, so this change has another result now." and how many changes wait behind it, with a button that opens the re-check preview
  (see Change preview). It shows for the change held first.
- **The day's panel** opens the workout:
  - **The plan's voice:** today, the small line above the title says what the plan holds: "Plan says
    easy", "Plan says race", "Plan says strength". "Plan says" is the app's name, so it stays English
    in every language: "Plan says: könnyű", "Plan says: locker". The line keeps its plain word on
    another day, on the workout page, for an activity the runner planned, and once the session is
    done, recorded or skipped: the plan never comments on a run that didn't happen.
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
  - **With a start time:** the time stands after the words above the title, "Plan says threshold ·
    18:00", until the session is done, recorded or skipped; a missed one keeps it. The day's other session, a
    planned activity and the next run under a rest day show theirs in their quiet line. The week
    strip only reads it out.
- **Rest:** a neutral panel, not a link. Today, "Plan says" stands above "Rest" and runs into it.
  "Yesterday was hard. Today is when it pays off." after a done run whose day was Threshold or Hard, a
  race or a tune-up, else "Nothing planned today.", or "Nothing planned." on another day. Under it,
  the next run in its own colour.
- **Rows:**
  - "Log run" today and on a missed run, "Add your treadmill speeds" on a waiting one, "How did it
    feel?" on a done run without an effort.
  - "Link a run", with a plus icon, when a run made on that day isn't linked yet: its distance, time and
    app, or how many there are. Its sheet is the one of the workout page, with the runs of that day only.
  - The day's other session, such as strength after the run.
  - Apple Watch, until the run is logged or recorded: "Sent to your Apple Watch" with a check, when it will
    be sent, what went wrong, or "Turn on". Races are not sent. No row when no Apple Watch is paired.
  - Calendar, on iPhone only and on every day, while its switch is on but access, an account or the
    calendar is missing or an update failed: "The calendar isn't being updated. Tap to see why." It
    opens the Calendar page.
- **Outside the plan:** a notice with the plan's dates and "Go to plan start".
- **Without a plan:** the header, a notice when the last import failed, then a panel, "No plan
  yet", "What's next?", one line on what a plan gives and **Start a plan**, which opens setup. Under
  it, the calendar's row when there is one, and "Done today" lists the day's runs and activities.
- **Not built yet:**
  - A readiness note, only when relevant: "HRV is below your usual. Want an easier version?" It opens
    a change preview.
  - **Open in openGym** with sync status, for strength.
  - A quick session ("Not on the plan? Give me a session").

### Plan
Plan shows one week. The other weeks, the plans, the paces and the changes have pages of their own
(mockups P1 and P3 to P7). From top to bottom: header, overview, adjust, the week, rows, New plan.

- **Header:** "Plan", with the race and its date under it ("Spring 10K, 14 March"). A plan without a
  race shows its name and its length.
- **Overview,** one panel:
  - **Figures,** for a race: the countdown ("Race in 6 weeks 4 days"), the estimated finish, and your
    goal if you have one.
  - **Chart:** a bar per week, as high as its planned distance, or its time when not every week has a
    distance. The bar is `inset` and fills with `ink` from the bottom by the share of its runs that are
    done.
    - The week shown below has a ring, and this week a bold number. From 17 weeks on, not every week
      has its number.
    - The phases, such as Base, Build, Peak and Taper, stand under their weeks; a name that doesn't
      fit becomes its first letter. The race is a flag over the last bar.
    - Tap a week to show it below. The page scrolls only when the week's title is out of view.
- **Adjust,** a panel: "Not feeling well, or going away?", "Tell the plan, and it makes room for it.",
  the quiet buttons **Not feeling 100%** and **Going away**, which open their sheets, and a row **More
  ways to adjust**, which opens the Adjust sheet.
- **The week,** a panel: "Week 3", then a line with its dates, its phase, "Cutback week", what was
  adjusted ("Away", "Easing off", "Tune-up race", "Building back") and its distance or time ("12 of
  34 km" once something is done). Beside them, round buttons for the previous and the next week, off at
  the ends of the plan.
  - It opens on this week, before the plan on the first and after it on the last. Another week stays
    when you come Back to Plan, and is forgotten after another tab.
  - **A row per day:** weekday, shape, name and size, then a check when done, else a chevron. Under the
    name: "Skipped", "Missed", "Recorded" for a run that waits for its treadmill speeds, the type and
    intensity of strength, or a tune-up's target. A start time has its own line under that, in the
    same style.
  - **Today's row** is filled with the day's effort colour; on a day with strength, rest or a skipped
    run with `inset`.
  - A session opens its workout, a rest day opens Today on that date.
  - **Drag a session to another day** of the week: hold it for a moment by touch, or drag it with the
    mouse. The row lifts on `inset` with a shadow and follows. Days that can't take it fade, and the day
    under it has a frame in `ink`. The drop opens the change preview; anywhere else, and Escape, puts
    the row back. A run or strength session that is done or past, and a race, stay in place. Move to
    another day on the workout does the same without dragging.
  - **All weeks,** a quiet button under Sunday, opens every week.
- **Rows,** in one panel, each with what is behind it:
  - **Your plans:** why the next plan couldn't be built or this one extended, else that past plans
    couldn't be read, else "Next: Recovery, 1 week", else "Past and next plans".
  - **Paces and zones:** "Fitness today: 10 km in 51:53" for a race, else "What your sessions are based
    on".
  - **Changes,** once there is one: "Last one 21 Dec, with Undo".
- **New plan,** a quiet button with a plus icon. It is left out when stored data couldn't be read.
- **Without a plan:** "Plan" with "No plan right now", the same Start a plan panel as Today, then
  Past plans when there are any. Pages of the current plan open Today instead.
- **Adjust** opens a sheet of rows, with "You see every change before it happens." under its title:
  - **Life gets in the way:** Not feeling 100%, Going away, At altitude.
  - **Add something:** Tune-up race, Activity.
  - **Change the plan:** Running days, Volume and difficulty, Race time, Goal time.
  - Goal time is only there for a race, and Race time not for run/walk. A tune-up race is off without
    a goal race.
  - Every option ends in a change preview.
  - A change never touches a run that is done: days off and easing skip its day, and days, volume,
    difficulty and units start from a later Monday.
- **All weeks,** "Hold a session to move it": a panel per week, "Week 3" with its distance or time at
  the right, then the line and the rows as on Plan.
  - A session can also be dragged to the week before or after the one it was planned for. Days that
    can't take it fade in every open week, and a drop between two weeks puts the row back.
  - **Earlier weeks** are folded behind a button, "2 earlier weeks". They are still open when you come
    Back from a workout. A plan that is over folds none.
- **Your plans:**
  - **Now:** the plan's name, its dates and "Week 6 of 10". An open-ended plan says "Week 6". It opens
    Plan.
  - **Next:** the next plan with "Set up next plan", or Change and Remove, and what went wrong with it.
  - **Past:** past plans with their dates, outcome, distance and race time, when there are any.
  - **New plan,** the primary button.
- **Paces and zones:**
  - **Fitness today,** for a race: the time for the race distance and where it comes from. It opens the
    pace check.
  - Pace zones and heart rate zones, a table each.
  - **Notes on your plan:** its warnings, then "Your paces come from a VDOT of 38.3.", or that the
    sessions go by effort. Warnings that differ only in their week share one line: "Weeks 4, 8 and
    16–18: …". Three or more weeks in a row become a range.
- **Changes:** the last 20 applied changes, each with its date and Undo. An older one first asks, as
  it also undoes the later ones. With none left it says "No changes to undo."
- **A past plan and the next plan** open one page with a back button: the chart, every week, the zones
  and the notes, without actions. Nothing is folded and no row is today's. A week tapped in the chart
  scrolls to its panel.
- **Pace check,** a page that opens from Fitness today on Paces and zones, and from "Why" in a pace
  suggestion:
  - **The status** as a figure: "On target", "Running fast" or "Struggling", with "Since 2 Dec" under
    it. It judges the last three sessions with rep paces. Without one it reads "No paced runs since 2
    Dec".
  - **Speed / Long** switches between the two kinds of session.
  - **Chart:** a column per session, with its slowest to fastest rep against the target band. The mark
    has the colour of the effort you logged, which also stands under the date. The chart scrolls
    sideways inside the panel when the sessions don't fit, and opens on the newest session at its
    right end. Switching between Speed and Long opens it there again.
  - Sessions without rep paces are listed under the chart.
  - A plan that sets paces by effort has no pace check, and the page says so.
- **Not built yet:**
  - A List / Month toggle: the month view shows micro shapes in a grid.
  - Strength setup.
  - On Paces and zones: your setup answers and export (an ICS feed URL). Export as JSON is in Settings.

### Workout detail
- **Hero:** the day's panel from Today as the top of the page, up to the edges of the screen: back,
  date, "More", then the same words, shape and figures. Strength and skipped runs have a neutral one.
  - A start time stands after the date, "Thu 26 Nov 2026 · 18:00", until the session is done,
    recorded or skipped.
  - **More** opens a sheet, "Change this session": Move to another day for a run and strength, Shorten
    and Hot day for a run, and Start time for every session, with the time that is set or "Not set".
    A past or logged session has no button.
  - **Move to another day** lists the days from today on, under the titles of their weeks: the week it
    was planned for, the one before and the one after. Its own day and days that can't take it are
    disabled.
  - **Start time** opens a sheet with the system's time field, Save, and "Remove the time" when one is
    set. It saves at once, without a preview and without a line in Changes, as the plan stays the
    same. A moved session keeps its time.
- **Outdoor / Treadmill switch:** paces become km/h or mph, and rests become "Walk".
- **Steps,** in one panel:
  - Warm-up, main part and cool-down, each step with its length and its pace, speed, heart rate zone
    or effort.
  - Repeats are grouped under "3 times".
  - Each step has a small tick in its effort colour; a harder step has a taller tick.
- **Watch:** the same row as on Today.
- **Why this session:** the engine's reasons, without the sentence the hero shows already.
- **Rep paces outdoors:** the log of a run with paced reps has a switch, "Add your rep paces", when you
  ran outdoors. On, it has a stepper per rep that starts at the planned pace, with the change from it.
  The left button is the faster one, as a faster pace is a lower number. The paces count for the pace
  check.
- **Log:** "Log run" from the day of the run on, or "Add your treadmill speeds" as soon as it is
  recorded, then the log with Edit and "View run". A time trial also has "Add your result", which opens
  with the best 5K of its linked run when that was outdoors.
  - **Link a run,** with a plus icon, under "Log run" or a done log without a run. It shows when
    the week of the session, the week before or the week after has a run that isn't linked yet, also
    before the session's day, but not while the session waits for its treadmill speeds.
  - Its sheet has a row per run, those of the same day first, then of the same week: the weekday and date, the time and the
    app it came from (left out for Apple's own), and the distance. A tap links and closes the sheet,
    or first opens the speeds step (section 3.4).
  - An open session moves to the day of the run when that day can take it, and the page follows it. A
    session logged by hand keeps its day and its log.
- **Race and tune-up:** where today's fitness comes from (race only), why, and the result. No steps.
- **Strength:** the checklist, then why.
- **Past and next plans:** the same page without actions.
- **Not built yet:** open warm-up, track mode, pace targets on/off (changes update the shape and
  resend to the watch), the AI's briefing (no persona, no avatar), notes, "Send again" and "Open in
  Workout app".

### Activity (history and progress)

From top to bottom: header, Health history, volume, records, fitness, all time, recent.

- **Header:** "Activity", with the distance of this month under it ("42.3 km in December") once there is
  a run this month. The round button opens Settings.
- **Notices:** saved runs that couldn't be read, and how many, as panels at the top.
- **Health history:** a panel that asks to read the runs ("Read my runs"), a progress bar while it reads
  ("Now at March 2019"; runs fill in as they come), or a notice that none were found or some failed.
- **Volume:** a Week / Month / Year / All switch (Month on first open) and, except for All, a ‹ period ›
  stepper; the distance, time and run count of the period; an `ink` bar chart. The bars are days, the
  month's Monday weeks, months and years. One without a run, also one still to come, has a short
  `inset` stub. Previous stops at the first run,
  next at today.
  - The values stand over the bars up to 7 bars; over 16 bars the labels skip every second one.
  - The title row has the same height in every period, so the panel doesn't jump.
- **Records:** 5K, 10K and Longest run with the date of each, and the panel title opens the Records
  page. "–" where there is no run that long.
- **If you raced today:** 5K, 10K, half and marathon from the plan's fitness, a small 10K trend and its
  change. The panel title opens Fitness. It is hidden until the plan has recorded a fitness.
- **All time:** runs, distance and time, with the date of the first run.
- **Recent:** the 5 newest runs and activities: a run's shape, name, weekday and date, distance, time
  and pace. A run from another app has the app's name after the date, then the climb when there is one
  ("120 m climb", feet in miles), and a run without a plan reads "Run". With more than 5, a last row
  "See all activities" opens the page of all of them.
- **No runs yet** shows in a panel; the volume, records and all time are hidden until there is a run.
- **Records page:** a row per distance (1K, 1 mile, 5K, 10K, half marathon, marathon) and the longest
  run, with the time, the run and its date. A row opens that run. Treadmill runs don't count. Until
  every run has been read it says so instead of the rows.
- **All activities page:** every run and activity, newest first, in a panel per month titled with
  the month and year ("December 2026").
- **Fitness page:** the same four estimates with a note on where they come from, the 10K trend as a line
  chart ("Faster is higher") with its change, and "What changed it": a row for each time the fitness
  moved, newest first, with its cause, date and basis, and the 10K it gave.
- **Not built yet:**
  - Shoes.

### Activity detail

The page of one run. It opens from a run in the list, a record, or "View run" on a workout.

- **Header:** a round back button, the planned session's name ("Tempo 2-1-1") or "Run", and under it the
  weekday, date and "Outdoor" or "Indoor". A run from another app has no session name.
- **Figures:** distance, time, average pace, average heart rate, the effort you gave it, and climb and
  descent when Health has them, then the planned shape under "Planned". Heart rate, effort, climb and
  descent are left out when the run has none.
- **Plan vs actual,** for a run matched to a session with paced reps: a table with each rep's pace, its
  target and the result. A rep inside its target has a check mark and "in range"; a rep outside it just
  says "fast" or "slow", as the target is the point and not the colour. Hidden when no rep has a speed,
  such as for a linked run without recorded steps.
- **Splits,** outdoors only: km or mile, pace, the change from the split before (a faster one is −) and
  heart rate. A last split that is not a full km or mile is labelled with its length.
- **Best efforts:** the run's fastest time over each record distance it covers (1K, 1 mile, 5K, 10K,
  half marathon, marathon), shortest first, as rows like the Records page. A row says "Your record"
  when this run holds the record for that distance; nothing is marked while Records is still being
  read. The same checks as Records apply. An indoor run's efforts come from the watch's distance: they
  show once its track is read, are never records, and a note says so ("The distance comes from
  your watch, so these don't count as records."). An app may correct a treadmill run's distance without its samples
  (Runna's run 8-16 % longer), so the track is scaled to the run's distance; a track more than 25 % off,
  or one that stops counting before the last 5 % of the run, gives none. Hidden when the run has none.
- **Heart rate:** the average and max, and a thin `ink` line over distance (outdoors) or time (indoors),
  with the average as a dashed line.
- **Heart rate zones:** one bar in the effort colours with the time and share of each zone. Its row
  opens the zones page, or asks for your max heart rate while there are no zones.
- **Source:** "Apple Health" or another app.
- **Link to a planned run,** a row in its own panel. It shows when the run isn't linked and its calendar
  week has a run of the current plan that is open, or logged as done by hand without a run. Its sheet
  has a row per session, those of the same day first: the name, the weekday and date, and the size. A tap
  links as on the workout page, and the page takes the session's name.
- **Unlink from {session}** takes its place on a run linked in the current plan, also when the link is to
  another app's recording of the same run. Its sheet, "Unlink this
  run?", says that the session will be open again, or stays done when you logged it by hand, and that
  the run stays in Activity. The buttons are Unlink and Cancel. The session keeps the day it moved to.
- **Delete run:** a quiet button, then a sheet. It says the track and heart rate are removed, and that
  the session stays done when one is linked.
- **A track that can't be read** is said in a panel; the figures stay. Back to a run opens it at its
  full height.
- **Zones page:** the max heart rate (a stepper, with where it comes from: your age or set by you) and
  the five zones, the first four with an editable upper limit. Without a birth date the page asks for
  one, or for a max you know. An error stands under the control that caused it. A quiet button sets it
  all back.
- **Not built yet:**
  - The planned shape as a faint background with the pace line over it.
  - Pace, elevation and cadence charts, and one shared x-axis that scrubs all of them.
  - Cadence figures.
  - Shoe and notes.

### Coach

Not built yet.

- **A chat.** Proposals from the AI arrive as change-preview cards inline, with Apply right there.
- **Quick prompts:** "I missed today", "I'm travelling next week", "something hurts", "explain
  this week".
- **Header pill** showing where it runs (Your server / Your API key / Off), which opens a "what
  leaves the device" sheet.
- **For MCP users:** a "Connect Claude or ChatGPT" card with the server URL and a token button
  (server mode only).

### Welcome

Two pages on the first launch on iPhone, before Today (mockups O1, O2, O3, O8). The web and Android
open on Today. After Delete my data they show again from page 1. Built like the setup pages, with
the progress line but no close button.

- **Page 1, "How Plan Says Run works":** three rows with a coloured icon each: your plan, on your Apple
  Watch, back from Apple Health. Under them the privacy line, behind a lock icon: "Your runs stay on
  this phone, or on your own server. They only go anywhere else if you turn that on." The footer says
  what iOS asks next, above Continue and a quiet "Not now".
  - **Continue** asks iOS for the Watch, then for Health, then opens page 2.
  - **Not now** opens a sheet, "Continue without access?", with what is missed without each, and
    **Allow access** (as Continue) or **Not now**, which asks nothing, turns the watch off and opens
    page 2.
  - Without a paired Apple Watch, or without WorkoutKit, the Watch row, the Watch ask and the Watch line
    of the sheet are left out. The Health row then says that runs recorded with other apps come in
    through Health, ready to link to your plan.
  - Left out only when the Watch was asked before (or none is paired, or there is no WorkoutKit) and
    Health read-back was asked and not reset since (or Health is unavailable). Delete my data resets the
    Health read-back, so page 1 shows again and its Continue turns it back on.
- **Page 2, "Where should your training live?":** three choices, "This phone only" (chosen first),
  "My Plan Says Run server" (the connect sheet) and "A file from before" (the restore preview), then
  Continue. "You can change this later in Settings." A round back button returns to page 1 when
  page 1 was shown. Without page 1 it is the only page, and shows no progress line.
- Health import and reading past runs wait until the welcome ends, and the Apple Watch sheet never
  shows over it.

### Plan setup (onboarding)

Pages without a tab bar, one topic each: plan kind, the race (or base, or the race you ran), you, your
week, fitness, start date, strength, style, then the preview.

- **Top:** a round back button, a progress line and a round close button. Close, and Back on the
  first step, return to the page that opened setup. With nothing before it they go to Plan, or to Today
  when there is no plan.
- **Heading:** a small word for the topic ("About you"), the question, and one sentence on why it is
  asked.
- **Answers** are rows with a ring in a panel, or chips, weekdays, steppers and fields on the page. A
  label that only repeats the question is there for VoiceOver alone.
- **Bottom:** Continue stays in view, and the page fades out above it. It is off until the step is
  answered. A double tap counts as one, so no step is skipped.
- **First step:** the plan kinds. Units, restore, export and delete are in Settings.
- **Preview:** the plan's name with its dates, length and distance, the weekly chart, the plan's
  warnings (grouped as in Paces and zones), and "Built from": a row per answer that opens its step.
  Create plan asks first when it replaces a plan.
  - A plan that can't be built says why in a notice, with a button to the answer to change.
  - The weeks of the chart open nothing here.
- **Second plan:** the same steps with your last answers filled in. A plan after the current one shows
  its start date instead of asking for it.
- **Not built yet:**
  - The fitness estimate from Apple Health: "Your recent runs suggest about 52:00 for 10K."
  - A second plan as a single summary screen.

### Settings

A page that opens from Today and Activity. Each group is a label above a panel of rows. It stays
short: Calendar, Your server and Your data are one row each that open their own pages (mockups T1 dark and T2
light for the top level, T3 to T5 for the pages).

- **You:**
  - **Units:** km or miles. Labels change at once; a plan by distance changes only after a preview.
    - Without a plan the switch changes the unit at once.
    - When a plan by distance has weeks left to re-plan, the switch opens a sheet, "Plan in miles
      too?": one line of explanation, the Monday to start from, **Preview change** and **Not now**.
    - While the plan is in the other unit, a row under Units reads "Your plan is still in km" with
      "Change", and opens the same sheet.
  - **Heart rate zones:** the max heart rate and where it comes from. Opens the zones page.
- **Watch and Health,** on iPhone only:
  - **Workouts on your Watch:** a switch. When iOS or the device doesn't allow it, the row says why
    instead.
  - **Apple Health:** "Allow", or "Asked" with a sheet on where iOS keeps the permission.
  - **Garmin, COROS and Suunto:** "On" or "Off", with a short line when something is wrong, such as "Runs
    aren't reaching your watch". Opens the Garmin, COROS and Suunto page.
  - **Calendar:** "On" or "Off". When something is wrong, a short line under the title says what, such as
    "Isn't being updated". Opens the Calendar page.
- **Your server,** on iPhone only, after "Watch and Health": one row in a panel of its own, with no
  group label. Its value is the sync status in short: a green dot with "Up to date", an amber dot with
  the waiting or blocked wording, "Disconnected" (the key was removed on the server) or "Not
  connected", both with no dot. It opens the Your server page.
- **Appearance:**
  - **Theme:** System, Light or Dark.
  - **Language:** opens a sheet with "Same as phone" ("Same as browser" on the web) and each language
    by its own name. Without a choice the row says which language the device gives. The app and the
    open sheet change with the tap.
- **Your data:** one row in a panel of its own, with no group label. It opens the Your data page.
- **About:** source code and licence, then **Developer** (mockup P7), with the version under it.
  Developer is left out when stored data couldn't be read, as an example plan would replace it.
- **Not built yet:**
  - How far ahead to schedule workouts.
  - Workout defaults: pace targets on easy runs, open warm-up, track mode.
  - Reminders and their time, and a switch for haptics.
  - Connections: openGym, AI.

**Calendar page,** on iPhone only: the round back button and the title, then a panel with the switch
"Sessions in a calendar", off by default. Back goes to Settings, or to Today when opened from its notice.
- The note under the panel says what it does, or what is wrong and what to do. Before it is on, it also
  says that the calendar goes to an account such as iCloud, with finished runs, and, with a server
  connected, not to use the server's calendar link as well.
- Unlike the Watch row it keeps its switch when iOS refuses access or the calendar can't be found, as it
  stays wanted and works again once either is back. A calendar the runner deleted comes back only when
  they turn the switch off and on.
- When Screen Time or a managed iPhone blocks the calendars, the note says that, and not to allow the
  access, which the runner may not be able to do.

**Garmin, COROS and Suunto page,** on iPhone only: the round back button and the title, then one panel
with a note under it. Back goes to Settings, or to Today when opened from its notice.
- Not connected: two numbered rows. "1. Link your watch at intervals.icu" says what to tick there and opens
  its Connections page; "2. Connect intervals.icu" opens its sign-in. Either can come first. The note says
  what is sent and that Suunto is experimental. After a disconnect it says how removing the runs went.
- Connected: intervals.icu with "Connected as …", a status row like the server's, and "Disconnect". The
  note also says that Garmin gets the runs of the next 7 days, and that new ones can take a few minutes.
- **Status row,** the most pressing first: Access ended (grey dot, Connect again), "Can't reach
  intervals.icu", "Couldn't update your runs", "No watch connected", "Upload is turned off", runs that
  didn't reach the watch or couldn't be sent, "No threshold pace" and "Up to date" ("6 runs sent", green
  dot). Just after sending it says "Checking whether they reach your watch…", as a refusal takes a while. What is put
  right at intervals.icu gets a row that opens its settings.
- **Disconnect** opens a sheet that says the upcoming runs are removed there. When the access has ended
  they can't be, so it offers to connect again first, or to disconnect anyway.
- Today has a row that leads here when runs don't reach the watch, never for a lost connection.
- Opening the page looks at intervals.icu again. Coming back to the app does so too, but not within an hour
  of a look that found nothing wrong, as all runners share the requests the app may make.

**Your server page** (T3 connected, T4 not connected), on iPhone only: the round back button and the
title, then the server group. The connect, "Which training to keep?" and disconnect sheets open from
here. Back goes to Settings.
- Not connected: "Connect a server" ("Optional. Without one, your training is kept on this phone."), which
  opens a sheet for the server's address and then the server's own sign-in page. Connected: the host
  with "Signed in as …", a status row, and "Disconnect". The group's note is under the panel.
- **Status row:** a title and a sub line, a dot and sometimes a quiet button. The dot is green
  (`--good`) when up to date, amber (`--warn`) for every waiting or blocked state, and grey when
  disconnected. It repeats the words and is never the only signal, so it is hidden from VoiceOver.
  States: Up to date ("Synced 5 min ago", Sync now), "N changes waiting" (Sync now; offline "Can't
  reach the server", Try again), a change to check again on Today, "Update your Plan Says Run server",
  "Update Plan Says Run", "Can't sync a change" (too large), "Can't sync", "Disconnected" (the key was
  removed on the server, Connect) and "Which training to keep?" (Choose).
- **Which training to keep?** A sheet with "This phone's" and "The server's", each with its summary and
  what it replaces. The one you don't keep is saved as an export file first. It opens after a
  sign-in when both sides have training, and while connected when the server's training was replaced
  on another device. Cancel leaves the phone disconnected.
- **Disconnect from {host}?** Training stays on the phone, changes stay there from now on, the server
  keeps its copy. It counts changes that haven't reached the server.

**Your data page** (T5): the round back button and the title, then Export everything (JSON) and
Export runs (CSV) through the share sheet, Restore from a file with a preview, and Delete my data.
Their sheets open from here. Delete's sheet lists what is deleted and what isn't, and offers the export
first. While one runs, the others are off. A note says what the files hold, and a message how it
ended. Back goes to Settings. After a restore or a delete the page is replaced by Today, so Back
from Today lands on Settings.
- **Connected to a server:** Restore is off ("Disconnect from your server to restore from a file."),
  as the server would undo it. Delete also disconnects, which the sheet says; the server keeps its copy.

**Web build:** Calendar and Your server are left out, as they need the iPhone app; Your data is there. A
link to `#/settings/calendar` or `#/settings/server` shows Settings.

**When the Watch is asked for:** once there is a plan, or without one once the Watch is turned on in
Settings, a sheet explains it before iOS asks. When the Watch permission is refused, it asks only to
read back runs, and says where to allow workouts on the Watch. Without a paired Apple Watch the sheet is
"Your finished runs" and asks for Health alone.

### Browser demo

The public demo is the web app with an example runner. It leaves out the Developer page and
has its own "not found" page. It adds only this, built from the parts above.

- **The note on Today:** the first notice under the week strip, while the example is shown: a title
  in 600, "This is a demo", a sentence on where the data stays, **Start with your own plan** and
  **Hide**. Once hidden it stays hidden in that browser.
- **The Demo group** stands first in Settings: a sentence, then the rows **Start with your own plan**
  (over the example only) and **Reset the example**. Under the panel: runs from the Watch and from
  Health need the iPhone app. The sentence is the note's over the example; with an own plan, that it
  is only in this browser and can be exported under Your data; without a plan, that what is entered
  stays in this browser.
- **Both actions ask first** in a sheet. A reset over an own plan says that the plan is deleted and
  that this can't be undone. While the data is cleared the sheet is locked; if that fails, it stays
  open and says that nothing was deleted.

### Website

One page at plansays.run (`packages/site`; mockups W1, W2 and W3), for runners who don't open GitHub. It
is a training week: each day is a section with one idea, and the pictures and figures are the demo's.

- **The top** has "Plan says run." and the week of the demo as seven bars, as in the week strip. Each
  leads to its day.
- **A day** opens with a divider: seven segments in the columns of the week at the top, all in `line`. The
  day's own segment has its `fill`, or `ink-2` on a rest day. Under it stand the day on the left and its
  session on the right.
- **A run** is a panel in its effort colour, strength a panel in `ink`, and a rest day text on the
  background with a smaller title.
- **Everything shares one left and one right edge,** and the gap between days is always the same.
- **`line`** in light is `#DCDCD8` here, as the app's is too faint for the divider.
- **Titles** reach 56 in a panel, so the longest fits on two lines in Inter too.
- **Narrow,** under 760 px or with large text, it is one column, and the days at the top are letters.
- **The whole week shows without scrolling** in a laptop's window, from 625 px high. In a low window the
  title, the bars and the space around them shrink together; the text keeps its size.
- **Nothing moves,** and the page has no script. It follows the device's light or dark.
- **Text:** "free and open-source", not just "free". "When your next race is", never "your race", which
  has a second meaning.

### Developer and error pages

- **Developer** opens from Settings, also without a plan: example plans as rows, and a box for a
  request as JSON. It is in English only.
- **A page that can't be shown** says why, with a button that leads on or the back button. Its text is
  the title when it has no other.
- **When deleting the data could not finish,** the app only says so and asks to be reopened.

### Server pages (assistants)

The server's own pages, plain HTML in its own style, not the app's screens.

- **Connect,** for an assistant: the assistant's name (marked as given by the assistant, not verified),
  the address it returns to, and one row per category (Plan, Runs, Fitness, Profile, Strength) with
  Nothing, See, or See and change where changing exists. The rows start from what the assistant asked
  for, or from the defaults; what the runner picks is the grant.
- **Account, Assistants:** after Devices. One row per connected assistant: its name, its categories
  ("Plan: see and change · Runs: see"), when it connected and when it was last used, and
  "Disconnect", which ends all its access at once. Empty: "No assistants connected." Device keys stay
  in Devices.

## 6. On the watch (WorkoutKit)

The Workout app controls the screens, so Plan Says Run can only shape:
- **Names:** short and clear, e.g. "Tempo 2-1-1", "Long 16k".
- **Step structure:** warm-up, repeat blocks and cool-down.
- **Alerts:** outdoors, the pace range of each step that has one. On the treadmill the speed is in the
  name of the step.
- **Not built yet:** open steps for "open warm-up" and "track mode", and heart rate zone alerts for
  easy runs when pace targets are off.

Our own watch app, if built later, follows this design system: neutral, with the effort colour
filling the screen per step, and tabular numbers.

## 7. Accessibility

- Text has a contrast of at least 4.5:1 in both themes, on the base colours and on every fill. A test
  checks the tokens.
- Effort is always encoded twice: by colour and by height or label.
- Every gesture has a button or key that does the same.
- VoiceOver reads a shape as the efforts in it: "Effort shape: easy, threshold". The steps under it
  say the rest. What is on the screen twice is read once: the bar of the heart rate zones is left out,
  as the list under it says the same.
- Every page has a title for VoiceOver, and the focus follows the page (section 4).
- **Messages are announced:** an error, a hint on an answer, and how an export, a restore or a delete
  ended. The place of a hint is on the page before its text, so a screen reader sees the change.
- Hit targets are at least 44 pt. The grabber is 31 high, but a tap just above it closes the sheet too.
- **Large text:** text grows up to twice its size (section 2). From 1.1 times on, what stands side by
  side goes one under the other:
  - **Header:** the "Today" pill goes under the title.
  - **Rows:** a value, segments or a button go under the title.
  - **Figures** stand one under the other.
  - **Steps:** the target goes under the name.
  - **Plan's days and the list of runs** keep their shape one step of iOS longer (1.12 times) and
    from 1.15 times lose it, with the size or the figures under the name. A step further, Plan's day
    names break on a 375 pt wide phone.
  - **Tables:** cells wrap. A rep has its target and result on a second line, a heart rate zone its
    range, and on the run page each zone has a line.
  - **Change preview:** the date, the old day, and the new one under it behind the arrow.
  - **Fields** stand one under the other, and chips as many beside each other as fit.

## 8. Build notes

- Design tokens live in one file of CSS variables, `packages/app/src/styles/tokens.css`. Native Swift
  views (widgets, watch), if built later, take their values from it.
- A size of text is written as `calc(17 * var(--u))`, so it follows the text size. `--u-big` is for
  text of 24 and more, `--u-title` for panel titles. `data-text="large"` on the root marks the layout
  for large text.
- Shapes and charts are our own HTML and SVG, without a chart package, to stay light.
- **The logo's drawing** is `packages/app/brand/logo.svg`. `npm run icons -w @plansays/app` (Node 24)
  makes that file, the app icons, the browser icons and the logo of the launch screen. Change the
  drawing in its script, `packages/app/scripts/makeIcons.ts`, as a change in the file itself is
  overwritten.
- **The loading screen** stands in `packages/app/index.html`, so it shows before the scripts load. It has
  its own copies, to change by hand:
  - The drawing. A test compares the track and the straight with the logo, but not the paths of the
    light and the gap.
  - `bg` and `ink`. A test compares them with the tokens.
- The launch screen has a copy of `bg` in `LaunchBackground.colorset`, and the icon script one of `ink`
  and `fill-4`. No test compares these with the tokens.

## 9. Mockups

The mockups are in `design/mockups/`. Some of their text is not in the app, as it has no data for it.

The Plan screen's are P1 (Plan), P3 (All weeks), P4 (the Adjust sheet), P5 (Your plans), P6 (Paces and
zones), P7 (Developer), P8 (a drag across weeks) and P9 (its preview).
