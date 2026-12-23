---
name: pr-review
description: Run the full review loop on contributor pull requests the way Roberto works — triage the open PRs, read the linked issue and every review thread, check each point against the code AND at runtime in a browser, stand up BEFORE (trunk) and AFTER (PR) environments with manual test steps a user can follow, draft (never post unasked) a personalised comment, apply follow-up fixes on top of the contributor's branch after the user tests, and keep Linear in sync. Use whenever the user asks to review, verify, test or "check whether the comments were addressed" on a PR, asks for BEFORE/AFTER environments or manual test steps, links a PR or a PR comment, or says "next PR" in a review session — even if they never say "review". On OpenStation also read references/openstation.md for the environment recipes.
---

# PR review

A review here is not a read of the diff. It ends when the behaviour has been seen working (or failing) in a real browser, on trunk and on the PR, and the user has steps to see it themselves. Reading code alone is "code-reviewed only", and has to be called that.

## 1. Pick and frame the PR

- Triage set, when asked for one: open, non-draft, no reviewer assigned. Prioritise by user impact (data loss / security > broken flows > visual polish), then by size. Link every PR you mention: `[#123](https://github.com/<owner>/<repo>/pull/123)` — never a bare `#123`.
- Check the live state before suggesting anything (`gh pr view N --json state,headRefOid,mergeable`). Merged or closed PRs get dropped, not re-suggested.
- Read the **linked issue** first (`closingIssuesReferences`, or "Closes #N" in the body). Its repro steps and "Expected vs Actual" are the acceptance test. Note anything the issue expects that the PR does not deliver — report it as a gap, not a blocker, unless it is the bug itself.
- Read **all** feedback, three places, not one:
  ```bash
  gh api repos/O/R/issues/N/comments --paginate          # conversation
  gh api repos/O/R/pulls/N/comments --paginate           # inline threads
  gh api repos/O/R/pulls/N/reviews                       # review bodies
  ```
- Scope answers to the PR asked about. Other PRs only come up if they block this one.

## 2. "Were the comments addressed?"

When the contributor replies "Updated: 1… 2…", don't trust the list — map it:

1. Number every point the reviewer raised (including the "tiny one" at the end).
2. For each, find the commit and line that answers it (`git diff <last-reviewed-sha> <head>`). Quote it.
3. Check a test covers it, and that the test would fail without the fix (see §5).
4. `gh pr checks N` — CI green on the **current** head.
5. Then verify at runtime (§3). A point is "addressed" only when all of that holds.
6. Look past the list: duplicated docblocks, a public signature change with no doc update, a sibling code path the fix forgot (e.g. one batch path still uses the new behaviour). Raise these as nits and let the user decide whether they are worth a comment.

## 3. Verify at runtime — BEFORE and AFTER

Always two environments, side by side:

- **BEFORE** = trunk (latest `origin/trunk`, built), **AFTER** = the PR head (built).
- Same seeded data on both, so the only difference is the code. Seed with scripts (WP-CLI `eval-file`), not by hand, and make the seed idempotent-resettable (delete-by-marker, then re-seed) so the user can start clean.
- Drive it with **real clicks** in the browser pane. Scripted `.click()` or calling the API directly is setup, not verification.
- Confirm the bug on BEFORE first. If you cannot reproduce it on trunk, say so — the PR may be fixing nothing, or something already fixed.
- Check results at the source of truth too (DB row via WP-CLI, REST status code), not only the pixels.

### When the bug lives for a few hundred milliseconds

Users cannot perceive what they cannot see; neither can a screenshot taken after the fact.

- Sample state every animation frame during the interaction and compare BEFORE vs AFTER numerically (z-index, classes, which element is on top per frame). Report counts: "flying window under another window in 29/29 frames on trunk, 0/29 on the PR".
- For visual proof, pause the Web Animation at a fraction of its duration and screenshot the same moment on both sides, then `SendUserFile` the pair:
  ```js
  el.getAnimations().forEach( ( a ) => { a.pause(); a.currentTime = a.effect.getComputedTiming().duration * 0.12; } );
  ```
  Early frames matter: by 40% a genie-style animation is already small and faded.
- Then answer honestly what a user will perceive. "Real but subtle" is a valid verdict; let the user weigh it.

### Browser-pane gotchas

