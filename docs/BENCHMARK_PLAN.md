# Reference plan: Runna 10K (Powerade Frost, 24 Jan 2027)

Source: `reference/Powerade Frost 10km Plan Overview.pdf` plus workout screenshots in `reference/screenshots` (IMG_2512–2575). Both stay local and are never committed.

**Inputs**
- Advanced, 4 runs a week (Mon, Tue, Thu, Sat), long run on Monday.
- 10K estimate 52:00; weekly volume 34 km; longest run 11 km.
- Progressive volume, Challenging difficulty, flat course.
- Strength: 2 a week (Wed, Thu), 45 min; stretch & stability on Tuesday.

This plan is a **benchmark for the Plan Says Run plan engine**. Given the same inputs, it should produce
something with a similar shape. It doesn't have to match exactly.

## The plan

| Wk | Mon (long) | Tue | Wed | Thu (quality + legs) | Sat | Total |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 10 km long | 7 km easy | Upper | 7.5 km Progressive Run + Legs & Core | 6 km 400m Repeats | 30.5 |
| 2 | 11 km progressive long | 8 km easy | Upper | 5.5 km Drop Set + Legs & Core | 9 km easy | 33.5 |
| 3 | 13 km long | (rest)¹ | 8 km easy + Upper¹ | 8 km Tempo 2-1-1 + Legs & Core | 6.5 km Broken Miles | 35.5 |
| 4 | 7.5 km long | 5.5 km easy | Upper | **6 km 5K Time Trial** + Legs & Core | 7 km easy | 26.0 |
| 5 | 15 km long | 9 km easy | Upper | 7.6 km Rolling 300s + Legs & Core | 7.9 km 600m Madness | 39.5 |
| 6 | 17 km Block Long Run | 8 km easy | Upper | 8 km 1km Repeats + Legs & Core | 9 km easy | 42.0 |
| 7 | 15 km long | 9 km easy | Upper | 10 km Tempo 5km + Legs & Core | 10.2 km 800m Repeats | 44.2 |
| 8 | 14 km long | 7.5 km easy | Upper | 7.6 km Drop Set + Legs & Core | 9 km easy | 38.1 |
| 9 | rest | 7.4 km Taper 400s | Upper | 5.5 km easy | rest; **Sun: 10K race** | 22.9 |

¹ In week 3 the user moved things around: the easy run went to Wednesday and Tuesday became
stretch & stability.

## Structure patterns (rules for our engine)

**Weekly rhythm**
- **Fixed slots:** long run Mon, easy Tue, quality Thu, and a second quality *or* easy run on Sat.
- **Quality sessions alternate:** odd weeks have 2 (Thu + Sat), even weeks have 1 (Thu, with Sat
  easy). That keeps the hard load at about 1.5 sessions a week.
- **Hard days are hard:** legs & core on the same day as the Thursday quality session; upper body
  on the Wednesday easy/rest day. This is exactly the rule in PRODUCT.md, and Runna does it too.

**Volume and mesocycles**
- **Build 3 weeks, cut back 1:** 30.5 → 33.5 → 35.5 → **26** (cutback) → 39.5 → 42 → 44.2 →
  38.1 → taper 22.9.
- **Weekly increase:** about 8–10% inside a block. The jump after the cutback is from the last
  loaded week (35.5 → 39.5, about +11%).
- **Peak:** about 1.3× the starting volume (34 → 44).

**Long run**
- **Progression:** 10, 11, 13, 7.5 (cutback), 15, 17 (peak), 15, 14, none in race week.
- **Peak long run** is about 1.7× race distance for a 10K and about 38% of peak weekly volume.
- **Long-run variety:** plain, progressive (week 2), and block (week 6: 9 km easy + 8 km at about
  marathon pace).

**Recalibration**
- **Time trial in the cutback week** (week 4: 5K TT). It gives a fresh fitness number at the point
  where the plan is about to load harder. Our engine should do the same and offer to update the
  paces afterwards.

