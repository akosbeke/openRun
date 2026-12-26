<div align="center">

<a href="https://demo.plansays.run"><img src="docs/images/hero.png" alt="Plan Says Run, a running plan that adapts to you: a tempo run on the phone and the coming runs on an Apple Watch" width="100%"></a>

<a href="https://github.com/akosbeke/plan-says-run/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/akosbeke/plan-says-run/ci.yml?branch=main&label=11%2C500%2B%20tests&style=flat-square&labelColor=141416&color=EC8350" alt="Tests: more than 11,500"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/licence-MPL--2.0-EC8350?style=flat-square&labelColor=141416&color=EC8350" alt="Licence: MPL-2.0"></a>

**[Try the demo](https://demo.plansays.run)** · [Website](https://plansays.run) · [Run your own server](https://github.com/akosbeke/plan-says-run/blob/release/docs/SELF_HOSTING.md) · [Build the iPhone app](https://github.com/akosbeke/plan-says-run/blob/release/docs/SELF_HOSTING.md#build-the-iphone-app)

</div>

Plan Says Run is a free, open-source running coach. Tell it when your next race is, how fit you are
and which days you can run, and it writes your plan, sends the workouts to your Apple Watch and
adjusts when life gets in the way.

**[Try it in your browser](https://demo.plansays.run)**, with an example runner's plan. Nothing to
install, no account.

## Why

A good training plan shouldn't need a subscription. There are no ads, no tracking and no
points to collect. Your training stays on your phone, or on your own server if you want one.
If you turn on the calendar, or make a calendar link on your server, your sessions also go to your
calendar account, such as iCloud. If you connect a Garmin or COROS watch, your planned runs go to
intervals.icu and from there to Garmin or COROS.

## What it does

- **Plans for your goal.** From your first run/walk to a marathon, a base without a race, or an easy
  return.
- **Tells you why.** Every session says what it is for.
- **Adapts, but asks first.** Missed a week, unwell, travelling, a hot day? It suggests a change
  and you decide.
- **Guides you on the wrist.** Workouts appear in the Apple Watch's own Workout app, and your runs
  come back through Apple Health. On a Garmin or COROS watch, the workouts arrive through a free
  intervals.icu account.
- **Makes room for strength.** Leg day goes where it won't spoil your next hard run.
- **Talks to your AI assistant, if you want.** Connect one to your own server and ask it to move
  Saturday's intervals. You see the change before it happens.

In English, German and Hungarian, in kilometres or miles.

There is more: [the full list of features](https://github.com/akosbeke/plan-says-run/blob/release/docs/FEATURES.md).

## Where the paces come from

Not from an AI. The paces build on the work of Jack Daniels, the running coach and exercise
scientist (no relation to the whiskey). In 1979 he and Jimmy Gilbert published *Oxygen Power*,
tables that turn a race result into a measure of fitness called VDOT. Plan Says Run uses their
formulas to set your training paces, and Daniels' later book, *Daniels' Running Formula*, for heat
and altitude.

The same input always gives the same plan, and you can read the code that makes it in
[`packages/engine`](packages/engine).

## Is this AI slop?

No. I build it with AI agents, but I'm a senior software engineer with more than 15 years of
experience, and I hold it to the standards I'd hold any serious software to. Features are developed
test-first, with unit and end-to-end tests, and I try them by hand too.

If you'd rather not use software built with AI, I respect that, but you may soon run out of
software.

I'm making this for people who love running and don't want another subscription. If that's you, I'm
happy if it helps you reach your goal.

## Run it yourself

See what I did there?

- **On your iPhone:** it isn't in the App Store (yet), so for now you build it from source, with a
  Mac and Xcode. [How to build it](https://github.com/akosbeke/plan-says-run/blob/release/docs/SELF_HOSTING.md#build-the-iphone-app)
- **On your own server:** optional. It syncs your devices and opens the app in any browser.
  [How to set it up](https://github.com/akosbeke/plan-says-run/blob/release/docs/SELF_HOSTING.md)
- **On your computer, to look at the code:** with Node 24, `npm ci`, then `npm run dev`.

What is new in each version, and how to update: [the releases](https://github.com/akosbeke/plan-says-run/releases).

## Contributing

Found a bug or have an idea? [Open an issue](https://github.com/akosbeke/plan-says-run/issues).
For anything bigger than a small fix, please open one before you write code.

## Licence

[MPL-2.0](LICENSE). Plan Says Run is not medical advice: if something hurts, listen to your body,
not the plan.
