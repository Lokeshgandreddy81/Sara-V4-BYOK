# Chapter Extraction Evaluation Report: `oracle` on `dev` split

**Total Documents Evaluated ($n$):** 3

## 1. Primary Playbook Measures

| Measure                               |          Value          |               95% Interval                |     Sample Size ($n$)     |
| :------------------------------------ | :---------------------: | :---------------------------------------: | :-----------------------: |
| **Silent-wrong rate**                 |        **0.00%**        | [0.00%, 56.15%] (Rule of 3: $\le 1.0000$) |   $n = 3$ auto-accepted   |
| **Auto-accept rate**                  |       **100.00%**       |             [43.85%, 100.00%]             |       $n = 3$ docs        |
| **Error-detection recall**            |         **n/a**         |                    n/a                    |  $n = 0$ boundary errors  |
| **no_structure-misroute rate**        |         **n/a**         |                    n/a                    | $n = 0$ no_structure docs |
| **Boundary F1 at $t=0$ (with title)** |       **1.0000**        |             [1.0000, 1.0000]              | $n = 3$ docs (bootstrap)  |
| Boundary F1 at $t=0$ (no title)       |         1.0000          |             [1.0000, 1.0000]              |       $n = 3$ docs        |
| Boundary F1 at $t=1$ (with title)     |         1.0000          |             [1.0000, 1.0000]              |       $n = 3$ docs        |
| Type accuracy (matched $t=0$)         |         100.00%         |                     —                     |  over matched boundaries  |
| Document-exact rate                   |         100.00%         |             [43.85%, 100.00%]             |       $n = 3$ docs        |
| p50 / p95 latency                     |     0.1 ms / 0.2 ms     |                     —                     |   born-digital & scans    |
| Average LLM calls / tokens            | 0.00 calls / 0.0 tokens |                     —                     |       per document        |

> [!NOTE]
> _Boundary metrics strictly exclude document opening (0, 0.0) and terminating (last page, 1.0) edges per SPEC §4.1 / §5._
> _Statistical property: Zero errors in $n = 3$ auto-accepted documents bounds the silent-wrong rate at approximately $3/n = 1.0000$ ($3/n$ rule)._

## 2. Strata Performance Breakdown

| Stratum   | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate |
| :-------- | :-------------: | :------------------------: | :-----------------: | :---------------: |
| `book`    |        2        |           1.0000           |       100.0%        |       0.0%        |
| `other`   |        1        |           1.0000           |       100.0%        |       0.0%        |
| `digital` |        3        |           1.0000           |       100.0%        |       0.0%        |
| `lang=en` |        3        |           1.0000           |       100.0%        |       0.0%        |

## 3. Reliability & Calibration Table

| Confidence Decile | Documents ($n$) | Mean Confidence | Observed Exact Rate | Mean Boundary F1 | Error Count |
| :---------------- | :-------------: | :-------------: | :-----------------: | :--------------: | :---------: |
| `[0.0, 0.1)`      |        0        |      0.05       |        0.0%         |      0.0000      |      0      |
| `[0.1, 0.2)`      |        0        |      0.15       |        0.0%         |      0.0000      |      0      |
| `[0.2, 0.3)`      |        0        |      0.25       |        0.0%         |      0.0000      |      0      |
| `[0.3, 0.4)`      |        0        |      0.35       |        0.0%         |      0.0000      |      0      |
| `[0.4, 0.5)`      |        0        |      0.45       |        0.0%         |      0.0000      |      0      |
| `[0.5, 0.6)`      |        0        |      0.55       |        0.0%         |      0.0000      |      0      |
| `[0.6, 0.7)`      |        0        |      0.65       |        0.0%         |      0.0000      |      0      |
| `[0.7, 0.8)`      |        0        |      0.75       |        0.0%         |      0.0000      |      0      |
| `[0.8, 0.9)`      |        0        |      0.85       |        0.0%         |      0.0000      |      0      |
| `[0.9, 1.0)`      |        3        |      1.00       |       100.0%        |      1.0000      |      0      |

## 4. Failing Documents List

Zero failing documents in this evaluation run (100% document-exact).
