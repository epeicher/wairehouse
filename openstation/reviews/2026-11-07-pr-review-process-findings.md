# PR review: what the process should be

*Findings from reviewing about 20 OpenStation PRs, mostly by outside contributors (October to November 2026), written for the software factory's `review` work.*

## TL;DR

1. **A review is not a read of the diff.** The bugs that mattered most were only found, or only confirmed, by using the change in a real browser. A review that never ran the code has to call itself "code-reviewed only".
2. **Compare BEFORE and AFTER.** Run trunk and the branch side by side, with the same seeded data. Reproduce the bug on trunk first. Without a baseline you can't tell a regression from a pre-existing bug, or a fix from a coincidence.
3. **Verify independently.** Start from the issue's own steps, not the builder's notes or the contributor's "Updated: 1, 2, 3" list. Map every earlier finding to the commit and line that answers it.
4. **Look past the diff.** Check sibling code paths, consumers of the changed component, the global blast radius of handlers, and docs and PR text that drifted during rework rounds.
5. **Calibrate the verdict.** Separate blockers, gaps and nits. Keep pre-existing issues out of the verdict. "Real but subtle" is a valid answer.
6. **Gate side effects on a human.** Nothing is posted, edited, merged or pushed to someone else's branch without explicit approval.

## 1. Evidence: what each review found, and how

All of these PRs had green CI, and most had reasonable tests, when they were reviewed.

