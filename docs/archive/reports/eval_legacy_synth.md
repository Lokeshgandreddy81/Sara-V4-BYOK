# Chapter Extraction Evaluation Report: `legacy` on `synth` split

**Total Documents Evaluated ($n$):** 176

## 1. Primary Playbook Measures

| Measure                               |          Value          |   95% Interval    |     Sample Size ($n$)      |
| :------------------------------------ | :---------------------: | :---------------: | :------------------------: |
| **Silent-wrong rate**                 |       **31.82%**        | [25.39%, 39.02%]  |  $n = 176$ auto-accepted   |
| **Auto-accept rate**                  |       **100.00%**       | [97.86%, 100.00%] |       $n = 176$ docs       |
| **Error-detection recall**            |        **0.00%**        |  [0.00%, 2.83%]   | $n = 132$ boundary errors  |
| **no_structure-misroute rate**        |         **n/a**         |        n/a        | $n = 0$ no_structure docs  |
| **Boundary F1 at $t=0$ (with title)** |       **0.9062**        | [0.8728, 0.9371]  | $n = 176$ docs (bootstrap) |
| Boundary F1 at $t=0$ (no title)       |         0.9233          | [0.8939, 0.9504]  |       $n = 176$ docs       |
| Boundary F1 at $t=1$ (with title)     |         0.9062          | [0.8728, 0.9371]  |       $n = 176$ docs       |
| Type accuracy (matched $t=0$)         |         100.00%         |         —         |  over matched boundaries   |
| Document-exact rate                   |         68.18%          | [60.98%, 74.61%]  |       $n = 176$ docs       |
| p50 / p95 latency                     |    10.8 ms / 15.8 ms    |         —         |    born-digital & scans    |
| Average LLM calls / tokens            | 0.00 calls / 0.0 tokens |         —         |        per document        |

> [!NOTE]
> _Boundary metrics strictly exclude document opening (0, 0.0) and terminating (last page, 1.0) edges per SPEC §4.1 / §5._

## 2. Strata Performance Breakdown

| Stratum    | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate |
| :--------- | :-------------: | :------------------------: | :-----------------: | :---------------: |
| `book`     |       136       |           0.9121           |        64.7%        |       35.3%       |
| `manual`   |       16        |           1.0000           |       100.0%        |       0.0%        |
| `paper`    |        8        |           0.0000           |        0.0%         |      100.0%       |
| `textbook` |       16        |           1.0000           |       100.0%        |       0.0%        |
| `digital`  |       176       |           0.9062           |        68.2%        |       31.8%       |
| `lang=en`  |       168       |           0.9019           |        66.7%        |       33.3%       |
| `lang=zh`  |        8        |           1.0000           |       100.0%        |       0.0%        |

## 2b. Synthetic Pattern Performance Breakdown

| Pattern                      | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Auto-Accept Rate | Silent-Wrong Rate |
| :--------------------------- | :-------------: | :------------------------: | :-----------------: | :--------------: | :---------------: |
| `drop_caps`                  |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `front_matter_mimic`         |        8        |           0.8889           |        0.0%         |      100.0%      |      100.0%       |
| `list_of_figures`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `mid_page_chapter_start`     |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `multilingual_headings`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `no_bookmarks`               |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `no_structure`               |        8        |           0.0000           |        0.0%         |      100.0%      |      100.0%       |
| `no_toc`                     |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `offset_page_numbers`        |        8        |           0.8974           |        0.0%         |      100.0%      |      100.0%       |
| `opener_no_page_number`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `part_chapter_section`       |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `part_divider_page`          |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `per_chapter_numbering`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `restarting_chapter_numbers` |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `roman_numeral_front_matter` |        8        |           0.8947           |        0.0%         |      100.0%      |      100.0%       |
| `running_headers`            |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `sunken_chapter_opener`      |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `toc_folio_mismatch`         |        8        |           0.8824           |        0.0%         |      100.0%      |      100.0%       |
| `toc_with_offset`            |        8        |           0.8667           |        0.0%         |      100.0%      |      100.0%       |
| `two_column`                 |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `unnumbered_chapters`        |        8        |           1.0000           |       100.0%        |      100.0%      |       0.0%        |
| `wrong_bookmarks`            |        8        |           0.0000           |        0.0%         |      100.0%      |      100.0%       |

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
| `[0.9, 1.0)`      |       176       |      0.95       |        68.2%        |      0.8825      |     56      |

## 4. Failing Documents List

- **`0e001cdaf1869f63...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`0f5c1896894b1a70...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`0f76dbae164ec883...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`159413ce7d4a2032...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 4 gold boundary(s); Extra 3 predicted boundary(s); Title mismatch on page-matched boundary
- **`15f79d9d66807964...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`16b1525f401228fe...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`18db6fa26bd236b8...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`1e517589fcd04a63...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 4 gold boundary(s); Extra 3 predicted boundary(s); Title mismatch on page-matched boundary
- **`291111bcc77193b6...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 3 predicted boundary(s)
- **`2e2f9f286be06e28...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 7 predicted boundary(s)
- **`3309eb2fa356ccb4...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`34920af9312ed81b...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`34ee1958b8bd80d0...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`3aea321d25e074d1...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`432c57c3141ffbbd...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 5 gold boundary(s); Extra 4 predicted boundary(s)
- **`4357cf123098931f...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`470f55d230bcc922...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`4fe7610c6443cb32...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`548135feb645f20c...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 4 predicted boundary(s)
- **`55e12dd0eb753272...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`647c8cd1128188a0...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`64d2fda2980d43ec...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`68cbf243f10db1e4...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 4 predicted boundary(s)
- **`769e14f8482c0814...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`7804e949d59975c3...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`79e1cd4478072395...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`7e7c6ca44ec30cce...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`7f81825868c6ed69...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`8107f9341d470041...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`891fc28ce6e0402b...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`965790efeaca2616...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`99a0e42d98b2ff30...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`9a42ffd63798545b...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`9d10ca4945749668...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 4 gold boundary(s); Extra 3 predicted boundary(s)
- **`9f57e6a16169d459...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`b2ba8752dfd5e386...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`b5abce359279357d...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 5 gold boundary(s); Extra 4 predicted boundary(s)
- **`b7b5622f049fa487...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`b987f1a73df8baff...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`b9aca75403dd590d...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 4 predicted boundary(s)
- **`bd07b53b01593e43...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`c0c34ec1f91b252e...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`d04cfd016f180041...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`d33c031c7f7e92a8...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`da1d46462c3e1860...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 4 gold boundary(s); Extra 3 predicted boundary(s)
- **`dabc68531c613fd6...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`db2af9f5f9ca6994...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 5 gold boundary(s); Extra 4 predicted boundary(s); Title mismatch on page-matched boundary
- **`deb0345b68dc14b4...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 3 predicted boundary(s)
- **`e6dbbbca01fb0e7d...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`edf38105842bc90a...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 3 predicted boundary(s)
- **`ee4addb1782d0f4c...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`ef49fd28a1508a0d...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`f161af7fa18ea0ff...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 3 gold boundary(s); Extra 2 predicted boundary(s); Title mismatch on page-matched boundary
- **`f53173ec712488da...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
- **`f79b514413e3a197...`** (`paper`, status=`auto_accepted`, conf=0.95): Extra 4 predicted boundary(s)
- **`fd3d825f685d34d4...`** (`book`, status=`auto_accepted`, conf=0.95): Extra 1 predicted boundary(s)
