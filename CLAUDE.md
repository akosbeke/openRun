# Plan Says Run: Instructions

These instructions take precedence over skill defaults. Where a skill and this file disagree, follow this file.

## Project

Plan Says Run is an open-source, non-commercial, self-hostable running coach. It covers the useful functionality of Runna, Garmin Coach and Apple Workouts with its own design. It generates a plan from a goal race, current fitness, schedule and level. It adapts the plan, sends structured workouts to the Apple Watch, and exposes an MCP server so an AI assistant can adjust the plan.

**Audience:** every runner, from beginner to elite, with any life pace. The user is one runner, not the target: a case the user doesn't have (missed weeks, illness, run/walk, high mileage) still gets designed for. Defaults suit the average runner at each level; the user's own habits are evidence, not the spec.

Source-of-truth documents (read before designing or building):

| File                                | Holds                                                                                                     |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `docs/PRODUCT.md`                   | Feature selection (keep / change / leave out), strength–run coupling rules, onboarding flow, decisions    |
| `docs/DESIGN.md`                    | Visual system ("Colour of the day", effort colours, Apple's system font with Inter elsewhere), components, screen specs |
| `docs/RESEARCH.md`                  | openGym architecture notes, WorkoutKit / HealthKit / Garmin / Strava findings, proposed architecture      |
| `docs/BENCHMARK_PLAN.md`            | The user's real 10K plan as a benchmark for the plan engine (volumes, rhythm, VDOT pace check)             |
| `docs/FEATURES.md`                  | What the app does today, for runners; linked from the README                                              |
| `CHANGELOG.md`                      | What is new in each release, for runners, and how to update; CI publishes the release from it             |
| `docs/RELEASING.md`                 | How to make a release, step by step                                                                       |
| `design/mockups/`                   | Mockup sources (Design canvas `.dc.html` files); the live canvas is the user's private artifact           |

### Layout

The plan engine is in packages/engine and the web app (plan viewer) in packages/app.

```
packages/engine/   Plan engine: pure TypeScript library (`@plansays/engine`)
packages/engine/cli/        Fixture writer
packages/engine/fixtures/   Example plan requests (benchmark and edge cases)
packages/text/     All text the app shows, one entry per sentence: pure TypeScript (`@plansays/text`)
packages/text/cli/          Plan preview CLI
packages/app/      Web app: React + Vite (`@plansays/app`), phone layout
packages/app/ios/  iOS shell from Capacitor (Swift Package Manager); generated, not linted
packages/site/     Website plansays.run: plain HTML and CSS (`@plansays/site`)
packages/capacitor-watch/  Swift plugin that schedules workouts on the Apple Watch (WorkoutKit)
docs/              Product, design, research, benchmark and features documents (committed)
docs/superpowers/  Specs and plans (working documents, gitignored)
design/mockups/    Design canvas sources (committed)
reference/         openGym clone, Runna screenshots, plan PDF (local only, gitignored)
```

### Stack (proposed, confirm in brainstorming before relying on it)

- **Plan engine:** TypeScript, pure functions, no I/O, shared by the app and the server. Daniels VDOT paces, periodisation, adaptation rules, strength placement.
- **App:** React web app wrapped with Capacitor for iOS; native Swift plugins for WorkoutKit (scheduling workouts on the Apple Watch) and HealthKit (reading results).
- **Server (optional, self-hosted):** Node, plus an MCP server in front of its API.
- **Local-first:** the app works fully on the phone without a server; the server adds sync, the web UI and MCP.

### Commands

Run from the repo root (npm workspaces; the scripts run in every workspace):

```
npm test              # vitest run
npm run e2e           # Playwright end-to-end tests of the web app and the website (needs the browser below)
npx playwright install chromium  # one-time browser download for npm run e2e
npm run dev           # web app dev server (Vite)
npm run typecheck     # tsc --noEmit
npm run lint          # eslint .
npm run format:check  # prettier --check .
npm run build         # build every workspace (Node 24)
npm run build:demo -w @plansays/app  # build the public browser demo into packages/app/dist-demo
npm run e2e:demo -w @plansays/app    # browser tests of the demo only; npm run e2e runs them too
npm run preview -- <request.json>  # print a plan as a table (add --why for reasons)
npm run icons -w @plansays/app  # make the logo, app icons, browser icons and launch logo from scripts/makeIcons.ts (Node 24)
npm run readme:image -w @plansays/app  # make the picture at the top of the README from the demo (Node 24)
npm run dev -w @plansays/site  # website dev server (Vite)
npm run site:images -w @plansays/app  # make the website's pictures from the demo, after readme:image (Node 24)
npm run ios:sync      # build the web app and copy it into the iOS project (Node 24)
npm run ios:simtest [-- <TestClass>]  # simulator UI tests with seeded Health data (booted iPhone simulator, Node 24; a full run also needs Docker running)
                                        # a full run takes about 10 minutes on 2 simulators; the script creates the second and shuts it down (SIMTEST_SIMULATORS=1 for one)
                                        # always use the script (it does the fresh installs, the plan and the seeder install)
                                        # while working, run only the affected class; do one full run before a PR that changes native code, storage, import or setup
xcodebuild -downloadPlatform iOS  # one-time iOS simulator download for the Swift tests
npm run connector -w @plansays/coach -- <export.json>  # local MCP test connector (preview only)
```

Swift tests of the watch plugin: `xcodebuild test -scheme PlansaysCapacitorWatch -destination 'platform=iOS Simulator,name=<an available iPhone>'` from `packages/capacitor-watch`, after `npm ci` (it builds against `@capacitor/ios` in `node_modules`).

Device builds: put your `DEVELOPMENT_TEAM` and a unique `PRODUCT_BUNDLE_IDENTIFIER` in `packages/app/ios/App/Signing.local.xcconfig` (git-ignored; see `Signing.xcconfig`). Don't set the team in Xcode's Signing tab: Xcode writes it into the shared project file.

### Constraints (decided, do not revisit without the user)

- **Works everywhere:** the app must work on Android and in any browser, not only on iPhone.
- **The browser demo keeps up:** a feature that works in a browser also shows in the demo (live from `release` on Cloudflare Pages, with a preview of `main`); extend the example in `packages/app/src/demo` when it needs data. When stored data is read differently, check that an untouched example is still made again on a new day.
- **openGym is reference only.** `reference/openGym` is AGPL. Read it for ideas and architecture; never copy its code, so Plan Says Run stays free to ship on the App Store.
- **Not a Runna clone.** Take functionality, never Runna's look, copy, names, session names, coach personas or assets. Screenshots in `reference/screenshots` show features, not layouts.
- **No Strava API.** Its terms ban AI use of the data. Activities come from HealthKit (later intervals.icu or FIT files).
- **No gamification or marketing:** no points, badges, referrals or upsells.
- **Privacy:** health and training data stay on the device or the user's own server. They go to an AI provider only when the user has configured one, and then only what the user allowed.
- **Licence:** MPL-2.0 (decided; `LICENSE` in the repo root). It must stay App Store compatible; ask before changing it.
- **Never commit `reference/`:** the openGym clone, the Runna screenshots and the plan PDF. Gitignore it together with `.DS_Store`.
- **Strength:** a strength day is a simple checklist, with an optional link to openGym. The engine places lower-body work on hard-run days. Rules are in `docs/PRODUCT.md`.

## Delivery Loop (Superpowers)

Every change goes through the same loop. Scale it to the size of the work, but never skip verification.

| #   | Stage           | Use                                                                                                                                                        | Gate                                              |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| 1   | Requirements    | `superpowers:brainstorming` (link the GitHub issue if one exists)                                                                                          | **User approves the spec**                        |
| 2   | Workspace       | Feature branch (see Workspace below)                                                                                                                       | Clean test baseline recorded                      |
| 3   | Plan            | `superpowers:writing-plans`                                                                                                                                | **User approves the plan**                        |
| 4   | Build           | `superpowers:subagent-driven-development` (default) or `superpowers:executing-plans` (small work)                                                          | Each task: TDD green, spec review, quality review |
| 5   | Test discipline | `superpowers:test-driven-development` inside every task                                                                                                    | Red seen before green                             |
| 6   | Failures        | `superpowers:systematic-debugging` for any failing test, error, or surprise                                                                                | Root cause named before a fix                     |
| 7   | Simplify        | `code-simplifier:code-simplifier` agent on the changed files                                                                                               | Behavior unchanged, tests still green             |
| 8   | Review          | In parallel: `/pr-review-toolkit:review-pr` and `/security-review` (built-in). Handle findings with `superpowers:receiving-code-review`                     | No unresolved critical/high findings              |
| 9   | Prove it        | Full test suite, linters, typecheck; for UI or HTTP changes also drive the real app (`run` skill). Then `superpowers:verification-before-completion`       | Evidence quoted, not asserted                     |
| 10  | Ship            | `superpowers:finishing-a-development-branch`                                                                                                               | **PR opens itself when clean; user merges**        |
| 11  | Learn           | Record corrections as feedback memories; propose a CLAUDE.md edit when a rule should change                                                                | —                                                 |

### Sizing

- **Trivial** (one obvious edit, typo, config value): skip stages 1-3 and 7-8. Still write or update a test where behavior changes, and still run stage 9.
- **Small** (one file or one behavior): short brainstorming (a few questions, a brief spec), a short plan, `executing-plans` inline.
- **Medium/large** (multiple files, new behavior, native code, data model changes): the full loop with `subagent-driven-development`.
- When unsure of the size, ask once, and say which size you'd pick.

### Approval Model

- The bold gates are the checkpoints: the user approves the spec and the plan, and merges the PR. Between an approved plan and the review results, work autonomously: edit files, run tests, linters, and read-only commands without asking each time.
- Always stop and ask before anything outside the approved plan, and before any action listed under Hard Never-Dos.
- If the approach fails or the plan turns out wrong, stop, explain what changed, and re-plan with the user. Do not improvise around a broken plan.

### Specs and Plans

- Save specs to `docs/superpowers/specs/` and plans to `docs/superpowers/plans/` in the repo root (Superpowers defaults).
- Do **not** commit specs or plans unless the user asks. They are working documents, not repo documentation.
- The plan's checkboxes are the task tracker. Update them as tasks complete. No separate TODO.md.

### Issues

- GitHub issues hold the roadmap; memory files only point to them. Medium and large work starts from an issue; create one if none exists.
- Work in several parts gets a parent issue with one sub-issue per part (REST `issues/{n}/sub_issues`, which takes the child's `id`, not its number).
- Label every issue by area: `engine`, `app`, `ios`, `watch`, `server`, `design`; add `device-check` when only a real phone or watch can verify it, `security` for secrets and privacy.
- The `v1` milestone holds the agreed v1 scope. Adding an issue to it or taking one out is the user's call; suggest, don't assign.
- A PR closes its issue with `Closes #n` in the description. A follow-up found during work becomes a new issue, labelled, not a note in memory.

### Workspace

- Branches: `<type>/<short-description>`, kebab-case, types `feat`, `fix`, `chore`, `docs`, `refactor`, `test` (e.g. `feat/plan-engine-vdot`). With a GitHub issue, put its number first: `feat/12-plan-engine-vdot`.
- Work on a plain feature branch in this checkout. Use a worktree (`superpowers:using-git-worktrees`) only when the work can't be done on a branch here, and say why; don't ask each time.

## Multi-Agent Use

- Default build mode is `subagent-driven-development`: one fresh subagent per plan task, then spec review, then quality review.
- Use `superpowers:dispatching-parallel-agents` when two or more tasks or investigations are independent. Send them in one message.
- Use the `Explore` agent for wide codebase searches and the `Plan` agent for design alternatives, so the main context keeps conclusions, not file dumps.
- Run the stage 8 reviewers in parallel; they are independent.
- Do not delegate a check that takes a few tool calls. Do not run Workflows unless the user asks for one.
- Brief every subagent with the goal, what's already ruled out, the files that matter, and the exact return shape. Treat its output as a claim to verify, not a fact.

## Tool and Skill Routing

| Situation                                        | Use                                                                                                                         |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| New feature, behavior change, anything to design | `superpowers:brainstorming`                                                                                                 |
| Spec ready, multi-step work                      | `superpowers:writing-plans`                                                                                                 |
| Any bug, failing test, unexpected behavior       | `superpowers:systematic-debugging`                                                                                          |
| About to say done, fixed, or passing             | `superpowers:verification-before-completion`                                                                                |
| Review feedback arrives (human or agent)         | `superpowers:receiving-code-review`                                                                                         |
| Quick review of the current diff                 | `/code-review` (built-in)                                                                                                   |
| Full pre-ship review                             | `/pr-review-toolkit:review-pr`                                                                                              |
| Security review of pending changes               | `/security-review` (built-in)                                                                                               |
| Clean up changed code                            | `code-simplifier:code-simplifier` agent, or `/simplify` (built-in)                                                          |
| New or changed types (plan, workout, session)    | `pr-review-toolkit:type-design-analyzer` agent                                                                              |
| See a change working in the real app             | `run` skill                                                                                                                 |
| New or changed screens                           | Mock up on the design canvas first when the look is not already settled in `docs/DESIGN.md`                                       |
| Improve CLAUDE.md after a session                | Propose the edit to the user, then edit the file directly                                                                   |
| A Superpowers session went badly                 | `superpowers:diagnosing-superpowers`                                                                                        |
| Write or edit a skill                            | `superpowers:writing-skills`                                                                                                |
| Library or framework docs                        | Official docs via web search (react.dev, capacitorjs.com, developer.apple.com, nodejs.org, modelcontextprotocol.io); never blog posts first |

Code navigation: prefer the TypeScript and Swift (sourcekit-lsp) LSP tools (definitions, references, diagnostics) over grep when they are available.

## Code Quality

- Simplicity first. Smallest change that solves the problem. Handle edge cases likely in real use.
- Root causes only. No temporary fixes.
- Read before editing. Match the surrounding code's naming, structure, idiom, and comment density.
- Comments only where logic is not self-evident; short. No docblocks on self-describing code. Never comment code you did not change.
- Throw early on unexpected state. Never swallow errors. Prefer explicit exception types over generic ones. Validate at system boundaries.
- No premature abstractions, no backwards-compatibility shims, no dead code, no commented-out code, no unused imports.
- One task at a time. No drive-by cleanups; mention unrelated issues instead of fixing them.
- Prefer editing existing files over creating new ones. Do not create documentation files unless asked (specs and plans above are the exception).
- For non-trivial changes, ask yourself once whether there is a simpler design before building.
- Training logic (paces, volumes, phases, adaptation, strength placement) lives in the pure plan engine, never in UI or native code.
- Keep dependencies few. Every new package needs a reason the platform or a few lines of code cannot cover.

## Testing

- Tests and code are written together, test first (`test-driven-development`). Never leave tests for later.
- Test names describe observable behavior, not implementation details.
- A bug fix needs a regression test that fails before the fix.
- Every training-logic rule has a unit test beside it. Engine output for the benchmark inputs in `docs/BENCHMARK_PLAN.md` is checked against its shape (rhythm, cutbacks, taper, pace zones), not for an exact match.
- Run the project's real test, lint and typecheck commands (see Commands).

## Security

- Never read, log, display, or commit `.env` files, credentials, API keys, or secrets.
- Flag injection, XSS, CSRF, authorization gaps, and other OWASP Top 10 issues whenever you see them, even outside the current task.
- Sanitize all input at system boundaries, including MCP tool arguments and data read from HealthKit or openGym.
- MCP and API tokens are scoped and revocable; an AI write goes through the same preview-then-confirm path as a user change.
- Dependencies: never add, remove, or update packages (including global tools) without explicit approval. When proposing one, say why it is needed and list alternatives.

## Version Control

- Commits: Conventional Commits, `<type>(<scope>): description` (e.g. `feat(engine): add VDOT pace zones`), subject under 72 chars, body for context on non-trivial changes. Add `(#12)` when a GitHub issue exists.
- Never add the agent as co-author on commits.
- PR descriptions: short, human-readable prose. Reference the issue in the title when one exists.
- Every change reaches `main` through a pull request: push the feature branch, open a PR, wait for CI (`.github/workflows/ci.yml`: lint, format, typecheck, tests, build, e2e) to pass. The user merges on GitHub with squash merge; the PR title becomes the commit, so it follows the commit format. Branch protection on `main` requires both CI jobs and applies to admins too.
- Never merge into `main` locally or push to `main` directly.
- **Releases** follow `docs/RELEASING.md`. The user's merge of a release PR is the yes for publishing it; CI does the rest.
- A PR that changes what phone and server exchange raises `SYNC_VERSION` (`packages/training/src/version.ts`). A release never does.
- **The features list keeps up:** a pull request that adds, changes or removes something a runner can do also updates `docs/FEATURES.md`; the website's features page is made from it. The README and the website's start page only change when it is a reason to choose the app or makes a sentence there untrue; suggest that to the user, don't just add it.
- Once the plan is approved and the work passes stage 9, push the feature branch and open the PR without asking (this replaces the menu in `finishing-a-development-branch`). Ask first instead when an important question is still open: an unresolved Critical/Important finding, a ruling or parked item the user should decide before the PR, or a failing check. Device checks still to do go in the PR description. Report the PR link and any pending checks.

## Hard Never-Dos

Ask first, every time, even mid-plan:

- Force push to main/master; delete branches; rewrite published history.
- Modify CI/CD pipelines.
- Run destructive commands (drop, truncate, `rm -rf`, `git reset --hard`, `git clean`).
- Touch the user's homelab: running containers or stacks (Portainer), their openGym instance, or any data in it. Reading their openGym through its MCP for context is fine; any write needs a yes.
- Publish anything externally (App Store, TestFlight, Connect IQ store, package registries, public artifacts).
- Edit lock files by hand.
- Commit secrets, health data, or anything from `reference/`.

## Don't Guess

- Never fabricate URLs, file paths, API endpoints, class names, or config keys. Search, or ask.
- Apple framework APIs (WorkoutKit, HealthKit) change between OS versions: check developer.apple.com for the target version before using one.
- Do not assume unstated requirements or architecture. Brainstorming exists to surface them; use it.
- A clarifying question is cheaper than a wrong implementation.

## Learning Loop

- Review this project's memory index at session start.
- After any correction or mistake, save a feedback memory (with the why), and mark it as global when it applies beyond this project.
- When the same correction happens twice, propose a CLAUDE.md change.

## Communication

- Direct and minimal. No emojis. Terse, factual. Code over paragraphs.
- Report outcomes honestly: failing tests are reported with output, skipped steps are named.
- Code, error messages, commit messages, PR descriptions, specs, and plans are written in clean professional English.
- When the situation is serious (data loss risk, security issue, privacy), be direct.

---
