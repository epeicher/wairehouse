# Codebase health rubric

This rubric measures how easy the OpenStation codebase is to change safely. It has nine areas with four criteria each. Every criterion is a yes/no rule applied to things you can count, such as files, functions, tests or pull requests, so your opinion of the code never enters the score.

It was written for this codebase in December 2026 and is not based on any published model. The counting is objective. Where each limit sits is a decision, so every limit has its reason next to it.

To use it:

1. [Run the script](#measuring). It scores 31 of the 36 criteria.
2. [Judge the other five by hand](#the-five-to-judge-by-hand).
3. Add up the points and read [the verdict](#the-verdict).

## How to score

For each criterion, count the items that fail the rule and divide by all the items.

| Items that fail | Score | What it means for an ordinary change |
|---|---|---|
| 2% or less | **5** | At most 1 change in 10 runs into the problem |
| 5% or less | **4** | At most 1 in 4 |
| 12% or less | **3** | At most 1 in 2 |
| 25% or less | **2** | At most 4 in 5 |
| 50% or less | **1** | Nearly all of them |
| More than 50% | **0** | All of them, in practice |

Cutting a problem in half usually earns a point, wherever you start.

An ordinary change here means five source files. Over the last six months the middle change to `src/`, `includes/` or `apps/` touched 4, and one in four touched 9 or more. If 2% of the files have a problem, a change to five files has a 10% chance of running into it. The cut-offs are worked out for files and used for everything else too, so no criterion gets a scale of its own.

Four special cases:

- **Fewer than 50 items.** One item moves the percentage too far, so the score is 5 minus the number of failing items, or the score from the table if that is higher. If half or more of the items fail, only the table counts.
- **Two languages (◆).** Score TypeScript/JavaScript and PHP apart and keep the lower score.
- **Nothing to count.** Score 5 if that is good news (no TODOs, no disabled checks) and 0 if it is not (no tests, no CI runs, no reviews).
- **Not measured.** This is not a zero. Leave the criterion open, and the verdict too.

**Read the percentages next to the scores.** Scores move in steps, and real progress can hide inside one: going from 96% to 60% is a lot of work and still scores 0. The script can [compare two measurements](#comparing-two-measurements) and lists everything that moved, by percentage.

### The verdict

Each area is worth 20 points, 180 in total. All areas weigh the same.

| Total | Verdict |
|---|---|
| 162 or more, with no criterion below 3 | **Very maintainable** |
| 144 or more | **Maintainable** |
| 72 or more | **Needs work** |
| Less than 72 | **Hard to maintain** |

These are averages of 4.5, 4 and 2 points per criterion. At 4, a problem gets in the way of 1 change in 4 at most. Below 2, it gets in the way of at least 3 in 4.

An area with fewer than 8 of its 20 points caps the verdict at "Needs work", so strong areas cannot hide a failing one. That is an average below 2 again.

## The nine areas

[Exactly what counts](#exactly-what-counts) has the fine print.

### 1. Size and shape

*Can you hold the piece you are changing in your head?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **1.1 Long files** ◆ | Code files | It has more than 600 lines | `AGENTS.md` names 300 to 600 lines as the comfortable size |
| **1.2 Long functions** ◆ | Functions | It has more than 60 lines | It no longer fits on one screen |
| **1.3 Branchy functions** ◆ | Functions | There are more than 10 paths through it (cyclomatic complexity) | Covering it takes more than 10 test cases |
| **1.4 Deep nesting** ◆ | Functions | Control blocks sit more than 3 deep inside each other | You have to remember four conditions to know when a line runs |

### 2. Boundaries

*Does a change stay where you made it?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **2.1 Import cycles** | TypeScript modules | Its imports lead back to itself | No module in a loop can be loaded, tested or moved without the others |
| **2.2 Heavy importers** | TypeScript modules | It imports more than 15 other modules of this project | A change in any of them can break it |
| **2.3 Hidden state** ◆ | Code files | It keeps data that changes outside any function or object | The result depends on what ran before. Here, every bundle also gets its own copy |
| **2.4 Changes that spill** | The last 200 changes on trunk that touch source | It touches more than 5 feature folders | That is more folders than an ordinary change has files |

### 3. Copies and leftovers

*Is there one place to make each change?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **3.1 Copied lines** | Lines of code and CSS | It is in a block of 10 or more lines that also exists somewhere else | Every fix has to be found and made twice |
| **3.2 Unused code** ◆ | TypeScript files and exports; PHP functions | Nothing uses it or names it | People still read it, test it and work around it |
| **3.3 Lists matched by hand** | Pairs of places that the code or the docs say must match | No automatic check fails when only one side changes | The first sign of a mismatch is a bug report |
| **3.4 Loose TODOs** | `TODO`, `FIXME`, `HACK` and `XXX` markers | It names no issue | Nobody is going to come back to it |

### 4. Safety nets in the code

*Does something catch the mistake before a person has to?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **4.1 Unchecked files** | Every hand-written file, tests and scripts included | No linter or type checker reads it | A mistake in it waits for a reviewer to notice |
| **4.2 Untyped code** ◆ | TypeScript files; PHP functions | TypeScript: it uses `any`, `as unknown as` or a `@ts-` override. PHP: a parameter or the return value has no declared type | The type checker cannot tell a right call from a wrong one |
| **4.3 Unexplained opt-outs** | Disabled checks (`eslint-disable`, `phpcs:ignore`, `phpcs:disable`, `@ts-…`) | There is no reason on the same line | Nobody can tell whether it is still needed |
| **4.4 Silent failures** | `catch` blocks | It does nothing, and no comment says why | The failure leaves nothing to debug from |

### 5. Tests

*If you break it, will you find out?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **5.1 Under-tested files** ◆ | Code files with lines that can run | Tests run less than 60% of those lines | More than 4 lines in 10 can change with nothing watching |
| **5.2 Under-tested hotspots** | The 50 code files that changed most in the last 6 months, if they have lines that can run | Tests run less than 80% of those lines | The files people change most need the closest watch |
| **5.3 Tests that cannot fail** ◆ | Tests | It is skipped, or it checks nothing | It reports success whatever the code does |
| **5.4 Untested permission checks** | Functions that decide who may call a REST route or an ability | No test is turned away by it, and no test calls it directly | If it breaks and lets everyone in, every test still passes |

### 6. Build and delivery

*Can anyone ship a change on any day?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **6.1 Optional checks** | The `npm run` checks named in the rule files and `docs/DEVELOPMENT.md` | It can fail without blocking a merge | A check that can be skipped gets skipped |
| **6.2 Broken setup steps** | The commands under "Dev loop" in `docs/DEVELOPMENT.md` | It does not work on a fresh clone | It is the first thing a new contributor meets |
| **6.3 Red trunk** | The last 100 CI runs on trunk | It failed, or passed only on a re-run | Nobody can tell their own breakage from somebody else's |
| **6.4 Slow feedback** | CI runs that passed first time, among the last 100 on pull requests | It took more than 15 minutes | People move on to something else and lose the thread |

### 7. Dependencies

*Is other people's code under control?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **7.1 Far behind** | Direct npm and Composer dependencies | It is 2 or more major versions behind | One major version is a task, two is a project |
| **7.2 Vulnerable** | Direct npm and Composer dependencies | It has a known high or critical vulnerability, or brings one in | The upgrade stops being something you can schedule |
| **7.3 Unpinned downloads** | Everything the CI workflows download | Nothing fixes which version it gets | CI can change its answer when nothing changed here |
| **7.4 Unwatched manifests** | Files that declare dependencies | Dependabot does not watch it | Nobody hears about new versions |

### 8. Docs and rules

*Can someone new find out how it works without asking?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **8.1 Undocumented names** | Public hooks, REST routes and source folders | No page of the docs names it | People find it by accident, or build it again |
| **8.2 Dead references** | Links between docs, and the `openstation_` names they mention | It points to something that does not exist | One wrong page makes people doubt the rest |
| **8.3 Unenforced rules** | The rules under "Hard rules" in the root `AGENTS.md` | Nothing automatic stops a change that breaks it | It holds only while everybody remembers it |
| **8.4 Rules too long to use** | Sections of the rule files | It has more than 250 words | That is over a minute of reading for one rule |

### 9. Changes and people

*Does the way we work keep the code healthy?*

| Criterion | What you count | It fails when | Why the limit is there |
|---|---|---|---|
| **9.1 Oversized changes** | The last 100 merged pull requests | It adds more than 1,000 hand-written lines | Nobody reads that much new code closely in one sitting |
| **9.2 Unreviewed changes** | The last 100 merged pull requests | Nobody other than the author approved it | Only one person knows why it is right |
| **9.3 Unexplained changes** | The last 100 merged pull requests | It links no issue and its description has fewer than 50 words | In a year, nobody can find out why it was made |
| **9.4 One-person folders** | Source folders with 5 or more commits in the last 12 months | One person made more than 80% of the commits | While they are away, nobody else knows it well |

## The five to judge by hand

The script writes what to judge in `by-hand/`. Judge what is on each list and add nothing, so that two people count the same things. Write down your reason for every item, so somebody else can check it.

- **3.3 Lists matched by hand.** The list has the lines where the code or the docs say that two places must match.
  - Skip a line that does not ask for two places in this repository to match. It may ask for nothing ("so there is nothing to keep in sync"), tell a caller what to pass ("must match the id you registered"), be about data while the program runs, only name the counterpart of an API, or point to a place that no longer exists.
  - For the others, count one item for each pair: the place the text is about and the one it names. If it names several, count one for each. Count a pair once, even if several lines mention it.
  - The pair is the two whole lists or values, even when the comment sits on a single entry.
  - A pair passes if a check fails whenever an entry is added, removed or changed on one side only, and you can name that check for either side. It can be a test that compares both, a test on each side that pins the same values, or a lint rule or CI step that runs on pull requests. If one of those changes goes unnoticed, the pair fails.
  - If you are not sure, change one side in a throwaway clone and run the tests.
- **6.1 Optional checks.** The list has the checks and the jobs that GitHub requires before a merge, which are in `.github/workflows/ci.yml`. A check passes if whatever makes it fail also stops the merge in one of those jobs. The command can differ, and it can run on the build instead of the source. A check that only reports, or that adds something the required job leaves out, fails.
- **6.2 Broken setup steps.** Run the commands in order in a fresh clone, except the ones that keep running to watch for changes. If another checkout has its test environment running, put `WP_ENV_PORT=8895` before `npm run env:start:tests`, because they all use the same port. A command passes if it finishes and does what its comment says. Those that report or fix (`lint:php:all`, `lint:php:fix` and the dead-code detectors) pass if they do that, even with an exit code of 1.
- **7.3 Unpinned downloads.** The list has the lines of the workflows that download something, and what wp-env brings in. Count each thing once, however many lines get it: an action (each path after `uses:`), a tool, a language version, the packages of one lockfile, WordPress, the container images. It passes if a commit hash, a checksum, a lockfile or a full version number fixes what arrives. `24` and `mariadb:lts` are not full version numbers, and `"core": null` means the latest WordPress.
- **8.3 Unenforced rules.** Count one item for each heading on the list, and judge the rule as its section explains it, together with the file it sends you to for the details. Ask whether an ordinary change could break it with every check green. If it could, the rule fails, even when a test covers part of it. It also fails if the text leaves a part of it to review.

How far can you trust these? Two AI agents tried 3.3, 6.1, 7.3 and 8.3 with nothing but this page and the lists, without seeing each other's work. They gave the same verdict on 78 of the 79 items they both counted, but they did not always count the same items. After the wording and the lists were changed, two new agents tried the changed parts and agreed on all 40 items. What they still had to guess is spelled out above. 6.2 was tried once, by running every command. Later, every pair of 3.3 was changed on one side and every rule of 8.3 was broken, in a throwaway clone. A pair that both agents had passed turned out to fail, and trying settled the one they disagreed on, so do the same when a verdict matters.

## Measuring

From the folder of this page:

```bash
node measure.mjs ~/github/alcazaba-plugin ~/openstation-health/2026-12-28
```

The first folder is a checkout, on the commit you want to measure. The second is a new one for the results. It takes about four minutes, most of it for the PHP tests. It needs Node 24, PHP, Composer, uv, `gh` signed in to github.com, and Docker running. It works on a clone, so your checkout is only read, and it removes the clone and its containers when it ends or when you press Ctrl-C.

Some tests depend on timing, so two runs on the same commit can differ by a file or so in area 5. If any test fails, `results.md` names it.

| It leaves | What is in it |
|---|---|
| `results.md` | The score and the percentage of every criterion |
| `results.json` | The same numbers, for the next comparison |
| `failing/` | The items that fail, one file per criterion |
| `fix-first.txt` | The code files that fail the most criteria in areas 1 to 5 and change the most |
| `by-hand/` | What to judge for the five criteria above |
| `logs/` | What the tools printed |

Start fixing from `fix-first.txt`. A long, untested file that changes every week costs far more than one nobody opens.

Keep the folder out of public repositories: the lists for 5.4 and 7.2 say where the weak spots are. The script refuses to write inside a git repository for that reason.

### Comparing two measurements

Add the folder of an earlier measurement, and `results.md` also lists what got better and what got worse since then:

```bash
node measure.mjs ~/github/alcazaba-plugin ~/openstation-health/2027-03-28 ~/openstation-health/2026-12-28
```

The list goes by percentage, with the biggest change first, so progress shows even when no score has moved. Look at the counts too: a percentage also drops when good code is added and nothing is fixed. Compare the five criteria that you judge by hand yourself.

Measure both with the same version of the script, because a rule that changed in between moves the numbers too. You can measure an old commit again from a second checkout, but 6.3, 6.4, 7.1, 7.2 and 9.1 to 9.3 always show today's state.

## What it leaves out

- **Whether the design is right.** Names, abstractions and the choice of what to build need a person's judgment.
- **Other qualities.** Security, speed and accessibility need checks of their own. Code can get every point here and still leak data or feel slow.
- **`extensions/`.** Those are separate plugins with their own rules. Measure them on their own.

## Exactly what counts

- **Code files** are the `.ts`, `.js` and `.php` files in `src/`, `apps/` and `includes/`, plus `desktop-mode.php` and the two hand-written scripts in `assets/js/`. Tests, type declarations, build output, vendored code and translations do not count.
- **Functions** (1.2 to 1.4) include anonymous ones, as [Lizard](https://github.com/terryyin/lizard) reads them.
- **Imports** (2.1 and 2.2) leave out `import type`, which is gone once the code is built.
- **Data that changes** (2.3) is, in TypeScript, a top-level `let` or a top-level constant that starts as an empty `Map`, `Set`, array or object. In PHP it is a `static` variable inside a function, or a write to `$GLOBALS`.
- **Feature folders** (2.4) are the names right under `src/`, `includes/` and `apps/`. The same name in two of them is one feature.
- **Copied lines** (3.1) come in blocks of at least 10 lines and 70 tokens.
- **Used code** (3.2) includes an export that only its own file uses, and a PHP function that any file names, docs and tests included. PHP methods are not counted.
- **Hand-written files** (3.4 and 4.1) are the TypeScript, JavaScript, PHP, CSS, shell and Python files of the whole repository. Type declarations, vendored code, `docs/`, `extensions/` and `.claude/` do not count. A file is checked (4.1) if `npm run lint`, `npm run lint:php`, `npm run lint:scripts` or `npm run typecheck` reads it.
- **Declared types** (4.2) include PHP types that only a docblock mentions if CI runs a static analyser that checks them, such as PHPStan. Without one they do not count, because nothing checks them. Constructors need no return type.
- **Doing nothing** (4.4) means an empty body, or one that only returns `undefined`. A comment counts if it is inside the braces or on the same line. JavaScript inside PHP files counts too.
- **Permission checks** (5.4) are the `permission_callback` functions of this plugin. Routes that are open on purpose (`__return_true`) do not count.
- **CI runs** (6.3 and 6.4) are runs of `ci.yml`.
- **Source folders** (8.1 and 9.4) are the ones right under `src/`, `includes/` and `apps/`.
- **The rule files** (3.3, 6.1, 8.1, 8.2 and 8.4) are every `AGENTS.md`, plus the skills that one of them links to. A section is a heading and the text up to the next one.
- **The docs** (8.1 and 8.2) are the pages in `docs/`, except plans and translated readmes, plus the rule files, `README.md`, `REVIEW.md` and `includes/rest/README.md`.
- **References** (8.2) leave out a name when the text around it says that the thing is planned, gone or renamed, and all the names in migration pages.
- **Hand-written lines** (9.1) leave out lockfiles, translations, images, vendored code and built files.
- **Commits** (9.4) leave out merges. Someone who commits under two names counts as two people, unless a `.mailmap` file in the repository joins them.
- **The last 6 and 12 months** (5.2 and 9.4) count back from the commit you measure.

## How the limits were set

The first version of the criteria and limits was written down before measuring anything except the size of changes. Then all of it was tried on this codebase, and area 1 also on Gutenberg, WordPress core, Google for WooCommerce, Studio, WordPress Playground and SQLite Database Integration. Some criteria could not tell one codebase from another, or counted the wrong thing. These changed:

- **The scale** went from 0 to 3, with everything above 12% at 0. That hid real progress: 14 of the 31 criteria that the script scores were at 0, and taking the PHP functions without types from 96% to 20% would have earned nothing. It has two more steps now, at 25% and 50%. The cut-offs at 2%, 5% and 12% did not move, so the top scores are as hard to get as before.
- **Long files among the hotspots** was dropped, because all seven codebases got the lowest score. Deep nesting (1.4) took its place.
- **Functions with more than 4 parameters** was dropped, because all seven got the highest. Changes that spill (2.4) took its place.
- **Files with linter warnings** was dropped, because switching rules off is enough for the highest score. Silent failures (4.4) took its place.
- **Unused code** (3.2) no longer counts an export that its own file uses.
- **Untested permission checks** (5.4) counted routes. It now counts the functions behind them, because many routes share one, and a test that calls the function directly is enough.
- **Far behind** (7.1) went from one major version to two.
- **Oversized changes** (9.1) counted removed lines too, which punished people for removing code. It now counts added lines only.
- **Folders that no doc describes** became part of 8.1. Rules too long to use (8.4) took its place.
- **Lists of fewer than 50 items** scored 0 from the fourth failing item on. Now each failing item costs one point at most.
- **The rules** were read from the root `AGENTS.md` only. After #1204 moved some of them next to the code they are about, every `AGENTS.md` and the skills they link to count too. Moving a rule doesn't make it shorter, so it should not raise the score.

The limits for 1.4, 2.4, 8.4 and 9.3, the two new steps of the scale and the limit for "Hard to maintain" were chosen after some of this codebase's numbers were known, so question those first.