- Scaled viewport emulation (a size larger than the pane) silently swallows clicks inside iframes. Test at real size; widen a window past the pane with an inline style instead of emulating a bigger viewport.
- Responsive apps hide controls under a width (Gutenberg drops the editor's back button below ~782px). Make the window wide enough before deciding a button "does nothing".
- Coordinates change between runs (window placement, pane resizes). Re-screenshot before every coordinate click; prefer `find` refs.
- `iframe.contentDocument` may be unreachable from the tool even on the same origin; observe the parent (postMessage log, DOM state) instead.
- A stale tab can mix bundles from two builds. If the user sees something you cannot reproduce on a fresh load, ask for a hard reload before digging — and ask for a console snapshot of the broken state before they reload.

## 4. Manual test steps for the user

- Lead with a table of both environments: URL, exact commit, worktree/branch, login.
- Steps must be **what a user would do and see** — no console snippets, no "run this to set up". If a scenario can only be reached through code, say it is covered by the automated test and leave it out of the manual steps.
- One numbered test per behaviour, each with a short BEFORE vs AFTER expectation table.
- Name seeded fixtures by their visible text so the user can find them.
- Write the steps as text in your reply. Never leave them only inside a closing summary box — that box ends the turn and the steps are lost.
- End with one line naming the env to test on and that it is ready.

## 5. Fixing on top of a contributor's PR

Only when the user asks.

- Work in the PR's own checkout: `gh pr checkout N` (push goes to the fork; works when `maintainerCanModify` is true). No helper branches pushed by refspec.
- Reproduce before fixing. A theoretical failure mode is a note, not a commit.
- Prove the regression test: it must fail without the fix and pass with it. Stash only the fix with a unique tag, run the one test, then restore by SHA — never bare `git stash` / `pop` (the stash stack is shared across worktrees):
  ```bash
  git stash push -q -m "qa-<pr>-check" -- <fix files>
  npx vitest run <test> -t "<name>"            # expect FAIL
  git stash list --format='%H %gs' | grep qa-<pr>-check   # take the SHA
  git stash apply -q <sha> && git stash drop -q "stash@{n}"
  ```
- Run the repo's full gates (build, lint, typecheck, test suite) before handing over.
- **Let the user test before committing.** Commit and push only on their go-ahead. No `Co-Authored-By`, no AI attribution, no session links. Never force-push; commit on top. Never merge — the user merges.
- When a branch is days behind trunk, a bug you "find" may already be fixed on trunk. Before blaming the PR, try the same steps on BEFORE; if trunk is fine, diff the shared code (`git diff HEAD origin/trunk -- <file>`) and merge trunk into the branch (the host's sync-with-base tool, not `git pull`). Verify again after the merge.

## 6. Comments on the PR

- **Never post, edit or resolve anything on a PR without the user's explicit OK.** Show the draft first, every time. "Not worth a comment" is a valid answer — then post nothing.
- Shape: a short opening, then the substance.
  1. A minimal, personalised thanks to `@username` plus one line on how it was tested and what happened, for example "Thanks @x! Tested on a connected store: on `trunk` the description reached Merchant Center with the tags, and on this branch it arrives as plain text." Vary the wording between PRs. No paragraph of praise and no list of everything verified.
  2. The substance: what still needs to change and why, straight to the point.
- Code examples are welcome. Every reference to a line gets a permalink pinned to a SHA: `https://github.com/O/R/blob/<sha>/path#L10-L12`.
- No links to private trackers (Linear) in public PRs — reference PR numbers instead.
- **BEFORE/AFTER screenshots go in with `--attach`.** `gh pr review` and `gh pr comment` (and `gh pr create`) upload images or video with `--attach <file>`, so there is no need for the browser or for the user to upload them by hand. Put a two-column table right after the opening line, before the substance, and reference the files in the body as markdown images; `gh` rewrites each reference to the uploaded URL and keeps the alt text written there. An attachment the body does not reference is appended at the end.
  ```bash
  # body.md, before.png and after.png in one folder; paths in a --body-file are relative to it
  # | Before (`trunk`) | After (this branch) |
  # |---|---|
  # | ![what the before shot shows](./before.png) | ![what the after shot shows](./after.png) |
  gh pr review N -R O/R --approve --body-file body.md --attach ./before.png --attach ./after.png
  ```
  Copy the screenshots next to the body file under simple names first (the user's files usually have spaces in the name). Read the review back afterwards (`gh api repos/O/R/pulls/N/reviews -q '.[-1].body'`) and check both images are `user-attachments` URLs inside the table. Seen working on gh 2.108.0; if `gh pr review --help` shows no `--attach`, ask the user to upload the images and give you the URLs.
- Answering an "addressed?" reply that is complete: a short thanks, or nothing.

## 7. Bookkeeping

- Linear: when a task is tied to the PR, attach the PR link, set the status, and assign it to the user if it is not already.
- Assign reviewed PRs to the user when asked.
- Keep environments up between turns while the user is testing; offer to tear them down at the end, and stop any test-only stacks before reporting.
