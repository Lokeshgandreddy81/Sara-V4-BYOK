# FSRS-6 semantics and aggregating card-level FSRS state into topic or node mastery (primary sources, as of 2026-12-24)

> Researcher notes for the Roadmaps FSRS sync audit. Lines marked **Inference** are the researcher's reasoning, not source claims. All web sources were fetched on 2026-12-24. Most open-spaced-repetition and Expertium pages carry no publication date, so "current" means "live on the fetch date".

## Q1. The exact FSRS-6 forgetting curve and parameters, what changed from 4.5/5 to 6, and how same-day reviews are handled

### Takeaway

FSRS-6 has 21 parameters. Its forgetting curve is a power law, R(t,S) = (1 + factor·t/S)^(−w20), with factor = 0.9^(−1/w20) − 1 so that R(S,S) = 0.9. The decay exponent w20 is trainable, which is new in FSRS-6. Same-day reviews change S only through a heuristic short-term formula that uses w17–w19. **Important version drift:** as of December 2026, FSRS-7 (34 parameters, with two stabilities) is documented, and ts-fsrs v6 uses it by default.

### Cited Findings

- **Parameter counts by version:** FSRS v4 and 4.5 have 17, FSRS-5 has 19, FSRS-6 has 21, and FSRS-7 has 34. — [awesome-fsrs wiki: The Algorithm (last edited 2026-12-06)](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm). The old fsrs4anki wiki page now redirects there: [fsrs4anki wiki](https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm).
- **FSRS-6 default parameters:** [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]. The default w20 is therefore 0.1542. — [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)
- **FSRS-6 forgetting curve:** R(t,S) = (1 + factor·t/S)^(−w20), with factor = 0.9^(−1/w20) − 1, "chosen so that R(S,S)=90%". — [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)
- **Range of w20:** "w20 ranges from 0.1 to 0.8, and is usually below 0.2." Stability is "the time for R to fall from 100% to 90%". At desired retention (DR) = 90%, the interval equals S before fuzz. FSRS-6 has been in Anki since 25.07. — [Expertium, "Technical explanation of FSRS"](https://expertium.github.io/Algorithm.html)
- **FSRS-6 same-day stability:** S′(S,G) = S·e^{w17·(G−3+w18)}·S^{−w19}. S converges when SInc = 1, and SInc ≥ 1 should hold when G ≥ 2. — [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm). Expertium says larger S reduces the effect, that Good and Easy cannot decrease S while Hard and Again can, and that it "is a heuristic, not a full model of short-term memory". — [Expertium Algorithm](https://expertium.github.io/Algorithm.html)
- **Successful review (FSRS-5/6 structure):** S′ = S·SInc, and SInc ≥ 1 ("memory stability cannot decrease if the review was successful"). Hard counts as a success.
  - SInc grows with (11 − D) and shrinks as S grows ("memory stability tends to saturate").
  - SInc is larger when R is smaller, so a successful recall of an overdue card gives a bigger boost.
  - The Hard multiplier w15 is in (0,1) and the Easy multiplier w16 is in (1,6).
  - Post-lapse S is capped at min(…, S).
  - Source: [Expertium Algorithm](https://expertium.github.io/Algorithm.html). The page's formulas are images, so the parameter-by-parameter verbatim formulas for recall and lapse in FSRS-6 were not text-extractable. See Gaps.
- **Difficulty:** "D has no precise definition and is just a crude heuristic."
  - Initial D comes from the first grade and is clamped to [1,10].
  - Again raises D a lot, Hard a little, Good not at all, and Easy lowers it slightly.
  - "Linear damping" shrinks updates as D approaches 10, and "mean reversion" pulls D toward the Easy-based default.
  - D does not use R, which the author calls a flaw.
  - Source: [Expertium Algorithm](https://expertium.github.io/Algorithm.html)
- **Changes by version:**
  - v4 → 4.5: the curve changed from (1+t/(9S))^(−1) to a power law with DECAY = −0.5 and FACTOR = 19/81.
  - 4.5 → 5: 19 parameters, a same-day stability formula, linear damping (10−D)/9, and mean reversion toward D0(4).
  - 5 → 6: 21 parameters, an extra S^(−w19) term in the same-day formula, and trainable w20.
  - Source: [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)
- **FSRS-7** splits stability into long-term and short-term components (S_long and S_short, the latter called `stabilityFast` in ts-fsrs).
  - Retrievability is a weighted mix of two curves, and intervals are fractional days, so same-day reviews are modeled directly.
  - Interval calculation is iterative, and the post-lapse formula no longer uses D.
  - The wiki says FSRS-7 has lower log loss than FSRS-6 on srs-benchmark.
  - Source: [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)
- **Conflicting reports on FSRS-7 status:**
  - On 2026-06-05, an Anki forum reply (from a user not identified as a maintainer) said FSRS-7 was "an in-process project", not yet merged into or released by open-spaced-repetition, with no Anki PR. — [Anki forum: When will Anki integrate FSRS-7?](https://forums.ankiweb.net/t/when-will-anki-integrate-fsrs-7/69997)
  - By December 2026 the wiki documents FSRS-7, ts-fsrs v6 ships it, and an arXiv paper calls it the current version. — [arXiv 2610.10548 (search snippet only)](https://arxiv.org/pdf/2610.10548)
- **Benchmark scope:** same-day reviews are excluded from evaluation. They are used in training only for FSRS-5 optimization and for "-short" variants. — [Expertium Benchmark](https://expertium.github.io/Benchmark.html)

### Inferences

- **Inference:** The interval follows from solving R(I,S) = DR: I = (S/factor)·(DR^(−1/w20) − 1). This is algebra on the cited curve, not a quoted formula.
- **Inference:** With the default w20 = 0.1542, factor ≈ 0.98, computed from the cited formula.
- **Inference:** w20 is trainable per user or preset. Two users, or two presets, with identical S can therefore have different R at the same elapsed time. This means S alone is not comparable across parameter sets, but R is.
- **Inference (version risk for the audit):** Sara's code may pin "FSRS-6", for example through a learnharness parity test. If it uses ts-fsrs v6 `DefaultScheduler()` without an explicit `version`, it silently gets FSRS-7, with a different state shape (`stabilityFast`) and different curves. The audit should check which model version and weights are pinned.

### Gaps

- The verbatim FSRS-6 text formulas for recall SInc (w8–w10, w15, w16), post-lapse S (w11–w14), initial D (w4, w5), and difficulty (w6, w7) could not be extracted. They are images on Expertium's page, and the awesome-fsrs wiki states them in full only for FSRS-7. From the researcher's background knowledge, unverified in this session:
  - S′r = S·(1 + e^{w8}·(11−D)·S^{−w9}·(e^{w10(1−R)}−1)·w15[Hard]·w16[Easy])
  - S′f = min(S, w11·D^{−w12}·((S+1)^{w13}−1)·e^{w14(1−R)})
  - Check these against the fsrs-rs source before citing them.
- There is no official FSRS-7 release date, and no confirmation of whether Anki has adopted FSRS-7 as of December 2026.

## Q2. What R and S mean, and whether R or S can be averaged across a topic's cards (Anki "average retrievability" and estimated total knowledge)

### Takeaway

R is a per-card predicted probability of recall at a given moment, and S is the interval at which that probability reaches 90%. Anki itself aggregates by taking a plain arithmetic mean of current R over cards. It multiplies that mean by the number of cards reviewed at least once to get "estimated total knowledge". This supports "mean R over reviewed cards" as an expected-fraction-recalled-now signal. It is only as accurate as the model, it runs systematically above DR, and it ignores never-reviewed cards. Nothing found endorses averaging S.

### Cited Findings

- **Anki definitions:**
  - Retrievability is "synonymous with" probability of recall.
  - Stability is "the amount of time required" for recall probability to fall from 100% to 90%.
  - Difficulty "determines how quickly a card's interval grows".
  - Source: [Anki manual: Statistics](https://docs.ankiweb.net/stats.html)
- **Estimated total knowledge** is "the total number of cards you are likely to currently remember", computed as average retrievability × "the number of cards that have been reviewed at least once". — [Anki manual: Statistics](https://docs.ankiweb.net/stats.html)
- **How average retrievability is computed:** FSRS "goes over every single card in your deck/collection, records the current probability of recalling that card, then calculates a simple arithmetic average". It is "the average probability of recalling any card from your deck/collection today". — [Expertium, Retention](https://expertium.github.io/Retention.html)
- **Desired retention vs. average retrievability:** desired retention means "I will recall this % of cards WHEN THEY ARE DUE". Average retrievability is higher than DR because "Cards that aren't due today have a >x% probability of being recalled today". In theory, DR = 90% corresponds to about 94.7% average R. "If FSRS is inaccurate, this number will also be inaccurate." The author also suggests it "Maybe … shouldn't be called 'retention'". — [Expertium, Retention](https://expertium.github.io/Retention.html)
- **Three distinct "retention" numbers:** desired, true (measured pass rate on reviews), and average predicted. — [Expertium, Retention](https://expertium.github.io/Retention.html)
- **True retention:** Anki counts only the first review per day. Again = fail, and Hard, Good, and Easy = pass. Single-day data is noisy, so monthly figures are preferred. With FSRS, true retention "is expected to be close to" desired retention. — [Anki manual: Statistics](https://docs.ankiweb.net/stats.html)
- **R at review time can differ a lot from DR.** Backlogs, filtered-deck study, and changing DR all push it away. A feature request asks Anki to store R in revlogs so that average predicted R at review time can be compared against actual pass rate. — [Anki forum: Store Retrievability in Review Logs (search snippet)](https://forums.ankiweb.net/t/store-retrievability-in-review-logs/65374); [Anki forum: Average retrievability not equal to average predicted retention](https://forums.ankiweb.net/t/average-retrievability-not-equal-to-average-predicted-retention/44869)
- **Review sort order "Ascending retrievability"** uses each card's R together with the preset's desired retention. — [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html)

### Inferences

- **Inference:** Averaging R over a node's reviewed cards has a clear meaning, "expected share of this node's reviewed cards recallable right now". It is the same quantity Anki reports per deck or collection, so there is direct precedent for a deck- or topic-level R mean.
  - It is not "mastery" in a pedagogical sense. It measures the recall probability of specific card prompts, not transfer or understanding.
- **Inference:** Averaging S is not meaningful. R is nonlinear (convex power law) in t/S, so R evaluated at mean(S) ≠ mean(R). S is also unbounded and heavy-tailed: one very mature card inflates the mean.
  - If a stability-based signal is needed, a median or low quantile of S, or "time until mean R crosses a threshold", is more defensible. This is an inference, not sourced.
- **Inference:** A "node mastered" threshold set at DR (for example 0.9 on mean R) is miscalibrated. Steady-state mean R sits near 0.947 at DR 0.9, so the threshold would read almost every maintained node as mastered.
  - A "node due" signal is better defined as "any card or k% of cards with R < DR" (the card-level due rule), or "min R < DR", than as mean R < DR. Mean R falls below DR only when many cards are badly overdue.
- **Inference:** Card independence is assumed. Several cards testing the same fact are correlated, so mean R overstates confidence and gives redundant cards extra weight. Weighting cards, or deduplicating by concept, matters for node-level signals.

### Gaps

- No primary source was found in which FSRS maintainers explicitly endorse or reject averaging S, or define a "topic mastery" from FSRS.
- Anki's manual does not state whether suspended or buried cards are included in average R. The formula only says "reviewed at least once".

## Q3. Optimizer data requirements and what they mean for a ~400-user app using defaults

### Takeaway

Since Anki 24.06.3 the optimizer runs with any number of reviews, down from 1000 and then 400 required previously. Personalized FSRS-6 beats defaults on about 84% of benchmark collections, and losses concentrate where data is small. A ~400-user app running default parameters is a reasonable baseline, but its R and S are population-average estimates, not personalized ones.

### Cited Findings

- **Minimum reviews:** "In Anki 24.06.3 (and newer versions), the optimizer can be used with any number of reviews." Earlier versions required about 1000. — [Anki FSRS FAQ](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs). The fsrs4anki docs list 24.04 as requiring 400 and older versions 1000. — [search summary of fsrs4anki docs and the Anki forum "How many reviews for accurate optimization?"](https://forums.ankiweb.net/t/how-many-reviews-for-accurate-optimization/53320)
- **Low-data optimization:** with little data, Anki optimizes only a subset of parameters, per a forum user quoting the tutorial. — [Anki forum (search snippet)](https://forums.ankiweb.net/t/how-many-reviews-for-accurate-optimization/53320). Unverified detail.
- **Anki manual on optimizer quality:**
  - Poor optimizer performance is commonly caused by a "Low number of reviews (less than a few hundred)".
  - Re-optimizing "once every month is sufficient". The FAQ also suggests re-optimizing when reviews double.
  - "Do not change the parameters manually or copy them from someone else."
  - Sources: [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html); [Anki FSRS FAQ](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs)
- **Benchmark size:** 9,999 collections and 349,923,850 reviews, from the Anki revlogs 10k dataset of about 727M reviews. — [Expertium Benchmark](https://expertium.github.io/Benchmark.html)
- **Optimized vs. default:** optimized FSRS-6 beats default FSRS-6 with 84.3% superiority. The remaining cases are attributed to poor generalization, which "is more likely to happen if the amount of data (reviews) is low". FSRS-6 beats FSRS-5 with 88.2% superiority on log loss. RWKV (a neural model) beats FSRS "by a very big margin". — [Expertium Benchmark](https://expertium.github.io/Benchmark.html)
- **Library support:** py-fsrs offers `compute_optimal_parameters()` from a list of ReviewLogs, with no documented minimum. — [py-fsrs README](https://github.com/open-spaced-repetition/py-fsrs). ts-fsrs v6 moves training to a separate `@open-spaced-repetition/binding` package. — [ts-fsrs packages/fsrs README](https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md)
- **Presets:** use separate presets (parameter sets) for dissimilar material, and one preset for similar material. — [Anki FSRS FAQ](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs)

### Inferences

- **Inference:** Most users of a ~400-user study app will have small per-user review counts. Default parameters are a defensible choice, but node-level R and S signals then reflect the Anki-population memory model, not the student. Treat them as estimates with wide error, especially for new users.
- **Inference:** Optimizing on pooled data across users is possible but is not the documented use. Parameters are per-user or per-preset.
- **Inference:** The FAQ's advice to separate presets for dissimilar material suggests that one global parameter set across all roadmap subjects is a simplification.

### Gaps

- No primary source gives a quantitative curve of "reviews needed before optimized beats default". The benchmark gives only the aggregate 84.3%.
- No source says which parameters Anki freezes at low review counts.

## Q4. Known failure modes: cold start, zero-review cards, overdue cards, leeches, ease-hell analogs, changing DR, external or manual ratings

### Takeaway

FSRS memory state exists only after a review. New cards have no S, D, or R, and Anki's knowledge estimate counts only cards reviewed at least once. Overdue successes get larger SInc. Hard counts as a pass, and D is a self-admitted crude heuristic. Changing DR or parameters doesn't change past due dates unless cards are rescheduled. Ratings outside the scheduler (manual reschedules, same-day reviews) are handled specially or excluded. No source endorses feeding chat-quiz outcomes into card state.

### Cited Findings

- **Cold start and zero reviews:** initial stability w0–w3 is set by the first grade and fitted from first and second review outcomes. The update formulas need a previous S. — [Expertium Algorithm](https://expertium.github.io/Algorithm.html). Estimated total knowledge counts only "cards that have been reviewed at least once". — [Anki manual: Statistics](https://docs.ankiweb.net/stats.html)
- **Missing history:** when review history is missing, FSRS "will assume that when you did those old reviews, you remembered 90% of the material" (the Historical Retention setting). — [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html). A forum thread reports that failing cards with no review history did not decrease their intervals in early FSRS integration. — [Anki forum, title only via search](https://forums.ankiweb.net/t/fsrs-failing-cards-that-have-no-review-history-does-not-decrease-their-intervals/37019)
- **Overdue cards:** smaller R at a successful review gives larger SInc. "Reviewing when you almost forgot the material helps most, provided recall succeeded." — [Expertium Algorithm](https://expertium.github.io/Algorithm.html)
- **Ease-hell analog:**
  - D does not use R, and Again sharply raises D. Linear damping and mean reversion toward the Easy default exist to counteract drift.
  - Hard counts as success, which matters if users press Hard to mean "failed".
  - FSRS can work well with only Again and Good, "and may even be more accurate".
  - Sources: [Expertium Algorithm](https://expertium.github.io/Algorithm.html); [Anki FSRS FAQ](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs)
- **Changing desired retention:**
  - Under Reschedule Cards on Change, "The default is not to reschedule cards", and rescheduling "will add a review entry to each of your cards". — [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html)
  - Changing DR changes average R. — [Expertium, Retention](https://expertium.github.io/Retention.html)
  - DR should stay below 97%. — [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html)
- **Manual entries:** Anki's revlog treats manual reschedules ("Manual" entries) as a separate entry type from reviews. — [Anki forum: Understanding the revlog table (search snippet)](https://forums.ankiweb.net/t/understanding-the-revlog-table/51197); [Anki forum: FSRS does not respect manually scheduled intervals](https://forums.ankiweb.net/t/fsrs-does-not-respect-manually-scheduled-intervals/47542)
- **Same-day reviews** are excluded from benchmark evaluation. In FSRS-6 they affect S only via the short-term heuristic. — [Expertium Benchmark](https://expertium.github.io/Benchmark.html); [Expertium Algorithm](https://expertium.github.io/Algorithm.html)
- **Review time:** FSRS ignores time spent per review. — [Anki FSRS FAQ](https://docs.ankiweb.net/faqs/frequently-asked-questions-about-fsrs)
- **Ignore Cards Reviewed Before:** this setting exists for when "changing how you use the answer buttons" or importing someone else's data. This implies that non-standard rating semantics pollute optimization. — [Anki manual: Deck options](https://docs.ankiweb.net/deck-options.html)
- **py-fsrs** is "UTC only". — [py-fsrs README](https://github.com/open-spaced-repetition/py-fsrs)

### Inferences

- **Inference:** A roadmap node whose cards are all new has no FSRS signal. Its mastery must be "unknown or not started", not R = 0 or R = 1.
  - Nodes with partial coverage (some cards reviewed) need a coverage metric alongside mean R. Otherwise a node with one well-known card out of 20 reads as mastered.
  - Anki's own aggregation multiplies by reviewed-card count for exactly this reason.
- **Inference:** A chat quiz answered correctly is evidence about a concept, not a scheduled retrieval of a specific card prompt at a model-chosen time. Feeding it in as a Good rating would:
  - add extra reviews that are often same-day or early, which FSRS-6 handles only heuristically
  - inflate S
  - change the rating distribution the optimizer sees
  - Safer options are:
    - keep such evidence in a separate log and exclude it from FSRS updates and optimization (analogous to Anki's "Manual" entries and "Ignore reviews before")
    - or apply only failures as a signal to resurface cards, ideally FIRe-style with fractional weight (see Q6)
- **Inference:** Leeches (repeated lapses) drive D to 10 and S low. A node containing one leech will show depressed min-R but may be fine on mean R. The choice of aggregator (mean vs. min vs. quantile) materially changes the node signal.

### Gaps

- There is no primary documentation of Anki's leech handling under FSRS, or of any "ease hell" analysis specific to FSRS-6.
- No maintainer statement was found on whether ratings from external quizzes should be logged as FSRS reviews.

## Q5. Libraries: ts-fsrs and py-fsrs versions, APIs, and licensing

### Takeaway

ts-fsrs is MIT-licensed and now at major v6, which requires Node ≥ 24. It decouples library and model versions, supports FSRS-3 through FSRS-7, and **defaults to FSRS-7** when no version is given. Retrievability comes from `scheduler.model.forgettingCurve(memoryState, elapsedDays)`. py-fsrs is MIT-licensed, uses 21 default weights (FSRS-6), and exposes `get_card_retrievability` and `reschedule_card`.

### Cited Findings

- **ts-fsrs basics:**
  - MIT license, "ts-fsrs v6", Node.js `>=24.0.0`.
  - Supported models: FSRS-3, 4, 4.5, 5, 6, 7. "It defaults to FSRS-7; the library version and the FSRS model version are independent."
  - Sources: [ts-fsrs README](https://github.com/open-spaced-repetition/ts-fsrs); [ts-fsrs packages/fsrs README](https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md)
- **ts-fsrs v6 API:**
  - `DefaultScheduler({ version?, ... })`, `scheduler.newCard({now})`
  - `scheduler.preview({card, now})` returns Again, Hard, Good, and Easy outcomes.
  - `scheduler.review({card, grade, now})` returns `{card, revlog}` without mutating the input.
  - `scheduler.model.forgettingCurve(memoryState, elapsedDays)` returns a number in 0..1. FSRS-7 needs `stability`, `stabilityFast`, and `difficulty`.
  - `scheduler.chrono.difference(reviewedAt, checkedAt)` gives elapsed time.
  - `scheduler.model.nextInterval(memoryState, desiredRetention)` and `scheduler.nextInterval(...)` don't write revlogs.
  - Config keys: `desiredRetention`, `maximumInterval`, `enableShortTerm`, `learningSteps`, `relearningSteps`, `enableFuzz`, `weights`, `fractionalDays`.
  - Source: [ts-fsrs packages/fsrs README](https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md)
- **ts-fsrs v5 → v6:** a "v5 → v6 and FSRS-7 migration" guide is linked but its contents were not retrieved. The older generated API page for the `FSRS` class (v4/v5 era) now returns 404. — [ts-fsrs packages/fsrs README](https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md); [open-spaced-repetition.github.io/ts-fsrs/classes/FSRS.html (HTTP 404 on 2026-12-24)](https://open-spaced-repetition.github.io/ts-fsrs/classes/FSRS.html)
- **py-fsrs:**
  - MIT license, Python 3.10+, 21 default weights.
  - `Scheduler()`, `scheduler.review_card(card, rating)` returns `(card, review_log)`.
  - `scheduler.get_card_retrievability(card)` and `reschedule_card(card, review_logs)`.
  - Optimizer via `fsrs[optimizer]`.
  - `desired_retention` defaults to 0.9. Learning steps default to (1m, 10m) and relearning steps to (10m). UTC only.
  - Source: [py-fsrs README](https://github.com/open-spaced-repetition/py-fsrs)

### Inferences

- **Inference:** Code written against ts-fsrs v4/v5 (`fsrs()`, `repeat`, `next`, `get_retrievability`, `reschedule`, `Rating.Manual`) will not map 1:1 to v6. Upgrading ts-fsrs without pinning `version: 'FSRS-6'` and FSRS-6 weights would change the model under any stored S and D.

### Gaps

- The exact current ts-fsrs and py-fsrs version numbers, and their release dates, were not shown on the fetched pages.
- `Rating.Manual`, `reschedule({skipManual})`, `rollback`, and `forget` in ts-fsrs are unverified. The researcher recalls they existed in ts-fsrs v4/v5 but could not confirm this, or confirm that they survive in v6.
- The exact string used to select FSRS-6 in ts-fsrs v6 was not shown.

## Q6. Precedent for applying FSRS or DSR models to non-flashcard units (topics, exercises, knowledge-graph nodes)

### Takeaway

The closest shipped precedent is Math Academy's FIRe (Fractional Implicit Repetition), renamed Hierarchical Spaced Repetition (HSRS) in 2026. It schedules spaced repetition per topic in a knowledge graph, not per card. It is a separate model, not FSRS. Its key ideas are fractional implicit credit flowing down expert-weighted "encompassing" edges, penalties flowing up, and per-student-topic speed calibration. No source was found where FSRS maintainers apply or validate FSRS at topic or concept level.

### Cited Findings

- **Origin and scale argument:** FIRe was published 2023-10-05 and renamed "Hierarchical Spaced Repetition (HSRS)" in a 2026 update. Standard flashcard SRS treats items as independent, and at Math Academy scale "raw spaced repetition just doesn't work out in a way that's feasible". — [Skycak, Individualized Spaced Repetition in Hierarchical Knowledge Structures](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures)
- **Mechanics:**
  - Each topic carries `repNum` and `memory`. Memory decays by 0.5^(days/interval).
  - Credit flows down an expert-built encompassing graph, which is distinct from the prerequisite graph, with fractional weights. Failures propagate penalties upward.
  - Per student-topic "speed" scales credit. When speed < 1, implicit credit is discarded and explicit reviews are required.
  - "Spaced Repetition Compression" picks tasks whose implicit credit clears other due reviews.
  - The article does not mention FSRS or SuperMemo.
  - Source: [Skycak (justinmath.com)](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures)
- **Math Academy's own summary:** its existing SR algorithms were designed for independent flashcards, which doesn't suit interconnected math. — [Math Academy: How it works (via search)](https://mathacademy.com/how-our-ai-works)
- **Critique:** spaced repetition in this setting can reinforce a shallow understanding (Pershan's critique, as summarized by Matuschak). — [Andy Matuschak notes: Math Academy](https://notes.andymatuschak.org/Math_Academy)
- **Related research lead:** an arXiv paper, "Interpretable Memory Models for Spaced Repetition" (arXiv 2610.10548, October 2026), describes FSRS-7 as current. Its contents on concept-level modeling were not read. — [arXiv 2610.10548](https://arxiv.org/pdf/2610.10548)

### Inferences

- **Inference:** Deriving roadmap-node mastery from FSRS card stability is a read-only aggregation of card-level state. That is closest to Anki's deck-level average R, which has precedent.
  - Writing node-level events back into card state (for example, a node quiz counting as reviews for all its cards) is the FIRe-style problem. The only shipped precedent uses fractional, expert-weighted credit and per-student calibration, not uniform full credit.
- **Inference:** FSRS's DSR state is fitted to binary recall of one repeated prompt. Applying it directly to a heterogeneous "topic" as if the topic were one card is unvalidated, and no benchmark evidence was found for it.

### Gaps

- No FSRS-maintainer discussion (GitHub issues, r/Anki, or forums by L-M-Sherlock or Expertium) on concept- or topic-level FSRS was found within the search budget.
- The arXiv 2610.10548 paper was not read beyond its search snippet.