**Taper**
- **One week:** about 50% volume, no long run, a short sharp session (Taper 400s) early in the week,
  an easy run 3 days out, and 2 rest days before the race.
- **Strength in race week:** upper body only, no legs.

**Session variety**
- 13 different named quality sessions in 9 weeks, almost no repeats; Drop Set appears twice, in
  weeks 2 and 8.
- Named types:
  - Repeats: 400m Repeats, 1km Repeats, 800m Repeats, Rolling 300s, 600m Madness.
  - Mixed sets: Drop Set, Broken Miles.
  - Tempo / progression: Tempo 2-1-1, Tempo 5km, Progressive Run.
  - Specials: Time Trial, Taper 400s.
- Our engine needs a **session library**: templates with parameters (rep distance, count, rest),
  each with a purpose ("VO2max", "threshold", "speed/economy") so the "why" text comes for free.

## Workout anatomy

| Session | Warm-up | Main | Cool-down |
| --- | --- | --- | --- |
| Easy 8 km | none | 8 km "conversational", **no faster than 5:55/km** ("a limit, not a target") | none |
| Tempo 2-1-1 (wk 3) | 2 km easy (≤ 9.9 km/h) | 2 km @ 5:16 (11.4 km/h), 120 s walk; 1 km @ 5:00, 90 s walk; 1 km @ 5:00, 90 s walk | 2 km easy |
| Broken Miles (wk 3) | 1.8 km easy (≤ 6:05/km) + 90 s walk | **2×** (1.2 km @ 5:00, 120 s walk, 400 m @ 4:40, 60 s walk) | 1.5 km easy |
| 1km Repeats (wk 6) | 2 km easy (≤ 5:55) + 90 s walk | **5×** (1 km @ 4:50 [4:40–5:00], 90 s walk) | 1 km easy |
| Tempo 5km (wk 7) | 3 km easy (≤ 5:55) | 5 km @ 5:05 [4:55–5:15], 150 s walk | 2 km easy |
| Block Long Run (wk 6) | none | 9 km conversational + 8 km @ 5:40 | none |

**Conventions worth copying (as data rules, not as visuals)**
- Easy running has a **pace ceiling only** ("no faster than"), never a target.
- Hard steps have a **target with a ±10 s/km window**. That maps straight to a WorkoutKit
  `SpeedRangeAlert`.
- Rests are **walking rests by time**.
- Warm-up is 1.8–3 km and cool-down 1–2 km. Longer sessions get longer warm-ups.
- Treadmill mode converts pace to km/h.

## Paces vs Daniels VDOT

A 52:00 10K gives **VDOT 38.2**. Daniels' training paces for that, against Runna's:

| Zone | Daniels (VDOT 38.2) | Runna |
| --- | --- | --- |
| Easy (upper limit) | 6:04/km | 6:05 (wk 3) → 5:55 (wk 6+) |
| Marathon | 5:42 | 5:40 (block long run) |
| Threshold | 5:17 | 5:16 (wk 3) → 5:05 (wk 7) |
| Interval (VO2max) | 4:52 | 4:50 (wk 6) |
| Repetition | 4:35 | 4:40 (400 m reps, wk 3) |

**Conclusions**
- **Runna's paces are essentially Daniels VDOT.** The later, faster paces suggest the estimate was
  updated mid-plan (time trial or Pace Insights) to roughly VDOT 40, about a 50:00 10K.
- **VDOT with periodic recalibration is a sound, fully open basis** for the Plan Says Run pace engine.

## What we do differently

- **Same structure, our own sessions and names.** We build our own session library with
  plain-language purposes.
- **Recalibration is visible and explained.** After the time trial: "Your 5K suggests 50:10 for
  10K. Update paces? Threshold 5:17 → 5:05." It goes through the change preview.
- **Explicit strength–run coupling** in the engine and the UI (a warning when moving Thursday),
  rather than just fixed weekday slots.