| PR | Finding | Found by |
|---|---|---|
| [#1021](https://github.com/WordPress/openstation/pull/1021) Users: plugin profile sections | When the embedded page is not a profile form ("Invalid user ID."), `onLoad` re-narrows it forever: **280+ requests in 12 s**. Also, typing in a plugin field and then clicking the main Save says "Profile saved." but throws the edit away. | Runtime (network count; real typing and saving) |
| [#1040](https://github.com/WordPress/openstation/pull/1040) Mobile: keep classic wp-admin | On a 375 px phone the 4-segment control is 462 px wide, so "Classic" is off screen and can't be tapped. Choosing Classic from inside the phone shell leaves the shell running, but every later save returns **403**. "Automatic" then snaps back to Classic. | Runtime only (phone viewport with a mobile UA, so `wp_is_mobile()` is true) |
| [#1030](https://github.com/WordPress/openstation/pull/1030) Woo order row clicks | Clicking a non-link header cell re-sorts the list, because `closest('tr')` is not limited to `tbody`. New `stopPropagation()` calls run for **every admin link in every window**, which silences other plugins' handlers. After the rework, the docs still described the old behaviour. | Runtime (header click); reading (blast radius); re-reading docs against the final code |
| [#916](https://github.com/WordPress/openstation/pull/916) z-index during minimize flights | Every flying window shares z-index 199, so batch flights (Show Desktop, its restore) stack by creation order. A fullscreen window restores under the dock. | Reading, then **per-frame sampling** on both stacks ("under another window in 29/29 frames on trunk, 0/29 on the PR") |
| [#981](https://github.com/WordPress/openstation/pull/981) `os-table` stack-on-phone | The app runtime's morph removes attributes the server didn't paint, so the first action in an `.os.php` view turns the stacked table back into a grid. The PR's test steps used `data-os-mode="phone"`, but the real value is `mobile`. | Reading **across modules** (the component together with `app-runtime/morph.ts`); checking the PR text against the code |
| [#931](https://github.com/WordPress/openstation/pull/931) Comments: spam/trash parity | The row's Reply button was hidden, but the thread composer still replied to a spam comment, and the REST callback didn't check the parent's status. A code comment described a Core function wrongly. | Reading the sibling path and the server side |
| [#976](https://github.com/WordPress/openstation/pull/976) Repeater button names | An unescaped `querySelector` throws on WordPress-style names (`items[0][title]`) and stops `render()`. Duplicate labels collide again. The strings were not translatable. A new public behaviour was not in `static help`. | Reading, plus a crafted input |
| [#952](https://github.com/WordPress/openstation/pull/952) Editor back navigation | Generic `embedAdminPage` code hard-coded one app's DOM and the `'posts'` tab (breaks the event-driven rule). A second Posts window focused the first one. | Reading against AGENTS.md; runtime for the two-window case |
| [#1017](https://github.com/WordPress/openstation/pull/1017) Remove plan labels | One line swapped "(Phase 4 / 0.9.0)" for "(since 0.9.0)", a version stamp AGENTS.md forbids. | Reading against the house rules |
| [#1022](https://github.com/WordPress/openstation/issues/1022) issue behind #1030 | The "opens in both windows" variant **did not reproduce on trunk** (HPOS: single click, cell, double-click, preview modal). The PR said "See #1022", so merging it would not close the issue. | Runtime on BEFORE; reading the PR body's keywords |

Patterns:

- **About half the blocking findings needed runtime work**: an overflow, a 403 after a state change, a reload loop, a header click, frame-level stacking. These are invisible in a diff that looks correct.
- **The other half came from reading outside the diff**: the sibling path (#931), the module that consumes the component (#981), global side effects (#1030), and the house rules (#1017, #952).
- **Rework rounds create drift.** Docs, PR descriptions and code comments written for round 1 were wrong by round 2 (#1030 docs, #916 description, #981 test steps).
- **A stale branch can fool you.** On a branch that was days behind trunk, a "bug" (an `<os-tabs>` own `value` property shadowing the reactive accessor) was already fixed on trunk by #1001. Merging trunk made it go away.

## 2. The process

### 2.1 Frame

- Check the live state first (`gh pr view N --json state,headRefOid,mergeable,isDraft`). Never act on a closed or merged PR, or on a head SHA you didn't review.
- Read the linked issue first. Its steps and "Expected vs Actual" are the acceptance test. Note anything the issue expects that the PR doesn't deliver, and whether the body uses a real closing keyword (`Closes #N`; "See #N" doesn't close).
- Read all feedback, from three sources: issue comments, inline review comments, and review bodies (`/issues/N/comments`, `/pulls/N/comments`, `/pulls/N/reviews`). A finding raised by someone else (a bot or a human) and never answered is still open.
- Re-read `AGENTS.md` and the doc-map pages for the touched area at **trunk's** version. On long-lived branches, rules change underneath the work (AGENTS.md's "Long-lived branches re-read this file").

### 2.2 Read the change, wider than the diff

- Diff against the merge-base, then read the changed files in full.
- **Siblings**: the same action reached another way. Examples: a hidden button with the composer still live; a single path fixed while the batch path is not; the client gated but the server not.
- **Consumers**: grep every caller of a changed component, helper or event. Pay special attention to the app runtime's morph, session restore, child windows (`openChild`) and multisite.
- **Blast radius**: a listener added at document level or in capture phase, `stopPropagation`, a global CSS rule, or a z-index layer affects every window and every plugin. Ask what else matches.
- **Contracts**: a new public behaviour updates `docs/`, `static help`, and `includes/rest/README.md` for routes. A changed default needs a reason.
- **Crafted inputs**: names with brackets or leading digits, empty or missing objects, a user or post that doesn't exist, a Subscriber, a phone.
- **House rules**: AGENTS.md's hard rules, read as a checklist.

### 2.3 Verify at runtime, BEFORE and AFTER

- **Two stacks**: BEFORE is `origin/trunk`, built; AFTER is the branch head, built. Seed both with the same script. Mark the seeded rows (a `QA <n>:` prefix) and make the seed resettable (delete by marker, then re-seed).
- **Reproduce on BEFORE first.** If trunk doesn't show the bug, stop and say so. The PR may fix nothing, or something already fixed.
- **Drive it with real clicks** on the surface the reporter used (the screenshot's window title and tab strip). Scripted `.click()` or direct API calls are setup, not verification.
- **Confirm at the source of truth**: the DB row via WP-CLI, the REST status code, request counts. Pixels are not enough.
- **Exercise the states around the happy path**: the error page (#1021), the state change that flips a server gate (#1040), header rows and modifier keys (#1030), a second instance of the same window (#952), "after reload" (session restore), phone width with a mobile UA.
- **For bugs that last a few hundred milliseconds**, sample the state every animation frame on both stacks and report counts. For a screenshot, pause the Web Animation at a fixed fraction and capture the same moment on BEFORE and AFTER.
- **Then judge what a user will perceive.** A measured difference nobody can see is a Note.

Environment traps that cost hours:

- An already-open tab keeps old bundles after a rebuild, so hard-reload first.
- Scaled viewport emulation swallows clicks inside iframes, so test at real size.
- Responsive UIs hide controls below a width (Gutenberg's back button below about 782 px).
- Coordinates move between runs, so re-locate elements before every click.
- A fresh stack has the shell off for the user. Turn it on with `desktop_mode_mode` user meta.
- WooCommerce redirects the first login to wc-admin.

### 2.4 Tests

- A regression test must **fail without the fix**. Prove it: stash only the fix files (with a unique tag, restored by SHA, since the stash is shared across worktrees), run the one test, and expect red.
- Flag tests that restate the implementation, pin source text, or were loosened to match new output (AGENTS.md's testing rule).
- When a runtime bug has no test, say which test would have caught it, for example "a test that runs `morphChildren` over a stacked table in phone mode".

### 2.5 Re-review ("were the comments addressed?")

1. Number every earlier point, including the "tiny one" at the end.
2. For each, find the commit and line in `git diff <last-reviewed-sha> <head>` that answers it, and quote it.
3. Check that a test covers it and fails without it.
4. Check that CI is green on the **current** head.
5. Re-run the runtime check that found it, on BEFORE and AFTER.
6. Re-read the docs, the PR body and the comments the rework touched against the final code, because drift happens here.
7. A point is "addressed" only when steps 2 to 5 all hold. Answers like "can't happen" or "out of scope" are checked on their merits, and accepting them is fine (#1019's replies held up).

### 2.6 Verdict

- **Blocker**: a reproduced bug in scope, a broken house rule, a security or authorization gap, or data loss.
- **Gap**: the issue expects something the PR doesn't deliver. Report it, and block only if it is the bug itself.
- **Nit**: docs drift, comment accuracy, description mismatch. List these and let a human decide whether they are worth a comment.
- **Not this PR**: a pre-existing bug the change didn't make worse. Put it in Notes, and suggest a separate issue only if it is reproduced.
- **Unreproducible on trunk**: say so plainly. That is a finding, not a failure.

### 2.7 Output

- **An environment table**: URL, commit, worktree or branch, and login for BEFORE and AFTER.
- **Findings**: each with `path:line` as a permalink pinned to a SHA, the reproduction, what was observed (counts, status codes), and the suggested fix (a code sketch is welcome).
- **Manual test steps a person can follow**: clicks and what they will see, one numbered test per behaviour, each with a small BEFORE / AFTER table. No console snippets. A scenario that can only be reached in code is "covered by the automated test" and stays out of the manual steps.
- **For an outside contributor, a draft comment in two paragraphs**: (1) a personal thank-you to `@user` naming what they did well, with the wording varied between PRs; (2) what still needs to change and why, with permalinks. No private tracker links (Linear). When a re-review finds everything complete: a short thanks, or nothing.

## 3. Mapping onto the factory

The current lenses (`reviewer-code`, `-security`, `-ui`, `-ux`) cover the reading half well. These are the gaps the evidence above points at.

### 3.1 Runtime verification is only reached through the `ui` surface

`reviewer-code` is told not to run anything, and only `reviewer-ux` drives the site, and only when intake flags `ui`. Most of the runtime-only bugs above (#1021's reload loop, #1040's 403, #1030's header re-sort, #916's batch stacking) are behaviour bugs that intake could reasonably flag as "no ui surface".

**Recommendation**: add a lens that runs whenever the change has any runtime effect (an "always unless docs/tests-only" rule), say `reviewer-runtime`. Its job is §2.3: reproduce the issue on BEFORE, exercise the change on AFTER, try the states around the happy path, and record counts and status codes.

### 3.2 There is no BEFORE stack

A job has one site (`8900 + 10n`). Without trunk next to it, "fixed" can't be told apart from "never reproduced", and a regression can't be told apart from a pre-existing bug.

**Recommendation**: add one shared trunk stack per `/factory run`, rebuilt from `origin/trunk` at the start of the run and reused read-only by every job, plus a seed script per job that runs on both stacks. A per-job BEFORE stack would cost a third set of containers per job.

### 3.3 Reviewers read `build.md` before looking

`build.md`'s evidence is the builder grading itself, and reading it first anchors the reviewer.

**Recommendation**: reproduce from `issue.md` (and its screenshots) first, then compare with `build.md`. Treat a mismatch between the two as a finding.

### 3.4 The re-review is "check whether each finding was fixed"

That is too weak given §2.5.

**Recommendation**: make the round-N review file carry a table with one row per earlier finding: the answering commit and line, the test that covers it (and whether it fails without the fix), and the runtime result. Also require re-reading the docs and PR body the round touched.

### 3.5 There is no explicit "outside the diff" step

**Recommendation**: add §2.2's siblings, consumers and blast-radius checks to `reviewer-code` by name, with the in-repo examples (morph, `openChild`, capture-phase listeners, client-hidden but server-allowed).

### 3.6 Verdicts must be calibrated

`CHANGES` costs a round, and `max_rounds` is 3. Keep `CHANGES` for blockers. Put gaps and nits in a section the approver reads and a human may act on. The current "Findings vs Notes" split is right; carry the four-way classification from §2.6 into it.

### 3.7 Issue linkage

**Recommendation**: the approver (or a script) should check that the PR body has a real closing keyword for `job.issue`. #1030 shipped with "See #1022".

### 3.8 Stale branches

**Recommendation**: before a reviewer files a runtime bug, check the same steps on BEFORE. If trunk is fine, diff the shared code against `origin/trunk`. The finding may be "merge trunk", not "fix your code". The factory already syncs before merging, but not before reviewing.

### 3.9 If the factory also reviews outside contributors' PRs

Then the pipeline is different, because the branch is not the factory's:

- **Intake**: open, non-draft PRs with no assigned reviewer, prioritised by user impact (data loss and security, then broken flows, then polish), then by size.
- **Read everything** from §2.1, including other reviewers' threads and bot reviews.
- **The output is a draft for a human**, never a post: a review file plus the two-paragraph comment. Posting, editing, resolving threads and merging all stay with the maintainer.
- **Fixing on top of the contributor's branch** happens only when asked: `gh pr checkout N` (pushes go to the fork when `maintainerCanModify` is true), reproduce first, prove the test, run the full gates, let the human test, commit on top, never force-push, no AI attribution in commits.

### 3.10 Model choice

Runtime verification and cross-module reading were where the findings came from, and both need judgement: picking which states to try, and deciding when a difference is perceptible. In `config.json` the code lens runs on `haiku` at `low` risk. I'd keep runtime and re-review work on at least `sonnet` whatever the risk, because the cheap lenses are the ones that read the diff and stop.

## 4. Checklist (copy into a reviewer prompt)

- [ ] Live PR state and head SHA checked
- [ ] Linked issue read; closing keyword present
- [ ] All three feedback sources read; every open point listed
- [ ] AGENTS.md and the doc-map pages read at trunk's version
- [ ] Siblings, consumers and blast radius checked
- [ ] BEFORE reproduces the bug (or "not reproducible on trunk" reported)
- [ ] AFTER verified with real clicks on the reporter's surface
- [ ] Error, empty, second-instance, reload, phone and Subscriber states tried where relevant
- [ ] Source of truth checked (DB, status code, request count)
- [ ] Regression test fails without the fix
- [ ] Docs, PR body and comments match the final code
- [ ] CI green on the current head
- [ ] Findings classified (blocker, gap, nit, not this PR) with SHA-pinned permalinks
- [ ] Manual steps a person can follow, with BEFORE / AFTER tables
- [ ] Nothing posted or pushed without a human's OK
