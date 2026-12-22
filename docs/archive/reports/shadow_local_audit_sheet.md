# Phase 9 Shadow Mode: Pure Real-PDF Local Corpus Audit Sheet

> [!NOTE]
> **Audit Sheet Purpose:** This document provides side-by-side chapter comparison for 50 deterministically sampled disagreements from the dry-run of **285 unique genuine real PDFs** (0 synthetic overlap) in the local corpus evaluated on the sealed `pypdfium2` v2 engine (`engine-5a-9-permissive` / `b75177d`). Human reviewers mark their verdict (`v2_better`, `legacy_better`, or `tie`) in the table and cards below.

## 1. Summary Statistics

- **Total Unique Real PDFs Evaluated:** 285
- **Synthetic Overlap:** 0 (0.0%)
- **Total Pages:** 13,253
- **Exact Agreement (Legacy == V2):** 91 documents (31.9%)
- **Disagreements Logged:** 194 documents (68.1%)
- **Audit Sample Size:** 50 documents (Seed 42)
- **V2 Status Distribution (Across all 285 real PDFs):**
  - `auto_accepted`: 129 (45.3%)
  - `needs_review`: 148 (51.9%)
  - `no_structure`: 8 (2.8%)
  - `failed`: 0 (0.0%)
- **Observed Extraction Latency (Across all 285 real PDFs):**
  - Legacy Extractor: p50 = 15.63 ms, p95 = 329.4 ms, max = 13435.67 ms
  - Hardened V2 Engine: p50 = 147.71 ms, p95 = 7352.41 ms, max = 53064.49 ms
- **Observed Peak Traced Memory (Across all 285 real PDFs via tracemalloc):**
  - Hardened V2 Engine: p50 = 0.63 MB, p95 = 21.43 MB, max = 147.07 MB

## 2. 50-Disagreement Audit Table

|  #  | Document Hash    | Pages | Legacy Chs | V2 Chs | V2 Status     | V2 Conf | Diff Count | Human Verdict              |
| :-: | :--------------- | ----: | ---------: | -----: | :------------ | ------: | ---------: | :------------------------- |
|  1  | 033cc709b4637088 |    11 |          5 |      4 | auto_accepted |    0.88 |          5 | [ ] v2 / [ ] leg / [ ] tie |
|  2  | 0b46bc54709eb372 |    46 |         23 |     13 | needs_review  |    0.50 |         21 | [ ] v2 / [ ] leg / [ ] tie |
|  3  | 0b8c579253e1eaaf |    81 |         41 |    156 | needs_review  |    0.50 |        155 | [ ] v2 / [ ] leg / [ ] tie |
|  4  | 0d15b5fcd17f5388 |    14 |          3 |      8 | needs_review  |    0.71 |          8 | [ ] v2 / [ ] leg / [ ] tie |
|  5  | 12816fc5290a4432 |    19 |         30 |      7 | auto_accepted |    0.96 |         30 | [ ] v2 / [ ] leg / [ ] tie |
|  6  | 19560dcbfbc7935a |    68 |         66 |    226 | needs_review  |    0.50 |        225 | [ ] v2 / [ ] leg / [ ] tie |
|  7  | 1a511f418749514c |    12 |          7 |      6 | auto_accepted |    0.88 |          7 | [ ] v2 / [ ] leg / [ ] tie |
|  8  | 1a5da1db5001ee12 |    13 |          4 |      5 | needs_review  |    0.50 |          5 | [ ] v2 / [ ] leg / [ ] tie |
|  9  | 1b02aa5c6aea7db4 |     8 |          5 |      4 | auto_accepted |    0.88 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 10  | 1eba30e588ad9070 |     6 |         10 |     14 | needs_review  |    0.75 |         12 | [ ] v2 / [ ] leg / [ ] tie |
| 11  | 26542ab07ed8d9c5 |     8 |          5 |      4 | auto_accepted |    0.88 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 12  | 282790a3296ae4e9 |    10 |          6 |      5 | auto_accepted |    0.88 |          6 | [ ] v2 / [ ] leg / [ ] tie |
| 13  | 2dde4692e48c192f |    14 |          6 |      5 | auto_accepted |    0.88 |          6 | [ ] v2 / [ ] leg / [ ] tie |
| 14  | 2e302f5a26bb75c1 |    41 |         12 |    143 | needs_review  |    0.50 |        142 | [ ] v2 / [ ] leg / [ ] tie |
| 15  | 3bc5aacabcd85f93 |    17 |          7 |      6 | auto_accepted |    0.88 |          7 | [ ] v2 / [ ] leg / [ ] tie |
| 16  | 40a68c699756ca4f |     9 |          4 |      5 | needs_review  |    0.50 |          4 | [ ] v2 / [ ] leg / [ ] tie |
| 17  | 43b2573ae1c715bf |    12 |          7 |      6 | auto_accepted |    0.88 |          7 | [ ] v2 / [ ] leg / [ ] tie |
| 18  | 43e3b199e5bd24cd |    11 |          5 |      4 | auto_accepted |    0.88 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 19  | 4903e1fe4b172f38 |     7 |          6 |      6 | auto_accepted |    0.88 |          4 | [ ] v2 / [ ] leg / [ ] tie |
| 20  | 4de63e949fdf5c1d |    46 |         23 |     13 | needs_review  |    0.50 |         21 | [ ] v2 / [ ] leg / [ ] tie |
| 21  | 563272d74783f1a4 |    10 |        200 |      6 | needs_review  |    0.56 |        199 | [ ] v2 / [ ] leg / [ ] tie |
| 22  | 59d0385e059c5ec4 |    99 |         41 |     42 | needs_review  |    0.56 |         41 | [ ] v2 / [ ] leg / [ ] tie |
| 23  | 5a13cfdd74d11037 |    14 |          6 |      5 | auto_accepted |    0.88 |          6 | [ ] v2 / [ ] leg / [ ] tie |
| 24  | 6acbe70c3a9ccf96 |   819 |        154 |     20 | needs_review  |    0.50 |        154 | [ ] v2 / [ ] leg / [ ] tie |
| 25  | 6eb3b92dd1c72738 |    23 |         17 |     84 | needs_review  |    0.50 |         84 | [ ] v2 / [ ] leg / [ ] tie |
| 26  | 731052d5af0213de |    68 |         66 |    226 | needs_review  |    0.50 |        225 | [ ] v2 / [ ] leg / [ ] tie |
| 27  | 7786dc59e3201bc4 |    67 |         37 |     40 | needs_review  |    0.54 |         39 | [ ] v2 / [ ] leg / [ ] tie |
| 28  | 88148d48451e37d8 |    66 |         23 |    231 | needs_review  |    0.50 |        230 | [ ] v2 / [ ] leg / [ ] tie |
| 29  | 9414e70510e4e00e |    69 |         66 |    231 | needs_review  |    0.50 |        230 | [ ] v2 / [ ] leg / [ ] tie |
| 30  | 94c4d142202980bb |    46 |         23 |     13 | needs_review  |    0.50 |         21 | [ ] v2 / [ ] leg / [ ] tie |
| 31  | 9c18c92baeaa2362 |    38 |         31 |      8 | needs_review  |    0.56 |         30 | [ ] v2 / [ ] leg / [ ] tie |
| 32  | 9eac4786f389abdf |    64 |         27 |    182 | needs_review  |    0.50 |        181 | [ ] v2 / [ ] leg / [ ] tie |
| 33  | abe2dd8571d1ab6a |     4 |          4 |      0 | no_structure  |    0.35 |          4 | [ ] v2 / [ ] leg / [ ] tie |
| 34  | b2026d352b7b30e3 |    13 |          4 |      5 | needs_review  |    0.50 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 35  | b9a489f199e4dcba |    27 |         21 |     81 | needs_review  |    0.50 |         80 | [ ] v2 / [ ] leg / [ ] tie |
| 36  | c57cbf0e96e7f493 |     8 |          5 |      4 | auto_accepted |    0.88 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 37  | cc71e84148dced85 |     9 |          5 |      6 | needs_review  |    0.81 |          5 | [ ] v2 / [ ] leg / [ ] tie |
| 38  | ccc91f2a6e12958f |    64 |         12 |    219 | needs_review  |    0.50 |        219 | [ ] v2 / [ ] leg / [ ] tie |
| 39  | cf006476de69b9b5 |     7 |          7 |      1 | no_structure  |    0.35 |          7 | [ ] v2 / [ ] leg / [ ] tie |
| 40  | de21bd84311b4f94 |    12 |          7 |      6 | auto_accepted |    0.88 |          7 | [ ] v2 / [ ] leg / [ ] tie |
| 41  | e025e6b51be62a98 |   147 |         21 |     11 | needs_review  |    0.50 |         20 | [ ] v2 / [ ] leg / [ ] tie |
| 42  | e6010ff01339b2e4 |     8 |         13 |     15 | needs_review  |    0.72 |         14 | [ ] v2 / [ ] leg / [ ] tie |
| 43  | eacbc89a18ff6e30 |    21 |          2 |     32 | needs_review  |    0.61 |         32 | [ ] v2 / [ ] leg / [ ] tie |
| 44  | ed1b7688772f0e89 |    69 |         66 |    228 | needs_review  |    0.50 |        227 | [ ] v2 / [ ] leg / [ ] tie |
| 45  | ee28a60c08619922 |    64 |          9 |    151 | needs_review  |    0.50 |        150 | [ ] v2 / [ ] leg / [ ] tie |
| 46  | f15bd926c9bc7dad |    68 |         66 |    229 | needs_review  |    0.50 |        228 | [ ] v2 / [ ] leg / [ ] tie |
| 47  | f5b82ea7caf57384 |     7 |          6 |      6 | auto_accepted |    0.88 |          4 | [ ] v2 / [ ] leg / [ ] tie |
| 48  | fc8e9c4fdff16b4f |    62 |          7 |    190 | needs_review  |    0.50 |        190 | [ ] v2 / [ ] leg / [ ] tie |
| 49  | fdcdc6b17d041d11 |    52 |         39 |     47 | needs_review  |    0.69 |         46 | [ ] v2 / [ ] leg / [ ] tie |
| 50  | ff8f33a1fbf8e902 |    48 |         36 |     37 | needs_review  |    0.67 |         36 | [ ] v2 / [ ] leg / [ ] tie |

---

## 3. Detailed Comparison Cards for Sampled Disagreements

### Item 1: `033cc709b4637088...` — Synthetic Stress Benchmark: front_matter_mimic (Variant 006)

- **Document Hash:** `033cc709b463708836057ef28e3c7e172e03d4a8cfc43ae2568402f6fd1c4b96`
- **Pages:** 11 | **Legacy Chapters:** 5 | **V2 Chapters:** 4 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Preface & Foreword           |    p.3-5     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-5       | Chapter 1: Algorithmic Fo... |    p.6-8     | Chapter 2: Distributed St... |
  |    4    |      p.6-8       | Chapter 2: Distributed St... |    p.9-11    | Chapter 3: Concurrency Co... |
  |    5    |      p.9-11      | Chapter 3: Concurrency Co... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 2: `0b46bc54709eb372...` — CI/CD, RELEASE, COST, LATENCY, AND RELIABILITY

