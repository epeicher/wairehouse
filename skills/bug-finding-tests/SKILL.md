---
name: bug-finding-tests
description: Find real bugs with generated inputs, independent checks and risk-first test design. Use when writing, extending or reviewing tests for logic that can fail in subtle ways (parsers, conversions, state, ordering, concurrency, permissions, migrations), when fuzzing or property-testing, or when asked to look for bugs in existing code. Skip it for trivial changes.
---

# Tests that find bugs

The goal is to find failures nobody predicted, not to collect passing tests. Match the effort to the risk.

**The project's own rules decide what gets committed** (check `AGENTS.md`, `CLAUDE.md` or the contributing guide). Explore widely, commit little: most generated runs are throwaway, and only the few tests that earn their CI time stay.

## 1. Before coding: where can it fail?

- Pick the 2-5 areas most likely to hide a subtle bug.
- For each, write down the likely mistake or the other plausible reading of the spec, and one input where the right and the wrong version give different results.
- Avoid inputs that hide the mistake: symmetric, palindromic, all identical, empty or all zeros. Test both sides of every boundary.

## 2. Generate inputs instead of typing them

- Prefer generated inputs in the risky areas. Keep handwritten examples for sanity checks and specific odd cases.
- Generate structured, mostly valid inputs that combine extreme values, sizes and sequences of operations. Keep a small share invalid on purpose.
- Measure it: count how many inputs get past validation and which risky branches run. If most are rejected, fix the generator before going on.
- Use the property-based testing library the project already has. If there is none, write a small seeded generator. Do not add a dependency without asking.
- Print the seed on every failure. Anything committed uses a fixed seed and a bounded number of cases, so CI stays fast and repeatable.

## 3. Check that the result is right

Not crashing is not enough. Use at least one of these:

- **A rule that always holds:** round trip, invariant, conservation, ordering.
- **An independent implementation:** the previous version, a reference library, or a simple slow version.
- **A relation between inputs:** if X changes, the output must change in this way, or not at all.

Never paste the code's current output as the expected value without justifying it from the spec.

## 4. Verify the risky areas independently

This step tends to get skipped. Do it explicitly for the areas from step 1:

- If you can start a subagent, give it only the spec and the inputs, not the code or your conclusions, and ask for the expected result. Then compare.
- If you cannot, derive the result again from the spec without calling production helpers, and say that the check was not fully independent.
- If they disagree, go back to the spec. Do not change the test just to make it pass.

## 5. Check that the tests work

- Put the likely mistake from step 1 into the code on purpose. If no test fails, improve the test. Then undo that edit by hand, never with `git checkout` or `git restore`, which would also drop other uncommitted work.
- Prefer testing at clear interfaces over testing every internal function. Do not add small tests to raise the count.

## 6. When something fails

- Shrink it to the smallest input that still fails.
- Confirm it is real: reproduce it against the real code and environment, not a simulation, and check that the test itself is not wrong.
- If the bug could plausibly come back, keep the small case as a regression test, in an existing test file when there is one.
- Widen the generator to cover similar failures, and run it again.

## Report at the end

- The risky areas, and how each was tested.
- The bugs found, each with its smallest input or seed.
- How many inputs were generated, and what share was valid.
- What was committed, and what was only run locally.
- What is still untested, or was not verified independently.

If you say you used a technique, it must be visible in the test code.
