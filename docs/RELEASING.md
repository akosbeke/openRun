# Make a release

A release is a git tag such as `v1.1.0`, the branch `release` at that tag, and a GitHub release with
notes a runner understands. You prepare it in a pull request. The owner merges it, and that merge is
the yes to publish: CI then creates all three. Nobody tags or publishes by hand.

CI publishes when [CHANGELOG.md](../CHANGELOG.md) has a section for the `version` in the root
`package.json`. An ordinary merge has none for a new version, so it publishes nothing.

Run every command from the top folder, with Node 24. The examples release 1.1.0 after 1.0.0: put your
own numbers in their place.

## 1. See what is new

```
git fetch --tags origin
git tag --list 'v*' --sort=-v:refname
git log --oneline v1.0.0..origin/main
```

The second command shows the last release at the top. The third lists every pull request merged since.
Read the ones whose title doesn't tell you what a runner notices: `gh pr view <number>`.

For the first release there is no tag yet: see [The first release](#the-first-release).

## 2. Choose the number

| Number          | When                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Patch: `1.0.1`  | Only fixes                                                                                       |
| Minor: `1.1.0`  | Something new                                                                                    |
| Major: `2.0.0`  | A runner or server owner has to do something by hand beyond the normal update                    |

Having to update phone and server together doesn't make it a major release: that is a line in the notes.
Propose the number to the owner with the list of changes, and wait for the answer.

## 3. Find out how to update

Compare the versions that decide how phone and server work together:

```
git grep -E 'const (MIN_CLIENT_VERSION|MIN_SERVER_VERSION|ENGINE_VERSION|SYNC_VERSION) =' v1.0.0 -- packages
git grep -E 'const (MIN_CLIENT_VERSION|MIN_SERVER_VERSION|ENGINE_VERSION|SYNC_VERSION) =' origin/main -- packages
```

Take the first row that fits:

| Since the last release                                  | Write under *Updating*                                                                                                  |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `MIN_CLIENT_VERSION` or `MIN_SERVER_VERSION` went up     | Update phone and server together.                                                                                       |
| `ENGINE_VERSION` went up                                | Update the server first. Until then it refuses changes from an updated phone, and they wait on the phone.                 |
| None of these                                           | Update in any order.                                                                                                    |

Then look for a change in what phone and server exchange that did not raise `SYNC_VERSION`:

```
git diff v1.0.0 origin/main -- packages/training/src packages/server/src/sync.ts packages/app/src/lib/sync
```

A test notices a new export version, stored format or operation. It can't see that an existing one now
behaves differently. If you find that, stop: raise `SYNC_VERSION`, and the minimum versions if an older
side can't take it, in a pull request of its own before the release.

## 4. Prepare the branch

```
git switch -c chore/release-1.1.0 origin/main
npm version 1.1.0 --no-git-tag-version
```

`npm version` changes `package.json` and `package-lock.json`. It also spreads the `workspaces` line in
`package.json` over three lines, which is harmless.

Add the section at the top of `CHANGELOG.md`, below the introduction:

```
## 1.1.0 - 2027-01-31

### New

- Move a session to another week.

### Fixed

- The long run no longer lands on a day you don't run.

### Updating

Update the server first, then the app.
```

- The heading must have exactly this form, with the day of the release. The tests check it.
- Write in English, for runners: what they can do now or what works again. Leave out changes they can't
  notice, and name no files or packages.
- Leave out *New* or *Fixed* when it would be empty. *Updating* is always there, with what to update
  and anything to do by hand.
- Write links with their full address. The same text becomes the GitHub release, where a relative link
  doesn't work.

Also make the README changes that waited for this release. Commit, then look at what CI would publish:

```
node packages/app/scripts/release.ts --dry-run
```

It needs `gh`, signed in, and changes nothing on GitHub. It must list three things: the tag, the branch
and the GitHub release. If one is missing, it exists already: find out why before you go on. The commit it
shows is the one on your branch; the real one is made by the merge. Never run the script without
`--dry-run`: only CI does.

## 5. Open the pull request

Title: `chore: release 1.1.0`. Put this list in the description and tick only what you have seen pass:

```
- [ ] CI
- [ ] Server smoke test: `npm run smoke -w @plansays/server`
- [ ] Full simulator run: `npm run ios:simtest`
- [ ] Phone and Watch checks still open: (list them, or "none")
- [ ] No change in sync behaviour without a new `SYNC_VERSION`
- [ ] *Updating* matches the minimum sync versions and `ENGINE_VERSION` since the last release
- [ ] The notes match what was merged since the last release
```

- The smoke test needs Docker running. CI doesn't run it, so run it before each release.
- Start the full simulator run only after the owner says go.
- The phone and Watch checks are the owner's.

If something else is merged before the release, update the branch and check the number, the notes and
*Updating* again.

## 6. Merge

The owner merges. **Merge nothing else until the release is published**, for two reasons:

- CI tags the commit it has checked. If a later merge is checked first, the release contains a change
  that its notes don't mention.
- If a workflow file such as `ci.yml` changes on `main` in the meantime, GitHub refuses to let CI move
  `release` to the older commit.

## 7. Check it

When the `release` job of the CI run on `main` is green:

```
git ls-remote origin refs/tags/v1.1.0 refs/heads/release
gh release view v1.1.0
```

- The first command shows the same commit twice.
- The GitHub release has the notes of this version.
- The [demo](https://demo.plansays.run/) shows `1.1.0` at the bottom of Settings, without a `+` and a
  commit behind it, and the [website](https://plansays.run/) opens and shows what is new.

Tell the owner what you checked, and what is still open.

## When something goes wrong

**CI fails on `main` after the merge.** Nothing is published yet, because the `release` job waits for the
other two. If it was a passing problem, such as a download that failed, run the failed jobs again. Otherwise fix it
with a normal pull request, and add the fix to the notes if a runner would notice it. The version has no
tag yet, so that merge publishes it.

**The `release` job breaks halfway.** Run it again: on GitHub, open the run and choose Re-run failed jobs. It
does only what is missing, on the commit that has the tag.

**GitHub refuses the push of `release`** because a workflow file on `main` changed after the tag. Running
the job again doesn't help. The owner moves the branch by hand to the commit of the tag:

```
git fetch --tags origin
git push origin 'v1.1.0^{commit}:refs/heads/release'
```

Never add `--force`. If git refuses this push too, `release` is not behind the tag: stop and find out
why. After the push, run the failed job again, which creates the GitHub release.

**The job says that a newer version is already released, or that `release` is not behind.** The number is
too low, or `release` was moved by hand. Don't delete a tag or move the branch back: ask the owner.

**The release is bad.** Fix it on `main` and release a patch, such as `1.1.1`. `release` never moves back,
and a published tag never changes. There are no fixes for older versions: every release is made from `main`.

## The first release

For 1.0.0 there is no last tag, so there is nothing to compare with:

- Everything counts as new. The section introduces the app in a few lines and links the
  [features](FEATURES.md); it doesn't list every earlier pull request.
- Skip the comparisons in step 3. Under *Updating*, tell people who already run a version from `main` to update
  phone and server together.
- The job creates the branch `release`; there is nothing to move yet.
- The demo and the website still build from `main` at that moment, so the demo shows a `+` and a commit
  behind the version. That ends when the owner sets Cloudflare to build them from `release`.
