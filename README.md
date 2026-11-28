# Fast Myers diff — diff-speed-01-run-20261126

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/ramzzzz1/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/ramzzzz1/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` (a dependency-free ES module) returns byte-identical patches for every input, about 10× faster on CPU time (practice: ~54 ms/case vs ~543 ms/case baseline). Verified identical on the full practice set, 3,079 fuzz/edge cases, and 400 cases from the competition's own generator — 0 mismatches.

Technique: chunked prefix/suffix trim, anchor-split of the middle at a unique line inside a long matching run (found via rolling hash), exact Myers search per segment with reused `Int32Array` frontiers, and the reference's own tie-break (deletion wins over insertion).

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=wrqv78bj&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