- **Document Hash:** `0b46bc54709eb3724b9d094d8c11810289c42d260936e15f7831fd50fe30cbf6`
- **Pages:** 46 | **Legacy Chapters:** 23 | **V2 Chapters:** 13 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 21
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                   |
  | :-----: | :--------------: | :--------------------------- | :----------: | :------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter               |
  |    2    |      p.2-2       | Table of Contents            |    p.1-3     | Chapter                    |
  |    3    |      p.3-3       | Preface                      |    p.3-3     | Chapter                    |
  |    4    |      p.4-4       | Part I: DELIVERY             |    p.3-4     | Chapter                    |
  |    5    |      p.5-7       | Chapter 1: CI/CD FOUNDATI... |    p.4-5     | Chapter                    |
  |    6    |      p.8-10      | Chapter 2: ENVIRONMENTS      |    p.5-6     | Chapter                    |
  |    7    |     p.11-13      | Chapter 3: RELEASE GATES     |    p.6-7     | Chapter                    |
  |    8    |     p.14-14      | Part 2: CHANGE SAFETY        |    p.7-7     | Chapter                    |
  |    9    |     p.15-17      | Chapter 4: MIGRATION WATC... |    p.8-9     | Chapter                    |
  |   10    |     p.18-20      | Chapter 5: FEATURE FLAGS     |    p.9-10    | Chapter                    |
  |   11    |     p.21-23      | Chapter 6: ROLLBACK AND F... |   p.10-10    | Chapter                    |
  |   12    |     p.24-24      | Part 3: RUNTIME              |   p.11-12    | Chapter                    |
  |   13    |     p.25-27      | Chapter 7: MONITORING        |   p.12-46    | Chapter                    |
  |   14    |     p.28-30      | Chapter 8: SLOS AND ERROR... |      —       | —                          |
  |   15    |     p.31-33      | Chapter 9: RETRIES AND ID... |      —       | —                          |
  |   ...   |       ...        | _(+8 additional chapters)_   |     ...      | _(+0 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 3: `0b8c579253e1eaaf...` — End-to-End Agent Implementation Engineering

- **Document Hash:** `0b8c579253e1eaaf332cf0aa071093531b50b3aa99ea968e4587359c2fb29b65`
- **Pages:** 81 | **Legacy Chapters:** 41 | **V2 Chapters:** 156 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 155
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-4       | Table of Contents            |    p.1-1     | END-TO-END                   |
  |    3    |      p.5-7       | Chapter 1: What an Agent ... |    p.1-1     | AGENT IMPLEMENTATION         |
  |    4    |      p.8-10      | Chapter 2: The Agent Loop... |    p.1-1     | ENGINEERING                  |
  |    5    |     p.11-12      | Chapter 3: LLM Integratio... |    p.1-1     | The Complete Technical Bi... |
  |    6    |     p.13-15      | Chapter 4: Tool Use and F... |    p.1-1     | Agents                       |
  |    7    |     p.16-17      | Chapter 5: The ReAct Patt... |    p.1-1     | LLM Integration              | Memory ...        |
  |    8    |     p.18-18      | Part 2: MEMORY ARCHITECTU... |    p.1-1     | Multi-Agent Orchestration... |
  |    9    |     p.19-20      | Chapter 6: The Four Memor... |    p.1-1     | Security                     | Observability ... |
  |   10    |     p.21-22      | Chapter 7: Working Memory... |    p.1-1     | From zero to a production... |
  |   11    |     p.23-24      | Chapter 8: Long-Term Memo... |    p.1-1     | Everything you need to bu... |
  |   12    |     p.25-26      | Chapter 9: Episodic and S... |    p.1-3     | 2026 Edition                 |
  |   13    |     p.27-27      | Chapter 10: Memory Compre... |    p.4-4     | PART I: AGENT FOUNDATIONS    |
  |   14    |     p.28-28      | Part 3: TOOL SYSTEMS         |    p.4-4     | What agents actually are ... |
  |   15    |     p.29-29      | Chapter 11: Tool Design P... |    p.5-5     | CHAPTER 1 — What an Agent... |
  |   ...   |       ...        | _(+26 additional chapters)_  |     ...      | _(+141 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 4: `0d15b5fcd17f5388...` — OS + COMPUTER NETWORKS + DBMS

- **Document Hash:** `0d15b5fcd17f538814aabd005f37e92eedc82e56b4ff112caad6b55d1986e61b`
- **Pages:** 14 | **Legacy Chapters:** 3 | **V2 Chapters:** 8 | **V2 Status:** `needs_review` (Conf: 0.7098)
- **Boundary Diffs:** 8
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-8       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.9-13      | Index usage, query rewrit... |    p.1-1     | OS + COMPUTER NETWORKS + ... |
  |    3    |     p.14-14      | Week 1: 2 (OS): Processes... |    p.1-4     | 1. Operating Systems (OS)    |
  |    4    |        —         | —                            |    p.4-7     | 2. Computer Networks (CN)    |
  |    5    |        —         | —                            |    p.8-11    | 3. Databases (DBMS)          |
  |    6    |        —         | —                            |   p.11-12    | 4. Integration of OS + CN... |
  |    7    |        —         | —                            |   p.12-13    | 5. Capstone for Interview... |
  |    8    |        —         | —                            |   p.13-14    | Execution Plan (8 Weeks f... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 5: `12816fc5290a4432...` — EVALS FOR AGENTS

- **Document Hash:** `12816fc5290a44328f29e9243fe950c9959ee9081f408d7cf154fb5541184e32`
- **Pages:** 19 | **Legacy Chapters:** 30 | **V2 Chapters:** 7 | **V2 Status:** `auto_accepted` (Conf: 0.96)
- **Boundary Diffs:** 30
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-4       | Table of Contents            |    p.3-3     | How to Read This Book        |
  |    3    |      p.5-5       | 1. The Eval Loop Itself      |    p.5-6     | LEVEL 1 — FOUNDATIONAL EV... |
  |    4    |      p.5-5       | 2. Defining What             |    p.7-9     | LEVEL 2 — ADVANCED EVAL E... |
  |    5    |      p.5-5       | 3. Building the Golden Se... |   p.10-12    | LEVEL 3 — FRONTIER EVAL E... |
  |    6    |      p.6-6       | 4. Grading Function Basic... |   p.13-15    | LEVEL 4 — EXOTIC EVAL ENG... |
  |    7    |      p.6-6       | 5. Wiring Evals into CI      |   p.16-19    | CLOSING — THE ESCALATION ... |
  |    8    |      p.7-7       | 6. Trajectory Evaluation,... |      —       | —                            |
  |    9    |      p.7-7       | 7. Tool-Call and Action-L... |      —       | —                            |
  |   10    |      p.7-7       | 8. LLM-as-Judge and Rubri... |      —       | —                            |
  |   11    |      p.8-8       | 9. Statistical Power and ... |      —       | —                            |
  |   12    |      p.8-8       | 10. Contamination and Tes... |      —       | —                            |
  |   13    |      p.8-8       | 11. Cost, Latency, and Ef... |      —       | —                            |
  |   14    |      p.9-9       | 12. Flakiness and Non-Det... |      —       | —                            |
  |   15    |      p.9-9       | 13. Eval Result Observabi... |      —       | —                            |
  |   ...   |       ...        | _(+15 additional chapters)_  |     ...      | _(+0 additional chapters)_   |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 6: `19560dcbfbc7935a...` — THE COORDINATION PROTOCOLS BIBLE

- **Document Hash:** `19560dcbfbc7935a8f4f42aebeb5586f34b50bd53bab4201cf3e44f8b84ad438`
- **Pages:** 68 | **Legacy Chapters:** 66 | **V2 Chapters:** 226 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 225
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-1     | THE COORDINATION             |
  |    3    |      p.4-5       | Preface                      |    p.1-1     | PROTOCOLS                    |
  |    4    |      p.6-6       | Part I: FOUNDATIONS OF       |    p.1-1     | BIBLE                        |
  |    5    |      p.7-7       | Chapter 1: Why Coordinati... |    p.1-1     | The Complete Practitioner... |
  |    6    |      p.8-8       | Chapter 2: The Coordinati... |    p.1-2     | For Human Teams and AI Ag... |
  |    7    |      p.9-9       | Chapter 3: Explicit vs. I... |    p.3-3     | Chapter 29 Idempotency in... |
  |    8    |     p.10-10      | Chapter 4: Synchronous vs... |    p.3-3     | Chapter 30 Versioning and... |
  |    9    |     p.11-11      | Chapter 5: The Cost of Mi... |    p.3-3     | Chapter 31 Rollback and R... |
  |   10    |     p.12-12      | Part 2: CORE COORDINATION    |    p.3-3     | PART VII — QUALITY AND GO... |
  |   11    |     p.13-13      | Chapter 6: Message Passin... |    p.3-3     | Chapter 32 Definition of ... |
  |   12    |     p.14-14      | Chapter 7: Request-Respon... |    p.3-3     | Chapter 34 Deadlock and L... |
  |   13    |     p.15-15      | Chapter 8: Publish-Subscr... |    p.3-3     | Chapter 35 Common Coordin... |
  |   14    |     p.16-16      | Chapter 9: Consensus and ... |    p.3-3     | Chapter 36 Verifying Coor... |
  |   15    |     p.17-17      | Chapter 10: Locking and M... |    p.3-3     | PART VIII — ADVANCED TECH... |
  |   ...   |       ...        | _(+51 additional chapters)_  |     ...      | _(+211 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 7: `1a511f418749514c...` — Synthetic Stress Benchmark: offset_page_numbers (Variant 000

- **Document Hash:** `1a511f418749514c550cab06bfe54795d1a136c3ffb8947a3da419516c5577de`
- **Pages:** 12 | **Legacy Chapters:** 7 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 7
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |    p.9-10    | Chapter 4: Memory Topolog... |
  |    6    |      p.9-10      | Chapter 4: Memory Topolog... |   p.11-12    | Chapter 5: Cache Invalida... |
  |    7    |     p.11-12      | Chapter 5: Cache Invalida... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 8: `1a5da1db5001ee12...` — Synthetic Stress Benchmark: wrong_bookmarks (Variant 001)

- **Document Hash:** `1a5da1db5001ee1255b53123ce49037446d58357433a567603a3bced9e12beb3`
- **Pages:** 13 | **Legacy Chapters:** 4 | **V2 Chapters:** 5 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Chapter 1: Algorithmic Fo... |    p.1-1     | Front Matter                 |
  |    2    |      p.3-5       | Chapter 2: Distributed St... |    p.2-2     | Chapter 2: Distributed St... |
  |    3    |      p.6-8       | Chapter 3: Concurrency Co... |    p.2-4     | Chapter 1: Algorithmic Fo... |
  |    4    |      p.9-13      | Chapter 4: Memory Topolog... |    p.5-7     | Chapter 3: Concurrency Co... |
  |    5    |        —         | —                            |    p.8-13    | Chapter 4: Memory Topolog... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 9: `1b02aa5c6aea7db4...` — Synthetic Stress Benchmark: roman_numeral_front_matter (Vari

- **Document Hash:** `1b02aa5c6aea7db4ad5a35fa929ffb0e7e82d057533ede326b88f0ebab699050`
- **Pages:** 8 | **Legacy Chapters:** 5 | **V2 Chapters:** 4 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 10: `1eba30e588ad9070...` — RAG Further Reading, Fully Explained

- **Document Hash:** `1eba30e588ad9070b5d6b5fcc74a8f483c0b5af8017cc151517453bd5b991307`
- **Pages:** 6 | **Legacy Chapters:** 10 | **V2 Chapters:** 14 | **V2 Status:** `needs_review` (Conf: 0.751)
- **Boundary Diffs:** 12
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | 1. The Original RAG Paper    |    p.1-1     | Front Matter                 |
  |    2    |      p.1-1       | 2. Self-RAG                  |    p.1-1     | RAG Further Reading, Full... |
  |    3    |      p.2-2       | 3. Corrective RAG (CRAG)     |    p.1-1     | A companion deep-dive to ... |
  |    4    |      p.2-2       | 4. HyDE (Hypothetical Doc... |    p.1-1     | 1. The Original RAG Paper    |
  |    5    |      p.3-3       | 5. RAG-Fusion                |    p.1-2     | 2. Self-RAG                  |
  |    6    |      p.3-3       | 6. GraphRAG                  |    p.2-2     | 3. Corrective RAG (CRAG)     |
  |    7    |      p.3-3       | 7. FLARE (Forward-Looking... |    p.2-2     | 4. HyDE (Hypothetical Doc... |
  |    8    |      p.4-4       | 8. REPLUG                    |    p.3-3     | 5. RAG-Fusion                |
  |    9    |      p.4-4       | 9. RAGAS                     |    p.3-3     | 6. GraphRAG                  |
  |   10    |      p.5-6       | 10. Lost in the Middle       |    p.3-4     | 7. FLARE (Forward-Looking... |
  |   11    |        —         | —                            |    p.4-4     | 8. REPLUG                    |
  |   12    |        —         | —                            |    p.4-5     | 9. RAGAS                     |
  |   13    |        —         | —                            |    p.5-5     | 10. Lost in the Middle       |
  |   14    |        —         | —                            |    p.5-6     | Bonus: Adaptive-RAG (refe... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 11: `26542ab07ed8d9c5...` — Synthetic Stress Benchmark: front_matter_mimic (Variant 002)

- **Document Hash:** `26542ab07ed8d9c50d491422816d203a7e750c9725e15465c72439acc8e2df4d`
- **Pages:** 8 | **Legacy Chapters:** 5 | **V2 Chapters:** 4 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Preface & Foreword           |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 12: `282790a3296ae4e9...` — Synthetic Stress Benchmark: toc_with_offset (Variant 001)

- **Document Hash:** `282790a3296ae4e95d8d9c5abda8a6f18e546514d4638aef8a893768b769e43f`
- **Pages:** 10 | **Legacy Chapters:** 6 | **V2 Chapters:** 5 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 6
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |    p.9-10    | Chapter 4: Memory Topolog... |
  |    6    |      p.9-10      | Chapter 4: Memory Topolog... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 13: `2dde4692e48c192f...` — Synthetic Stress Benchmark: toc_with_offset (Variant 007)

- **Document Hash:** `2dde4692e48c192f3624cd61c9d1053a15f61c14d33da1907d9b60ab60904efb`
- **Pages:** 14 | **Legacy Chapters:** 6 | **V2 Chapters:** 5 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 6
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-5     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-5       | Chapter 1: Algorithmic Fo... |    p.6-8     | Chapter 2: Distributed St... |
  |    4    |      p.6-8       | Chapter 2: Distributed St... |    p.9-11    | Chapter 3: Concurrency Co... |
  |    5    |      p.9-11      | Chapter 3: Concurrency Co... |   p.12-14    | Chapter 4: Memory Topolog... |
  |    6    |     p.12-14      | Chapter 4: Memory Topolog... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 14: `2e302f5a26bb75c1...` — DOMINATE CLAUDE CODE: ULTRA THINK — The Agent Mastery Bible

- **Document Hash:** `2e302f5a26bb75c1571ee3164368d4f96e220620f32ccfa8acb522eb3d6736ee`
- **Pages:** 41 | **Legacy Chapters:** 12 | **V2 Chapters:** 143 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 142
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | Preface: A NOTE FROM YOUR    |    p.1-1     | DOMINATE                     |
  |    3    |      p.3-13      | Part I: THE FOUNDATION       |    p.1-1     | CLAUDE CODE                  |
  |    4    |     p.14-17      | Part 2: AGENT ARCHITECTUR... |    p.1-1     | ULTRA THINK                  |
  |    5    |     p.18-21      | Part 3: ELITE SYSTEMS        |    p.1-1     | THE AGENT MASTERY BIBLE      |
  |    6    |     p.22-26      | Part 4: ADVANCED PATTERNS    |    p.1-1     | With 80 Progressive Ready... |
  |    7    |     p.27-29      | Part V: GRANDMASTER LEVEL    |    p.1-1     | From First Command to Sov... |
  |    8    |     p.30-37      | Part 6: THE DOMINATOR LEV... |    p.2-2     | PREFACE: A NOTE FROM YOUR    |
  |    9    |     p.38-38      | Bonus chapter 1: The Anat... |    p.2-2     | MENTOR                       |
  |   10    |     p.39-39      | Bonus chapter 3: The Agen... |    p.2-2     | PROMPT: THE CORE PROMISE     |
  |   11    |     p.40-40      | Bonus chapter 4: The Comp... |    p.2-2     | not use them verbatim. Th... |
  |   12    |     p.40-41      | Bonus chapter 5: The Ulti... |    p.2-2     | Now. Let us go through al... |
  |   13    |        —         | —                            |    p.3-3     | PART I: THE FOUNDATION       |
  |   14    |        —         | —                            |    p.3-3     | Levels 1-10: From Zero to... |
  |   15    |        —         | —                            |    p.4-4     | LEVEL 1 — The Mental Mode... |
  |   ...   |       ...        | _(+0 additional chapters)_   |     ...      | _(+128 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 15: `3bc5aacabcd85f93...` — Synthetic Stress Benchmark: toc_with_offset (Variant 004)

- **Document Hash:** `3bc5aacabcd85f939032608d41152dbfde810bdfd8c54be74c907e0445146afc`
- **Pages:** 17 | **Legacy Chapters:** 7 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 7
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-5     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-5       | Chapter 1: Algorithmic Fo... |    p.6-8     | Chapter 2: Distributed St... |
  |    4    |      p.6-8       | Chapter 2: Distributed St... |    p.9-11    | Chapter 3: Concurrency Co... |
  |    5    |      p.9-11      | Chapter 3: Concurrency Co... |   p.12-14    | Chapter 4: Memory Topolog... |
  |    6    |     p.12-14      | Chapter 4: Memory Topolog... |   p.15-17    | Chapter 5: Cache Invalida... |
  |    7    |     p.15-17      | Chapter 5: Cache Invalida... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 16: `40a68c699756ca4f...` — Synthetic Stress Benchmark: wrong_bookmarks (Variant 007)

- **Document Hash:** `40a68c699756ca4f5717fd55734a91bada19f65a641f79ebc930d6f6f369055c`
- **Pages:** 9 | **Legacy Chapters:** 4 | **V2 Chapters:** 5 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 4
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Chapter 1: Algorithmic Fo... |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Chapter 2: Distributed St... |    p.2-2     | Chapter 2: Distributed St... |
  |    3    |      p.4-5       | Chapter 3: Concurrency Co... |    p.2-3     | Chapter 1: Algorithmic Fo... |
  |    4    |      p.6-9       | Chapter 4: Memory Topolog... |    p.4-5     | Chapter 3: Concurrency Co... |
  |    5    |        —         | —                            |    p.6-9     | Chapter 4: Memory Topolog... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 17: `43b2573ae1c715bf...` — Synthetic Stress Benchmark: offset_page_numbers (Variant 001

- **Document Hash:** `43b2573ae1c715bf863feac6adaaabf78d8c7d3193055b75a004b0df2dbb857d`
- **Pages:** 12 | **Legacy Chapters:** 7 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 7
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |    p.9-10    | Chapter 4: Memory Topolog... |
  |    6    |      p.9-10      | Chapter 4: Memory Topolog... |   p.11-12    | Chapter 5: Cache Invalida... |
  |    7    |     p.11-12      | Chapter 5: Cache Invalida... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 18: `43e3b199e5bd24cd...` — Synthetic Stress Benchmark: toc_with_offset (Variant 007)

- **Document Hash:** `43e3b199e5bd24cd5b34a46b667fd001183f872c27a532e07c2cc965fc4328f2`
- **Pages:** 11 | **Legacy Chapters:** 5 | **V2 Chapters:** 4 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-5     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-5       | Chapter 1: Algorithmic Fo... |    p.6-8     | Chapter 2: Distributed St... |
  |    4    |      p.6-8       | Chapter 2: Distributed St... |    p.9-11    | Chapter 3: Concurrency Co... |
  |    5    |      p.9-11      | Chapter 3: Concurrency Co... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 19: `4903e1fe4b172f38...` — Synthetic Stress Benchmark: mid_page_chapter_start (Variant

- **Document Hash:** `4903e1fe4b172f3899f7c454a93c491126ec13d444b0f310227929d1ea16463b`
- **Pages:** 7 | **Legacy Chapters:** 6 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 4
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | Chapter 1: Algorithmic Fo... |    p.2-3     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-3       | Chapter 2: Distributed St... |    p.3-4     | Chapter 2: Distributed St... |
  |    4    |      p.4-4       | Chapter 3: Concurrency Co... |    p.4-5     | Chapter 3: Concurrency Co... |
  |    5    |      p.5-5       | Chapter 4: Memory Topolog... |    p.5-6     | Chapter 4: Memory Topolog... |
  |    6    |      p.6-7       | Chapter 5: Cache Invalida... |    p.6-7     | Chapter 5: Cache Invalida... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 20: `4de63e949fdf5c1d...` — TESTING MASTERY

- **Document Hash:** `4de63e949fdf5c1d1cc3619da9600ef3628a96c55b4f66201c53329491b43dd8`
- **Pages:** 46 | **Legacy Chapters:** 23 | **V2 Chapters:** 13 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 21
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                   |
  | :-----: | :--------------: | :--------------------------- | :----------: | :------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter               |
  |    2    |      p.2-2       | Table of Contents            |    p.1-3     | Chapter                    |
  |    3    |      p.3-3       | Preface                      |    p.3-3     | Chapter                    |
  |    4    |      p.4-4       | Part I: FOUNDATION           |    p.3-4     | Chapter                    |
  |    5    |      p.5-7       | Chapter 1: TESTING MINDSE... |    p.4-5     | Chapter                    |
  |    6    |      p.8-10      | Chapter 2: UNIT TESTS        |    p.5-6     | Chapter                    |
  |    7    |     p.11-13      | Chapter 3: INTEGRATION TE... |    p.6-7     | Chapter                    |
  |    8    |     p.14-14      | Part 2: WORKFLOWS            |    p.7-8     | Chapter                    |
  |    9    |     p.15-17      | Chapter 4: END-TO-END TES... |    p.8-9     | Chapter                    |
  |   10    |     p.18-20      | Chapter 5: REGRESSION TES... |    p.9-10    | Chapter                    |
  |   11    |     p.21-23      | Chapter 6: NEGATIVE-PATH ... |   p.10-11    | Chapter                    |
  |   12    |     p.24-24      | Part 3: BOUNDARIES           |   p.11-12    | Chapter                    |
  |   13    |     p.25-27      | Chapter 7: CONTRACT TESTS    |   p.12-46    | Chapter                    |
  |   14    |     p.28-30      | Chapter 8: FIXTURES AND T... |      —       | —                          |
  |   15    |     p.31-33      | Chapter 9: MOCKS, STUBS, ... |      —       | —                          |
  |   ...   |       ...        | _(+8 additional chapters)_   |     ...      | _(+0 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 21: `563272d74783f1a4...` — CLAUDE_CODE_GOD_LEVEL_RUTHLESS_AUDIT_GAP_MAP

- **Document Hash:** `563272d74783f1a423721a5c558d083a11a74cc797319496ecd0da51349cf14f`
- **Pages:** 10 | **Legacy Chapters:** 200 | **V2 Chapters:** 6 | **V2 Status:** `needs_review` (Conf: 0.564)
- **Boundary Diffs:** 199
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | 1. Brief Anatomy -           |    p.1-1     | Claude Code God-Level Con... |
  |    3    |      p.2-2       | 2. Intent Extraction -       |    p.1-3     | Audit and Gap Map            |
  |    4    |      p.2-2       | 3. Non-Goals -               |    p.4-8     | V4: Plan Mode, Reasoning,... |
  |    5    |      p.2-2       | 4. Constraints -             |    p.8-8     | 18. PR Preparation -> V8_... |
  |    6    |      p.2-2       | 5. Success Criteria -        |    p.9-10    | V10: Release, Incident, O... |
  |    7    |      p.2-2       | 6. Evidence Contracts -      |      —       | —                            |
  |    8    |      p.2-2       | 7. Scope Locks -             |      —       | —                            |
  |    9    |      p.2-2       | 8. Ambiguity Handling -      |      —       | —                            |
  |   10    |      p.2-2       | 9. Deliverable Specs -       |      —       | —                            |
  |   11    |      p.2-2       | 10. Acceptance Gates -       |      —       | —                            |
  |   12    |      p.2-2       | 11. Review-Ready Briefs -    |      —       | —                            |
  |   13    |      p.2-2       | 12. Task Decomposition -     |      —       | —                            |
  |   14    |      p.2-2       | 13. Risk Language -          |      —       | —                            |
  |   15    |      p.2-2       | 14. Escalation Language -    |      —       | —                            |
  |   ...   |       ...        | _(+185 additional chapters)_ |     ...      | _(+0 additional chapters)_   |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 22: `59d0385e059c5ec4...` — PRODUCTION MCP MASTERY

- **Document Hash:** `59d0385e059c5ec428a3f657ae15be55228cd96788cb8957902ac7ad53eb74a0`
- **Pages:** 99 | **Legacy Chapters:** 41 | **V2 Chapters:** 42 | **V2 Status:** `needs_review` (Conf: 0.5565)
- **Boundary Diffs:** 41
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | PRODUCTION MCPMASTERY        |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | CONTENTSTable of Contents    |    p.1-1     | PRODUCTION MCPMASTERY        |
  |    3    |      p.4-4       | PREFACEHow This Book Work... |    p.2-3     | CONTENTSTable of Contents    |
  |    4    |      p.5-5       | PRODUCTION MCPARCHITECTUR... |    p.4-5     | PREFACEHow This Book Work... |
  |    5    |      p.6-8       | Chapter 1: 1Streamable HT... |    p.5-5     | PRODUCTION MCPARCHITECTUR... |
  |    6    |      p.9-11      | Chapter 1: 2Tool-Catalog ... |    p.6-8     | CHAPTER 1.1Streamable HTT... |
  |    7    |     p.12-14      | Chapter 1: 3Long-Running ... |    p.9-11    | CHAPTER 1.2Tool-Catalog V... |
  |    8    |     p.15-17      | Chapter 1: 4Tool Design a... |   p.12-14    | CHAPTER 1.3Long-Running W... |
  |    9    |     p.18-20      | Chapter 1: 5Latency, Rate... |   p.15-17    | CHAPTER 1.4Tool Design at... |
  |   10    |     p.21-23      | Chapter 1: 6MCP Server Te... |   p.18-20    | CHAPTER 1.5Latency, Rate ... |
  |   11    |     p.24-26      | Chapter 1: 7Level 1 Build... |   p.21-23    | CHAPTER 1.6MCP Server Tes... |
  |   12    |     p.27-27      | MCP SECURITY ANDTRUST BOU... |   p.24-27    | CHAPTER 1.7Level 1 Build:... |
  |   13    |     p.28-30      | Chapter 2: 1OAuth 2.1 for... |   p.27-27    | MCP SECURITY ANDTRUST BOU... |
  |   14    |     p.31-33      | Chapter 2: 2Authorization... |   p.28-30    | CHAPTER 2.1OAuth 2.1 for ... |
  |   15    |     p.34-36      | Chapter 2: 3Credential Br... |   p.31-33    | CHAPTER 2.2Authorization ... |
  |   ...   |       ...        | _(+26 additional chapters)_  |     ...      | _(+27 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 23: `5a13cfdd74d11037...` — Synthetic Stress Benchmark: toc_with_offset (Variant 003)

- **Document Hash:** `5a13cfdd74d11037025ac658bc724b64c43d11f7e60211b02fcadcdf61dee2ab`
- **Pages:** 14 | **Legacy Chapters:** 6 | **V2 Chapters:** 5 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 6
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-5     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-5       | Chapter 1: Algorithmic Fo... |    p.6-8     | Chapter 2: Distributed St... |
  |    4    |      p.6-8       | Chapter 2: Distributed St... |    p.9-11    | Chapter 3: Concurrency Co... |
  |    5    |      p.9-11      | Chapter 3: Concurrency Co... |   p.12-14    | Chapter 4: Memory Topolog... |
  |    6    |     p.12-14      | Chapter 4: Memory Topolog... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 24: `6acbe70c3a9ccf96...` — A2A PROTOCOL ENGINEERING

- **Document Hash:** `6acbe70c3a9ccf96b9edeb825b87b96233fd1106e6d4a7572aa8d13fe394d974`
- **Pages:** 819 | **Legacy Chapters:** 154 | **V2 Chapters:** 20 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 154
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-31      | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |     p.32-74      | APPENDIX                     |    p.1-1     | ATTEMPTED_FIXES: - step:     |
  |    3    |     p.75-76      | APPENDIX                     |    p.1-2     | result: <outcome or new e... |
  |    4    |     p.77-78      | Preface                      |    p.3-3     | FIX                          |
  |    5    |     p.79-80      | Chapter 1: The Mental Mod... |    p.4-4     | ORCH                         |
  |    6    |     p.81-82      | Chapter 2: Installation a... |    p.4-4     | ORCH                         |
  |    7    |     p.83-84      | Chapter 3: CLAUDE.md: You... |    p.4-4     | ORCH                         |
  |    8    |     p.85-86      | Chapter 4: Director Mode:... |    p.4-4     | ORCH                         |
  |    9    |     p.87-88      | Chapter 5: Slash Commands... |    p.4-4     | # Launch each agent in it... |
  |   10    |     p.89-90      | Chapter 6: Model Selectio... |    p.4-4     | cd # Terminal                |
  |   11    |     p.91-92      | Chapter 7: Context Manage... |    p.4-5     | cd # Terminal                |
  |   12    |     p.93-94      | Chapter 8: Hooks: Automat... |    p.6-15    | CLAUDE.md: 40 rules. Slas... |
  |   13    |     p.95-96      | Chapter 9: Plan Mode: Sep... |   p.15-17    | FIX                          |
  |   14    |     p.97-98      | Chapter 10: MCP: The Univ... |   p.17-17    | CHAPTER                      |
  |   15    |     p.99-100     | Chapter 11: The Agent Loo... |   p.17-20    | CLAUDE.md: 80 rules. Slas... |
  |   ...   |       ...        | _(+139 additional chapters)_ |     ...      | _(+5 additional chapters)_   |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 25: `6eb3b92dd1c72738...` — INSTRUCTION ENGINEERING: ADVANCED STRATEGIES

- **Document Hash:** `6eb3b92dd1c72738492b87cc9ddd5d5613bd884b6ea7c5b5f66e54599157eb51`
- **Pages:** 23 | **Legacy Chapters:** 17 | **V2 Chapters:** 84 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 84
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-6       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.7-7       | 1. Base layer                |    p.1-1     | IE INSTRUCTION ENGINEERIN... |
  |    3    |      p.7-7       | 2. Highest-tier condition... |    p.1-1     | ADVANCED                     |
  |    4    |      p.7-7       | 3. Feature/tool modules      |    p.1-1     | STRATEGIES                   |
  |    5    |      p.7-7       | 4. Session context           |    p.1-1     | 10 Advanced Techniques — ... |
  |    6    |      p.7-8       | 5. Base layer restated (b... |    p.1-1     | For instruction sets that... |
  |    7    |      p.9-9       | 3. If BREACH or PARTIAL      |    p.1-1     | multi-model deployment, a... |
  |    8    |      p.9-10      | 4. Feed the result back t... |    p.1-1     | Prerequisite: Instruction... |
  |    9    |     p.11-11      | 1. Baseline                  |    p.1-1     | July 2026 · Practitioner ... |
  |   10    |     p.11-11      | 2. Port                      |    p.2-2     | WHY THIS VOLUME EXISTS       |
  |   11    |     p.11-11      | 3. Differential test         |    p.2-2     | Beyond the Fundamentals      |
  |   12    |     p.12-12      | 4. Recalibrate               |    p.2-2     | Contradiction Graph Analy... |
  |   13    |     p.12-20      | 5. Re-baseline               |    p.2-2     | 01                           |
  |   14    |     p.21-21      | 2. GRAPH — contradiction/... |    p.2-2     | Attention Economics & Sal... |
  |   15    |     p.21-21      | 3. COMPOSE — assemble dep... |    p.2-2     | 02                           |
  |   ...   |       ...        | _(+2 additional chapters)_   |     ...      | _(+69 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 26: `731052d5af0213de...` — THE OUTPUT REVIEW BIBLE

- **Document Hash:** `731052d5af0213de343b62c0cad3210220466844d23756c85c26feb8dbe5b2a1`
- **Pages:** 68 | **Legacy Chapters:** 66 | **V2 Chapters:** 226 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 225
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-1     | THE OUTPUT                   |
  |    3    |      p.4-5       | Preface                      |    p.1-1     | REVIEW                       |
  |    4    |      p.6-6       | Part I: FOUNDATIONS OF       |    p.1-1     | BIBLE                        |
  |    5    |      p.7-7       | Chapter 1: Why Review Is ... |    p.1-1     | The Complete Practitioner... |
  |    6    |      p.8-8       | Chapter 2: The Cost of No... |    p.1-2     | For Human Teams and AI Ag... |
  |    7    |      p.9-9       | Chapter 3: What Review Ac... |    p.3-3     | Chapter 29 Manual Spot-Ch... |
  |    8    |     p.10-10      | Chapter 4: Independence —... |    p.3-3     | Chapter 30 Cross-Referenc... |
  |    9    |     p.11-11      | Chapter 5: Review Types: ... |    p.3-3     | Chapter 31 Adversarial Re... |
  |   10    |     p.12-12      | Part 2: CORE REVIEW          |    p.3-3     | PART VII — QUALITY AND GO... |
  |   11    |     p.13-13      | Chapter 6: Definition of ... |    p.3-3     | Chapter 32 Definition of ... |
  |   12    |     p.14-14      | Chapter 7: Checklist-Driv... |    p.3-3     | Chapter 34 Calibrating Re... |
  |   13    |     p.15-15      | Chapter 8: Rubric-Based R... |    p.3-3     | Chapter 35 Common Review ... |
  |   14    |     p.16-16      | Chapter 9: Diff-Based Rev... |    p.3-3     | Chapter 36 Measuring Revi... |
  |   15    |     p.17-17      | Chapter 10: Sampling — Wh... |    p.3-3     | PART VIII — ADVANCED TECH... |
  |   ...   |       ...        | _(+51 additional chapters)_  |     ...      | _(+211 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 27: `7786dc59e3201bc4...` — GRAPH

- **Document Hash:** `7786dc59e3201bc4f56d67396f3be0c5e5e820044e6b871b1043f74548f9f81d`
- **Pages:** 67 | **Legacy Chapters:** 37 | **V2 Chapters:** 40 | **V2 Status:** `needs_review` (Conf: 0.5413)
- **Boundary Diffs:** 39
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | GRAPH ENGINEERING            |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | CONTENTSTable of Contents    |    p.1-1     | GRAPH ENGINEERING            |
  |    3    |      p.4-4       | Preface: TO VOLUME TWOPas... |    p.2-3     | CONTENTSTable of Contents    |
  |    4    |      p.5-5       | ADVANCED PRODUCTIONTECHNI... |    p.4-5     | PREFACE TO VOLUME TWOPast... |
  |    5    |      p.6-7       | CHAPTER 61Probabilistic R... |    p.5-5     | ADVANCED PRODUCTIONTECHNI... |
  |    6    |      p.8-9       | CHAPTER 62Reinforcement-L... |    p.6-7     | CHAPTER 61Probabilistic R... |
  |    7    |     p.10-11      | CHAPTER 63Graph Diffing a... |    p.8-8     | CHAPTER 62Reinforcement-L... |
  |    8    |     p.12-13      | CHAPTER 64Temporal Graphs... |   p.10-11    | CHAPTER 63Graph Diffing a... |
  |    9    |     p.14-15      | CHAPTER 65Causal Tracing:... |   p.12-13    | CHAPTER 64Temporal Graphs... |
  |   10    |     p.16-17      | CHAPTER 66Chaos Engineeri... |   p.14-15    | CHAPTER 65Causal Tracing:... |
  |   11    |     p.18-19      | CHAPTER 67Hardware-Aware ... |   p.16-17    | CHAPTER 66Chaos Engineeri... |
  |   12    |     p.20-20      | CHAPTER 68Energy and Carb... |   p.18-19    | CHAPTER 67Hardware-Aware ... |
  |   13    |     p.21-21      | CHAPTER 69Graph Compilers... |   p.20-20    | CHAPTER 68Energy and Carb... |
  |   14    |     p.22-23      | CHAPTER 70Multi-Objective... |   p.21-21    | CHAPTER 69Graph Compilers... |
  |   15    |     p.24-24      | FRONTIERARCHITECTURES        |   p.22-24    | CHAPTER 70Multi-Objective... |
  |   ...   |       ...        | _(+22 additional chapters)_  |     ...      | _(+25 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 28: `88148d48451e37d8...` — PLAN MODE & SUBAGENTS: The Precision Bible

- **Document Hash:** `88148d48451e37d88835c790270462085a5eee9e65b872f2cd0e53db073a57d6`
- **Pages:** 66 | **Legacy Chapters:** 23 | **V2 Chapters:** 231 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 230
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | Preface: FROM THE MENTOR     |    p.1-1     | PLAN MODE                    |
  |    3    |      p.3-3       | Part I: PLAN MODE — THE      |    p.1-1     | SUBAGENTS                    |
  |    4    |      p.4-5       | Chapter 1: What Plan Mode... |    p.1-1     | THE PRECISION BIBLE          |
  |    5    |      p.6-9       | Chapter 2: What a Perfect... |    p.1-1     | Every Corner of Plan Mode... |
  |    6    |     p.10-11      | Chapter 3: CLAUDE.md Arch... |    p.1-1     | and the Art of Making Age... |
  |    7    |     p.12-18      | Section 5: The Uncertaint... |    p.1-1     | Written by a Mentor Who H... |
  |    8    |     p.19-21      | Chapter 6: Plan Mode for ... |    p.1-1     | Who Knows Every Corner, E... |
  |    9    |     p.22-22      | Part 2: SUBAGENTS — THE      |    p.1-1     | "Plan Mode is not a featu... |
  |   10    |     p.23-24      | Chapter 7: What Subagents... |    p.1-1     | and that separation is th... |
  |   11    |     p.25-27      | Chapter 8: Designing Suba... |    p.1-1     | March 2026 · The Definiti... |
  |   12    |     p.28-31      | Chapter 9: The Parallel S... |    p.2-2     | PREFACE: FROM THE MENTOR     |
  |   13    |     p.32-35      | Chapter 10: The Evaluator... |    p.2-2     | write prompts that produc... |
  |   14    |     p.36-37      | Chapter 11: Agent Teams v... |    p.2-2     | This book covers Plan Mod... |
  |   15    |     p.38-40      | Chapter 12: The Subagent ... |    p.2-2     | CRITICAL WARNING             |
  |   ...   |       ...        | _(+8 additional chapters)_   |     ...      | _(+216 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 29: `9414e70510e4e00e...` — THE AGENT SPECIALIZATION BIBLE

- **Document Hash:** `9414e70510e4e00e9809ad17e4246b117c8886f11aad8dc27e8ab060e8080c0a`
- **Pages:** 69 | **Legacy Chapters:** 66 | **V2 Chapters:** 231 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 230
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-1     | THE AGENT                    |
  |    3    |      p.4-5       | Preface                      |    p.1-1     | SPECIALIZATION               |
  |    4    |      p.6-6       | Part I: WHY SPECIALIZATIO... |    p.1-1     | BIBLE                        |
  |    5    |      p.7-7       | Chapter 1: The Generalist... |    p.1-1     | The Complete Practitioner... |
  |    6    |      p.8-8       | Chapter 2: Specialization... |    p.1-2     | For Human Teams and AI Ag... |
  |    7    |      p.9-9       | Chapter 3: The Cost of a ... |    p.3-3     | Chapter 29 Fallback and E... |
  |    8    |     p.10-10      | Chapter 4: Specialization... |    p.3-3     | Chapter 30 Load Balancing... |
  |    9    |     p.11-11      | Chapter 5: The Expertise ... |    p.3-3     | Chapter 31 Avoiding Speci... |
  |   10    |     p.12-12      | Part 2: DESIGNING A          |    p.3-3     | PART VII — QUALITY AND GO... |
  |   11    |     p.13-13      | Chapter 6: Defining an Ag... |    p.3-3     | Chapter 32 Definition of ... |
  |   12    |     p.14-14      | Chapter 7: Writing a Role... |    p.3-3     | Chapter 34 Specialist Dri... |
  |   13    |     p.15-15      | Chapter 8: Tool Access as... |    p.3-3     | Chapter 35 Common Special... |
  |   14    |     p.16-16      | Chapter 9: Context Curati... |    p.3-3     | Chapter 36 Auditing a Spe... |
  |   15    |     p.17-17      | Chapter 10: Anti-Goals — ... |    p.3-3     | PART VIII — ADVANCED TECH... |
  |   ...   |       ...        | _(+51 additional chapters)_  |     ...      | _(+216 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 30: `94c4d142202980bb...` — TOOL-BUILDING, MCP, AND AUTOMATION

- **Document Hash:** `94c4d142202980bb98c5b2580bc0fb8d13ec214c6ded47ba39728c65e22cd25c`
- **Pages:** 46 | **Legacy Chapters:** 23 | **V2 Chapters:** 13 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 21
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                   |
  | :-----: | :--------------: | :--------------------------- | :----------: | :------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter               |
  |    2    |      p.2-2       | Table of Contents            |    p.1-3     | Chapter                    |
  |    3    |      p.3-3       | Preface                      |    p.3-3     | Chapter                    |
  |    4    |      p.4-4       | Part I: TOOLS                |    p.3-4     | Chapter                    |
  |    5    |      p.5-7       | Chapter 1: TOOL-BUILDING ... |    p.4-5     | Chapter                    |
  |    6    |      p.8-10      | Chapter 2: COMMAND-LINE I... |    p.5-6     | Chapter                    |
  |    7    |     p.11-13      | Chapter 3: SCRIPTS AS SMA... |    p.6-7     | Chapter                    |
  |    8    |     p.14-14      | Part 2: CONTRACTS            |    p.7-8     | Chapter                    |
  |    9    |     p.15-17      | Chapter 4: TOOL CONTRACTS    |    p.8-9     | Chapter                    |
  |   10    |     p.18-20      | Chapter 5: SCHEMAS AND VA... |    p.9-10    | Chapter                    |
  |   11    |     p.21-23      | Chapter 6: MCP SERVERS       |   p.10-11    | Chapter                    |
  |   12    |     p.24-24      | Part 3: AGENT RUNTIME        |   p.11-12    | Chapter                    |
  |   13    |     p.25-27      | Chapter 7: AGENT WRAPPERS    |   p.12-46    | Chapter                    |
  |   14    |     p.28-30      | Chapter 8: REPO SCANNERS     |      —       | —                          |
  |   15    |     p.31-33      | Chapter 9: AUTOMATIONS       |      —       | —                          |
  |   ...   |       ...        | _(+8 additional chapters)_   |     ...      | _(+0 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 31: `9c18c92baeaa2362...` — GUARDRAILS & PERMISSIONS

- **Document Hash:** `9c18c92baeaa2362f66ddb62868e8145c40f031e14cacda862079a02419cb32a`
- **Pages:** 38 | **Legacy Chapters:** 31 | **V2 Chapters:** 8 | **V2 Status:** `needs_review` (Conf: 0.5589)
- **Boundary Diffs:** 30
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.3-4       | How to Read This Book        |    p.3-3     | How to Read This Book        |
  |    3    |      p.5-5       | 1. Permission vs             |    p.4-9     | LEVEL 1 — FOUNDATIONAL GU... |
  |    4    |      p.6-6       | 2. The Allowlist Default     |   p.10-18    | LEVEL 2 — ADVANCED GUARDR... |
  |    5    |      p.7-7       | 3. Scoped Credentials Per... |   p.19-26    | LEVEL 3 — FRONTIER GUARDR... |
  |    6    |      p.8-8       | 4. Human Approval for Des... |   p.27-33    | LEVEL 4 — EXOTIC GUARDRAI... |
  |    7    |      p.9-10      | 5. The Permission Prompt ... |   p.34-36    | CLOSING — THE ESCALATION ... |
  |    8    |     p.11-11      | 6. Blast-Radius Tiering      |   p.37-38    | Glossary                     |
  |    9    |     p.12-12      | 7. Role-Based Access for ... |      —       | —                            |
  |   10    |     p.13-13      | 8. Time-Boxed and Revocab... |      —       | —                            |
  |   11    |     p.14-14      | 9. Guardrails as Input Va... |      —       | —                            |
  |   12    |     p.15-15      | 10. Guardrails as Output ... |      —       | —                            |
  |   13    |     p.16-16      | 11. Policy-as-Code for Pe... |      —       | —                            |
  |   14    |     p.17-17      | 12. Escalation Paths When... |      —       | —                            |
  |   15    |     p.18-19      | 13. Audit Logging of Ever... |      —       | —                            |
  |   ...   |       ...        | _(+16 additional chapters)_  |     ...      | _(+0 additional chapters)_   |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 32: `9eac4786f389abdf...` — Prompt Chaining: The Mastery Bible

- **Document Hash:** `9eac4786f389abdf754a1b32e8b8510c7ddef438dd63c2ca4d709d66c7214836`
- **Pages:** 64 | **Legacy Chapters:** 27 | **V2 Chapters:** 182 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 181
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | Preface: WHAT THIS BOOK I... |    p.1-1     | PROMPT                       |
  |    3    |      p.3-3       | Part I: THE FOUNDATION OF    |    p.1-1     | CHAINING                     |
  |    4    |      p.4-5       | Chapter 1: The Anatomy of... |    p.1-1     | THE MASTERY BIBLE            |
  |    5    |      p.6-9       | Chapter 2: The Six Chain ... |    p.1-1     | Pure Extreme Strategies ·... |
  |    6    |     p.10-12      | Chapter 3: Output Contrac... |    p.1-1     | Architectures · Patterns     |
  |    7    |     p.13-13      | Part 2: THE 20 CORE TECHN... |    p.1-1     | Every chain type. Every d... |
  |    8    |     p.14-16      | Chapter 4: Decomposition ... |    p.1-1     | Written for practitioners... |
  |    9    |     p.17-20      | Chapter 5: Transformation... |    p.1-1     | "A single prompt is a sho... |
  |   10    |     p.21-25      | Chapter 6: Control Flow T... |    p.1-1     | March 2026 · The Definiti... |
  |   11    |     p.26-29      | Chapter 7: Context Manage... |    p.2-2     | PREFACE: WHAT THIS BOOK I... |
  |   12    |     p.30-30      | Part 3: EXTREME PATTERNS     |    p.2-2     | IS NOT                       |
  |   13    |     p.31-32      | Chapter 8: The Adversaria... |    p.2-2     | building systems where no... |
  |   14    |     p.33-34      | Chapter 9: The Self-Consi... |    p.2-2     | CHAINING PRINCIPLE           |
  |   15    |     p.35-36      | Chapter 10: The Decompose... |    p.2-2     | transformation. Your job ... |
  |   ...   |       ...        | _(+12 additional chapters)_  |     ...      | _(+167 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 33: `abe2dd8571d1ab6a...` — Synthetic Stress Benchmark: no_structure (Variant 003)

- **Document Hash:** `abe2dd8571d1ab6aba2526a49ca93536c3dd7fcddb49c7813417867a2237b32b`
- **Pages:** 4 | **Legacy Chapters:** 4 | **V2 Chapters:** 0 | **V2 Status:** `no_structure` (Conf: 0.35)
- **Boundary Diffs:** 4
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title             | V2 Start–End | V2 Title |
  | :-----: | :--------------: | :----------------------- | :----------: | :------- |
  |    1    |      p.1-1       | Cover & Overview         |      —       | —        |
  |    2    |      p.2-2       | Module Overview: Slide 2 |      —       | —        |
  |    3    |      p.3-3       | Module Overview: Slide 3 |      —       | —        |
  |    4    |      p.4-4       | Module Overview: Slide 4 |      —       | —        |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 34: `b2026d352b7b30e3...` — Synthetic Stress Benchmark: wrong_bookmarks (Variant 004)

- **Document Hash:** `b2026d352b7b30e3a583c59c7477400a1b13965b83cd826777958f330650d31c`
- **Pages:** 13 | **Legacy Chapters:** 4 | **V2 Chapters:** 5 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Chapter 1: Algorithmic Fo... |    p.1-1     | Front Matter                 |
  |    2    |      p.3-5       | Chapter 2: Distributed St... |    p.2-2     | Chapter 2: Distributed St... |
  |    3    |      p.6-8       | Chapter 3: Concurrency Co... |    p.2-4     | Chapter 1: Algorithmic Fo... |
  |    4    |      p.9-13      | Chapter 4: Memory Topolog... |    p.5-7     | Chapter 3: Concurrency Co... |
  |    5    |        —         | —                            |    p.8-13    | Chapter 4: Memory Topolog... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 35: `b9a489f199e4dcba...` — THE TOOL ORCHESTRATION BIBLE

- **Document Hash:** `b9a489f199e4dcba57b1f9cdac49bb07ba3b805c72e60ea575f0e68acd7c5390`
- **Pages:** 27 | **Legacy Chapters:** 21 | **V2 Chapters:** 81 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 80
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-2     | THE TOOL ORCHESTRATION BI... |
  |    3    |      p.4-12      | Table of Contents            |    p.3-3     | CHAPTER 39 — The Master O... |
  |    4    |     p.13-13      | Chapter 21: Fallback When... |    p.3-3     | APPENDIX F — The 14-Day O... |
  |    5    |     p.14-14      | Part V: ERROR HANDLING AN... |    p.4-4     | THE TOOL ORCHESTRATION BI... |
  |    6    |     p.14-14      | Chapter 22: Designing for... |    p.4-4     | The Complete Practitioner... |
  |    7    |     p.15-15      | Chapter 26: Idempotency a... |    p.4-4     | PART VI — MULTI-AGENT TOO... |
  |    8    |     p.16-16      | Part 6: MULTI-AGENT TOOL ... |    p.4-4     | PREFACE                      |
  |    9    |     p.16-16      | Chapter 27: The Orchestra... |    p.6-6     | PART I — WHY ORCHESTRATIO... |
  |   10    |     p.17-17      | Chapter 30: Cross-Tool Ve... |    p.6-6     | CHAPTER 1 — The Single-To... |
  |   11    |     p.18-18      | Part 7: QUALITY AND GOVER... |    p.6-6     | CHAPTER 2 — Orchestration... |
  |   12    |     p.18-19      | Chapter 31: Definition of... |    p.6-6     | CHAPTER 3 — The Cost of A... |
  |   13    |     p.20-20      | Part 8: ADVANCED TECHNIQU... |    p.6-6     | Ad Hoc Chain                 |
  |   14    |     p.20-20      | Chapter 35: Dynamic Tool ... |    p.7-7     | CHAPTER 4 — Where Orchest... |
  |   15    |     p.21-21      | Chapter 38: Orchestration... |    p.7-7     | CHAPTER 5 — The Orchestra... |
  |   ...   |       ...        | _(+6 additional chapters)_   |     ...      | _(+66 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 36: `c57cbf0e96e7f493...` — Synthetic Stress Benchmark: toc_with_offset (Variant 002)

- **Document Hash:** `c57cbf0e96e7f493702d4d2ae5d46018ad60bb072e805ee8763ff36783b5e733`
- **Pages:** 8 | **Legacy Chapters:** 5 | **V2 Chapters:** 4 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 37: `cc71e84148dced85...` — Synthetic Stress Benchmark: no_bookmarks (Variant 003)

- **Document Hash:** `cc71e84148dced85f934b70d9e2ba11d00b6306781594992ce59e2286869c0c4`
- **Pages:** 9 | **Legacy Chapters:** 5 | **V2 Chapters:** 6 | **V2 Status:** `needs_review` (Conf: 0.8137)
- **Boundary Diffs:** 5
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Chapter 1: Algorithmic Fo... |    p.1-1     | Architectural Reference M... |
  |    3    |      p.4-5       | Chapter 2: Distributed St... |    p.2-3     | Chapter 1: Algorithmic Fo... |
  |    4    |      p.6-7       | Chapter 3: Concurrency Co... |    p.4-5     | Chapter 2: Distributed St... |
  |    5    |      p.8-9       | Chapter 4: Memory Topolog... |    p.6-7     | Chapter 3: Concurrency Co... |
  |    6    |        —         | —                            |    p.8-9     | Chapter 4: Memory Topolog... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 38: `ccc91f2a6e12958f...` — CODEX MASTERY: Complete Edition

- **Document Hash:** `ccc91f2a6e12958f0529ab4ea10c0361256c59a1d2df93c680c6e087ba1de720`
- **Pages:** 64 | **Legacy Chapters:** 12 | **V2 Chapters:** 219 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 219
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.3-13      | Part I: UPDATED EDITION: ... |    p.1-1     | CODEX MASTERY                |
  |    3    |     p.14-21      | Table of Contents            |    p.1-1     | COMPLETE EDITION             |
  |    4    |     p.22-40      | Part 2: THE 80 LEVELS: RE... |    p.1-1     | 8 Communication Templates... |
  |    5    |     p.41-42      | Part 3: SUBAGENT PRECISIO... |    p.1-1     | Everything that was missi... |
  |    6    |     p.43-49      | Part 4: ALL 8 COMMUNICATI... |    p.1-1     | implemented.                 |
  |    7    |     p.50-50      | Part V: POST-SESSION HARV... |    p.1-1     | 2025 · Practitioner Suppl... |
  |    8    |     p.51-53      | Part 6: MASTER QUICK REFE... |    p.2-2     | WHY THIS SUPPLEMENT EXIST... |
  |    9    |     p.54-55      | Part 7: ZERO-TO-SOVEREIGN... |    p.2-2     | Fix                          |
  |   10    |     p.56-57      | Part 8: EMERGENCY DIAGNOS... |    p.3-3     | PART I — UPDATED EDITION:... |
  |   11    |     p.58-60      | Part 9: THE SOVEREIGN SYS... |    p.3-3     | FIX 01                       |
  |   12    |     p.61-64      | Part X: COMPLETE CODEX.md... |    p.3-3     | .codexignore — The Free 5... |
  |   13    |        —         | —                            |    p.3-5     | The Production .codexigno... |
  |   14    |        —         | —                            |    p.5-5     | CODEX.md Rule to Add         |
  |   15    |        —         | —                            |    p.5-5     | PRECISION INSIGHT            |
  |   ...   |       ...        | _(+0 additional chapters)_   |     ...      | _(+204 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 39: `cf006476de69b9b5...` — Synthetic Stress Benchmark: no_structure (Variant 002)

- **Document Hash:** `cf006476de69b9b5452a7b01a2cf6e580dbf5cb15f3fa9d967a8362a8d7e1570`
- **Pages:** 7 | **Legacy Chapters:** 7 | **V2 Chapters:** 1 | **V2 Status:** `no_structure` (Conf: 0.35)
- **Boundary Diffs:** 7
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-7     | Empirical Evaluation of A... |
  |    2    |      p.2-2       | Section 1: 1 Analysis and... |      —       | —                            |
  |    3    |      p.3-3       | Section 2: 1 Analysis and... |      —       | —                            |
  |    4    |      p.4-4       | Section 3: 1 Analysis and... |      —       | —                            |
  |    5    |      p.5-5       | Section 4: 1 Analysis and... |      —       | —                            |
  |    6    |      p.6-6       | Section 5: 1 Analysis and... |      —       | —                            |
  |    7    |      p.7-7       | Section 6: 1 Analysis and... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 40: `de21bd84311b4f94...` — Synthetic Stress Benchmark: toc_with_offset (Variant 002)

- **Document Hash:** `de21bd84311b4f941912319337d778da7d0f71e4916a8ea8f94da72b6fb881ba`
- **Pages:** 12 | **Legacy Chapters:** 7 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 7
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.2-2       | Table Of Contents            |    p.3-4     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-4       | Chapter 1: Algorithmic Fo... |    p.5-6     | Chapter 2: Distributed St... |
  |    4    |      p.5-6       | Chapter 2: Distributed St... |    p.7-8     | Chapter 3: Concurrency Co... |
  |    5    |      p.7-8       | Chapter 3: Concurrency Co... |    p.9-10    | Chapter 4: Memory Topolog... |
  |    6    |      p.9-10      | Chapter 4: Memory Topolog... |   p.11-12    | Chapter 5: Cache Invalida... |
  |    7    |     p.11-12      | Chapter 5: Cache Invalida... |      —       | —                            |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 41: `e025e6b51be62a98...` — STACK

- **Document Hash:** `e025e6b51be62a9891093a2372cf4ee3f224c56bdafb3d8e5dadeaa3194eed7f`
- **Pages:** 147 | **Legacy Chapters:** 21 | **V2 Chapters:** 11 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 20
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                   |
  | :-----: | :--------------: | :--------------------------- | :----------: | :------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter               |
  |    2    |      p.2-3       | Preface: A NOTE FROM YOUR... |    p.1-2     | Level                      |
  |    3    |      p.4-6       | Table of Contents            |    p.2-3     | Level                      |
  |    4    |      p.7-7       | APPENDIX — The Three-Year... |    p.3-5     | Level                      |
  |    5    |      p.7-7       | Index · A Note on Sourcin... |    p.5-5     | Level                      |
  |    6    |      p.8-26      | Part I: THE LANDSCAPE SHI... |    p.5-6     | Level                      |
  |    7    |     p.27-28      | Part I: RECAP                |    p.6-6     | Level                      |
  |    8    |     p.29-49      | Part 2: CORE PATTERNS OF ... |    p.6-8     | Level                      |
  |    9    |     p.50-52      | Part 2: RECAP                |    p.8-8     | Level                      |
  |   10    |     p.53-53      | Part 3: ELITE INFRASTRUCT... |    p.9-10    | Level                      |
  |   11    |     p.53-72      | Part 3: is where the book... |   p.10-147   | Level                      |
  |   12    |     p.73-76      | Part 3: RECAP                |      —       | —                          |
  |   13    |     p.77-77      | Part 4: ADVANCED PATTERNS    |      —       | —                          |
  |   14    |     p.77-100     | Part 4: is deliberately t... |      —       | —                          |
  |   15    |    p.101-103     | Part 4: RECAP                |      —       | —                          |
  |   ...   |       ...        | _(+6 additional chapters)_   |     ...      | _(+0 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 42: `e6010ff01339b2e4...` — THE PROMPT CHAINING

- **Document Hash:** `e6010ff01339b2e4630760fe21a256a50e08f528c74dd66428c7bdc4ac6a3b9a`
- **Pages:** 8 | **Legacy Chapters:** 13 | **V2 Chapters:** 15 | **V2 Status:** `needs_review` (Conf: 0.7245)
- **Boundary Diffs:** 14
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | 0. THE CORE PRINCIPLE        |    p.1-1     | THE PROMPT CHAINING          |
  |    3    |      p.2-2       | 1. THE ARCHITECTURES (Top... |    p.1-1     | BIBLE                        |
  |    4    |      p.3-3       | 2. THE INTERFACE CONTRACT... |    p.1-1     | ARCHITECTURES · STRATEGIE... |
  |    5    |      p.4-4       | 3. ERROR CONTAINMENT (Fig... |    p.2-2     | 0. THE CORE PRINCIPLE        |
  |    6    |      p.5-5       | 4. CONTEXT                   |    p.2-3     | 1. THE ARCHITECTURES (Top... |
  |    7    |      p.5-5       | 5. DECOMPOSITION STRATEGY... |    p.3-4     | 2. THE INTERFACE CONTRACT... |
  |    8    |      p.6-6       | 6. ROLE                      |    p.5-5     | 4. CONTEXT & STATE MANAGE... |
  |    9    |      p.6-6       | 7. PROMPT-LEVEL TECHNIQUE... |    p.5-6     | 5. DECOMPOSITION STRATEGY... |
  |   10    |      p.7-7       | 8. EVALUATION                |    p.6-6     | 6. ROLE & PERSPECTIVE TEC... |
  |   11    |      p.7-7       | 9. COST / LATENCY DISCIPL... |    p.6-7     | 7. PROMPT-LEVEL TECHNIQUE... |
  |   12    |      p.8-8       | 10. ANTI-PATTERNS (What K... |    p.7-7     | 8. EVALUATION & DEBUGGING    |
  |   13    |      p.8-8       | 11. THE MASTER CHECKLIST     |    p.7-7     | 9. COST / LATENCY DISCIPL... |
  |   14    |        —         | —                            |    p.8-8     | 10. ANTI-PATTERNS (What K... |
  |   15    |        —         | —                            |    p.8-8     | 11. THE MASTER CHECKLIST     |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 43: `eacbc89a18ff6e30...` — PROMPT ENGINEERING: VOLUME 4

- **Document Hash:** `eacbc89a18ff6e302e5dbb6883361cf32ace92a01aaa7f68c1c59f81dedc2bb2`
- **Pages:** 21 | **Legacy Chapters:** 2 | **V2 Chapters:** 32 | **V2 Status:** `needs_review` (Conf: 0.6069)
- **Boundary Diffs:** 32
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-9       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |     p.10-21      | Section 34: ) and adversa... |    p.2-2     | TECHNIQUE 39                 |
  |    3    |        —         | —                            |    p.3-4     | TECHNIQUE 40                 |
  |    4    |        —         | —                            |    p.4-5     | TECHNIQUE 41                 |
  |    5    |        —         | —                            |    p.5-6     | TECHNIQUE 42                 |
  |    6    |        —         | —                            |    p.6-6     | Memory Store Design Princ... |
  |    7    |        —         | —                            |    p.6-6     | LEVEL II — EXPERT III        |
  |    8    |        —         | —                            |    p.6-6     | Evaluation, Safety, Priva... |
  |    9    |        —         | —                            |    p.6-6     | TECHNIQUE 43                 |
  |   10    |        —         | —                            |    p.6-7     | LLM-as-Judge Design          |
  |   11    |        —         | —                            |    p.7-8     | TECHNIQUE 44                 |
  |   12    |        —         | —                            |    p.8-9     | TECHNIQUE 45                 |
  |   13    |        —         | —                            |    p.9-9     | TECHNIQUE 46                 |
  |   14    |        —         | —                            |   p.10-10    | Prompt CI/CD                 |
  |   15    |        —         | —                            |   p.11-11    | LEVEL III — MASTER III       |
  |   ...   |       ...        | _(+0 additional chapters)_   |     ...      | _(+17 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 44: `ed1b7688772f0e89...` — THE TASK DECOMPOSITION BIBLE

- **Document Hash:** `ed1b7688772f0e895f3e4c65d8cec961a0aa2da37fe534fe408313dd8abc4445`
- **Pages:** 69 | **Legacy Chapters:** 66 | **V2 Chapters:** 228 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 227
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-1     | THE TASK                     |
  |    3    |      p.4-5       | Preface                      |    p.1-1     | DECOMPOSITION                |
  |    4    |      p.6-6       | Part I: FOUNDATIONS OF       |    p.1-1     | BIBLE                        |
  |    5    |      p.7-7       | Chapter 1: Why Decomposit... |    p.1-1     | The Complete Practitioner... |
  |    6    |      p.8-8       | Chapter 2: The Cost of Un... |    p.1-2     | For Human Teams and AI Ag... |
  |    7    |      p.9-9       | Chapter 3: Atomic Tasks —... |    p.3-3     | Chapter 29 Identifying Fa... |
  |    8    |     p.10-10      | Chapter 4: The Dependency... |    p.3-3     | Chapter 30 Circular Depen... |
  |    9    |     p.11-11      | Chapter 5: Decomposition ... |    p.3-3     | Chapter 31 Buffering and ... |
  |   10    |     p.12-12      | Part 2: THE CORE             |    p.3-3     | PART VII — QUALITY AND VA... |
  |   11    |     p.13-13      | Chapter 6: Top-Down Decom... |    p.3-3     | Chapter 32 Definition of ... |
  |   12    |     p.14-14      | Chapter 7: Bottom-Up Deco... |    p.3-3     | Chapter 34 Quality Gates ... |
  |   13    |     p.15-15      | Chapter 8: The Work Break... |    p.3-3     | Chapter 35 Common Decompo... |
  |   14    |     p.16-16      | Chapter 9: MECE — Mutuall... |    p.3-3     | Chapter 36 Recomposition ... |
  |   15    |     p.17-17      | Chapter 10: The INVEST Cr... |    p.3-3     | PART VIII — ADVANCED TECH... |
  |   ...   |       ...        | _(+51 additional chapters)_  |     ...      | _(+213 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 45: `ee28a60c08619922...` — July 2026

- **Document Hash:** `ee28a60c0861992282b68282b233afa891627b0e1990a324e404cf8bd97d0aa1`
- **Pages:** 64 | **Legacy Chapters:** 9 | **V2 Chapters:** 151 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 150
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.3-3       | Part I: FOUNDATIONS          |    p.2-2     | P R E F A C E                |
  |    3    |      p.3-3       | Part 2: ADVANCED CONSTRUC... |    p.2-2     | Why This Book Exists         |
  |    4    |      p.3-3       | Part 3: GOVERNANCE, SAFET... |    p.3-3     | T A B L E O F C O N T E N... |
  |    5    |      p.4-4       | Part 4: PRODUCTION ARCHIT... |    p.3-3     | PART I — FOUNDATIONS         |
  |    6    |      p.4-35      | APPENDIX                     |    p.3-3     | 02.The Instruction Hierar... |
  |    7    |     p.36-55      | Chapter 8: becomes the pr... |    p.3-3     | 03.Why Models Follow Some... |
  |    8    |     p.56-56      | Chapter 13: means the sam... |    p.3-3     | 07.Instructions vs Contex... |
  |    9    |     p.56-64      | Chapter 15: at the wrong ... |    p.3-3     | 08.Structural Primitives:... |
  |   10    |        —         | —                            |    p.3-3     | 09.Ordering Effects: Prim... |
  |   11    |        —         | —                            |    p.3-3     | 10.Positive Instructions:... |
  |   12    |        —         | —                            |    p.3-3     | 13.The Instruction/Contex... |
  |   13    |        —         | —                            |    p.3-3     | PART II — ADVANCED CONSTR... |
  |   14    |        —         | —                            |    p.3-3     | 14.Layered Instructions: ... |
  |   15    |        —         | —                            |    p.3-3     | 15.Conditional Instructio... |
  |   ...   |       ...        | _(+0 additional chapters)_   |     ...      | _(+136 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 46: `f15bd926c9bc7dad...` — THE FAILURE MODES BIBLE

- **Document Hash:** `f15bd926c9bc7dad72e0974ca04e5c984f7f7804b86949bfa70a3d8f504ba045`
- **Pages:** 68 | **Legacy Chapters:** 66 | **V2 Chapters:** 229 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 228
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | Table of Contents            |    p.1-1     | THE FAILURE                  |
  |    3    |      p.4-5       | Preface                      |    p.1-1     | MODES                        |
  |    4    |      p.6-6       | Part I: FOUNDATIONS OF       |    p.1-1     | BIBLE                        |
  |    5    |      p.7-7       | Chapter 1: Why Catching F... |    p.1-1     | The Complete Practitioner... |
  |    6    |      p.8-8       | Chapter 2: Failure vs. Er... |    p.1-2     | For Human Teams and AI Ag... |
  |    7    |      p.9-9       | Chapter 3: The Detection ... |    p.3-3     | Chapter 29 Anomaly Detect... |
  |    8    |     p.10-10      | Chapter 4: Silent Failure... |    p.3-3     | Chapter 30 Automated Sani... |
  |    9    |     p.11-11      | Chapter 5: The Cost Curve... |    p.3-3     | Chapter 31 Human Spot-Che... |
  |   10    |     p.12-12      | Part 2: CORE FAILURE-MODE    |    p.3-3     | PART VII — RESPONSE AND C... |
  |   11    |     p.13-13      | Chapter 6: FMEA — Failure... |    p.3-3     | Chapter 32 Circuit Breake... |
  |   12    |     p.14-14      | Chapter 7: The Five Whys ... |    p.3-3     | Chapter 33 Containment Be... |
  |   13    |     p.15-15      | Chapter 8: Blast Radius A... |    p.3-3     | Chapter 34 Rollback as a ... |
  |   14    |     p.16-16      | Chapter 9: Leading vs. La... |    p.3-3     | Chapter 35 Common Failure... |
  |   15    |     p.17-17      | Chapter 10: Building a Fa... |    p.3-3     | Chapter 36 Measuring Mean... |
  |   ...   |       ...        | _(+51 additional chapters)_  |     ...      | _(+214 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 47: `f5b82ea7caf57384...` — Synthetic Stress Benchmark: mid_page_chapter_start (Variant

- **Document Hash:** `f5b82ea7caf57384e73a181823cbef7fb27a78d8e985bd931a0ae33d92597048`
- **Pages:** 7 | **Legacy Chapters:** 6 | **V2 Chapters:** 6 | **V2 Status:** `auto_accepted` (Conf: 0.88)
- **Boundary Diffs:** 4
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.2-2       | Chapter 1: Algorithmic Fo... |    p.2-3     | Chapter 1: Algorithmic Fo... |
  |    3    |      p.3-3       | Chapter 2: Distributed St... |    p.3-4     | Chapter 2: Distributed St... |
  |    4    |      p.4-4       | Chapter 3: Concurrency Co... |    p.4-5     | Chapter 3: Concurrency Co... |
  |    5    |      p.5-5       | Chapter 4: Memory Topolog... |    p.5-6     | Chapter 4: Memory Topolog... |
  |    6    |      p.6-7       | Chapter 5: Cache Invalida... |    p.6-7     | Chapter 5: Cache Invalida... |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 48: `fc8e9c4fdff16b4f...` — July 2026

- **Document Hash:** `fc8e9c4fdff16b4f821127fd4606268fc074c74c82a85c024b189529affd0bb7`
- **Pages:** 62 | **Legacy Chapters:** 7 | **V2 Chapters:** 190 | **V2 Status:** `needs_review` (Conf: 0.5)
- **Boundary Diffs:** 190
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Cover & Overview             |    p.1-1     | Front Matter                 |
  |    2    |      p.3-3       | Part I: FOUNDATIONS          |    p.1-1     | Part I — Foundations: Fro... |
  |    3    |      p.3-3       | Part 2: CONTRACTS BETWEEN... |    p.1-1     | Part II — Contracts Betwe... |
  |    4    |      p.3-3       | Part 3: TRUST, PERMISSION... |    p.1-1     | Part III — Trust, Permiss... |
  |    5    |      p.4-4       | Part 4: PRODUCTION PATTER... |    p.1-1     | Part IV — Production Patt... |
  |    6    |      p.4-25      | APPENDIX                     |    p.2-2     | P R E F A C E                |
  |    7    |     p.26-62      | Chapter 16: and, more fun... |    p.2-2     | Why This Book Exists         |
  |    8    |        —         | —                            |    p.3-3     | T A B L E O F C O N T E N... |
  |    9    |        —         | —                            |    p.3-3     | Inter-Graph Coordination     |
  |   10    |        —         | —                            |    p.3-3     | PART I — FOUNDATIONS         |
  |   11    |        —         | —                            |    p.3-3     | 01.Why Graphs Hit a Ceili... |
  |   12    |        —         | —                            |    p.3-3     | 03.A Brief History: FIPA,... |
  |   13    |        —         | —                            |    p.3-3     | 04.MCP vs A2A: Tool Acces... |
  |   14    |        —         | —                            |    p.3-3     | 06.Agent Discovery: Stati... |
  |   15    |        —         | —                            |    p.3-3     | 07.The Task Lifecycle: Su... |
  |   ...   |       ...        | _(+0 additional chapters)_   |     ...      | _(+175 additional chapters)_ |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 49: `fdcdc6b17d041d11...` — PARALLEL

- **Document Hash:** `fdcdc6b17d041d119aea32f071a8ba08c058acfeafb5d8c4be5bf32f031d3c3a`
- **Pages:** 52 | **Legacy Chapters:** 39 | **V2 Chapters:** 47 | **V2 Status:** `needs_review` (Conf: 0.6889)
- **Boundary Diffs:** 46
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-2       | Cover & Overview             |    p.1-2     | Front Matter                 |
  |    2    |      p.3-4       | How to Use This Book         |    p.3-3     | How to Use This Book         |
  |    3    |      p.5-5       | 1. The Single-Agent Ceili... |    p.4-4     | PART I — WHY PARALLEL, AN... |
  |    4    |      p.6-6       | 2. The Three Shapes of Pa... |    p.5-5     | 1. The Single-Agent Ceili... |
  |    5    |      p.7-8       | 3. The Parallelization Ch... |    p.6-6     | 2. The Three Shapes of Pa... |
  |    6    |      p.9-10      | 4. Claude Code               |    p.7-7     | 3. The Parallelization Ch... |
  |    7    |     p.11-11      | 5. Codex                     |    p.8-8     | PART II — THE TOOL LANDSC... |
  |    8    |     p.12-12      | 6. Cursor                    |    p.9-10    | 4. Claude Code: Worktrees... |
  |    9    |     p.13-14      | 7. Antigravity               |   p.11-11    | 5. Codex: Manager/Worker ... |
  |   10    |     p.15-15      | 8. The Rest of the Field,... |   p.12-12    | 6. Cursor: Background Age... |
  |   11    |     p.16-17      | 9. AGENTS                    |   p.13-14    | 7. Antigravity: The Manag... |
  |   12    |     p.18-18      | 10. Git Worktrees, Proper... |   p.15-15    | 8. The Rest of the Field,... |
  |   13    |     p.19-19      | 11. Cloud Sandboxes vs       |   p.16-16    | 9. AGENTS.md as the Cross... |
  |   14    |     p.20-20      | 12. Shared State Problems    |   p.17-17    | PART III — ISOLATION MECH... |
  |   15    |     p.21-21      | 13. The Dependency-Instal... |   p.18-18    | 10. Git Worktrees, Proper... |
  |   ...   |       ...        | _(+24 additional chapters)_  |     ...      | _(+32 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`

### Item 50: `ff8f33a1fbf8e902...` — COORDINATION ENGINEERING

- **Document Hash:** `ff8f33a1fbf8e9020ab25ee7730541c9fee6cf61328001c670fe61764894d871`
- **Pages:** 48 | **Legacy Chapters:** 36 | **V2 Chapters:** 37 | **V2 Status:** `needs_review` (Conf: 0.6718)
- **Boundary Diffs:** 36
- **Comparison:**
  | Chapter | Legacy Start–End | Legacy Title                 | V2 Start–End | V2 Title                     |
  | :-----: | :--------------: | :--------------------------- | :----------: | :--------------------------- |
  |    1    |      p.1-1       | COORDINATIONENGINEERING      |    p.1-1     | Front Matter                 |
  |    2    |      p.2-3       | CONTENTSTable of Contents    |    p.1-1     | COORDINATIONENGINEERING      |
  |    3    |      p.4-4       | PROTOCOLMECHANICS            |    p.2-4     | CONTENTSTable of Contents    |
  |    4    |      p.5-5       | CHAPTER 61Vector Clocks a... |    p.4-4     | PROTOCOLMECHANICS            |
  |    5    |      p.6-7       | CHAPTER 62CRDTs as the Al... |    p.5-5     | CHAPTER 61Vector Clocks a... |
  |    6    |      p.8-8       | CHAPTER 63Byzantine Fault... |    p.6-7     | CHAPTER 62CRDTs as the Al... |
  |    7    |      p.9-9       | CHAPTER 64Gossip Protocol... |    p.8-8     | CHAPTER 63Byzantine Fault... |
  |    8    |     p.10-11      | CHAPTER 65Consensus From ... |    p.9-9     | CHAPTER 64Gossip Protocol... |
  |    9    |     p.12-13      | CHAPTER 66Zero-Knowledge ... |   p.10-11    | CHAPTER 65Consensus From ... |
  |   10    |     p.14-14      | CHAPTER 67Homomorphic Com... |   p.12-13    | CHAPTER 66Zero-Knowledge ... |
  |   11    |     p.15-16      | CHAPTER 68Cryptographic C... |   p.14-14    | CHAPTER 67Homomorphic Com... |
  |   12    |     p.17-18      | CHAPTER 69Formal Verifica... |   p.15-15    | CHAPTER 68Cryptographic C... |
  |   13    |     p.19-19      | CHAPTER 70Protocol Compos... |   p.17-18    | CHAPTER 69Formal Verifica... |
  |   14    |     p.20-20      | GAME-THEORETIC ANDADVERSA... |   p.19-20    | CHAPTER 70Protocol Compos... |
  |   15    |     p.21-21      | CHAPTER 71Mechanism Desig... |   p.20-20    | GAME-THEORETIC ANDADVERSA... |
  |   ...   |       ...        | _(+21 additional chapters)_  |     ...      | _(+22 additional chapters)_  |
- **Verdict:** `[ ] v2_better` | `[ ] legacy_better` | `[ ] tie`
