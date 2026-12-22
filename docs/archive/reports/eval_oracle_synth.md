# Chapter Extraction Evaluation Report: `oracle` on `synth` split

**Total Documents Evaluated ($n$):** 176

## 1. Primary Playbook Measures

| Measure                               |          Value          |               95% Interval               |     Sample Size ($n$)      |
| :------------------------------------ | :---------------------: | :--------------------------------------: | :------------------------: |
| **Silent-wrong rate**                 |        **0.00%**        | [0.00%, 2.14%] (Rule of 3: $\le 0.0170$) |  $n = 176$ auto-accepted   |
| **Auto-accept rate**                  |       **100.00%**       |            [97.86%, 100.00%]             |       $n = 176$ docs       |
| **Error-detection recall**            |         **n/a**         |                   n/a                    |  $n = 0$ boundary errors   |
| **no_structure-misroute rate**        |         **n/a**         |                   n/a                    | $n = 0$ no_structure docs  |
| **Boundary F1 at $t=0$ (with title)** |       **1.0000**        |             [1.0000, 1.0000]             | $n = 176$ docs (bootstrap) |
| Boundary F1 at $t=0$ (no title)       |         1.0000          |             [1.0000, 1.0000]             |       $n = 176$ docs       |
| Boundary F1 at $t=1$ (with title)     |         1.0000          |             [1.0000, 1.0000]             |       $n = 176$ docs       |
| Type accuracy (matched $t=0$)         |         100.00%         |                    —                     |  over matched boundaries   |
| Document-exact rate                   |         100.00%         |            [97.86%, 100.00%]             |       $n = 176$ docs       |
| p50 / p95 latency                     |     0.0 ms / 0.0 ms     |                    —                     |    born-digital & scans    |
| Average LLM calls / tokens            | 0.00 calls / 0.0 tokens |                    —                     |        per document        |

> [!NOTE]
> _Boundary metrics strictly exclude document opening (0, 0.0) and terminating (last page, 1.0) edges per SPEC §4.1 / §5._
> _Statistical property: Zero errors in $n = 176$ auto-accepted documents bounds the silent-wrong rate at approximately $3/n = 0.0170$ ($3/n$ rule)._

## 2. Strata Performance Breakdown

| Stratum    | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate |
| :--------- | :-------------: | :------------------------: | :-----------------: | :---------------: |
| `book`     |       136       |           1.0000           |       100.0%        |       0.0%        |
| `manual`   |       16        |           1.0000           |       100.0%        |       0.0%        |
| `paper`    |        8        |           1.0000           |       100.0%        |       0.0%        |
| `textbook` |       16        |           1.0000           |       100.0%        |       0.0%        |
| `digital`  |       176       |           1.0000           |       100.0%        |       0.0%        |
| `lang=en`  |       168       |           1.0000           |       100.0%        |       0.0%        |
| `lang=zh`  |        8        |           1.0000           |       100.0%        |       0.0%        |

## 2b. Synthetic Pattern Performance Breakdown

| Pattern                      | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Auto-Accept Rate | Silent-Wrong Rate |
| :--------------------------- | :-------------: | :------------------------: | :-----------------: | :--------------: | :---------------: |
| `drop_caps`                  |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `front_matter_mimic`         |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `list_of_figures`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `mid_page_chapter_start`     |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `multilingual_headings`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `no_bookmarks`               |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `no_structure`               |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `no_toc`                     |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `offset_page_numbers`        |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `opener_no_page_number`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `part_chapter_section`       |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `part_divider_page`          |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `per_chapter_numbering`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `restarting_chapter_numbers` |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `roman_numeral_front_matter` |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `running_headers`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `sunken_chapter_opener`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `toc_folio_mismatch`         |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `toc_with_offset`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `two_column`                 |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `unnumbered_chapters`        |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `wrong_bookmarks`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |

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
| `[0.9, 1.0)`      |       176       |      1.00       |       100.0%        |      1.0000      |      0      |

## 4. Failing Documents List

Zero failing documents in this evaluation run (100% document-exact).
