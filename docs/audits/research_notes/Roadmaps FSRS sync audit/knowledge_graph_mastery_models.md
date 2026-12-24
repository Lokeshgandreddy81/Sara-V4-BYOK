# Knowledge-Graph Mastery Models in Shipped Adaptive-Learning Products (research notes, 2026-12-24)

Scope: how Math Academy, ALEKS (KST), Khan Academy, and Duolingo model mastery, decay, and review across a prerequisite graph or skill tree; how they surface decay in the UI; and documented failure modes and reversals. Written to inform an adversarial audit of a plan to put FSRS-derived mastery and "due for review" badges on learning-roadmap nodes (about 95 catalog roadmaps, about 400 users, FSRS-6 flashcards, a 2–3 question LLM readiness diagnostic).

Source-quality note: the Khan Academy help-center pages returned HTTP 403 to direct fetch, so Khan facts come from search-result excerpts of the cited help articles and community posts. The Math Academy book PDF (`the-math-academy-way.pdf`) was too large to fetch (>10 MB), so Math Academy facts come from Skycak's blog and mathacademy.com pages. Two ALEKS PDFs and the Settles & Meeder ACL 2016 paper were read in full.

---

## Q1. Math Academy: FIRe, encompassings, penalty propagation, diagnostic, review surfacing

### Takeaway

Math Academy does not give review credit along the prerequisite graph. It keeps a separate, expert-authored **encompassing graph** with fractional weights. A passed review on an advanced topic sends weighted implicit credit **down** to the topics it encompasses. A failed review on a simple topic sends a penalty **up** to the topics that encompass it. Topics where the learner is slow (speed < 1) refuse implicit credit altogether. The diagnostic credits whole prerequisite sets from few answers, but marks narrow pass-outs as "conditionally completed" so they can be revoked later.

### Cited Findings

- **Two separate graphs.** FIRe uses an "encompassing graph" linking advanced topics to the simpler topics they actually practice. It is separate from the prerequisite graph and built by a domain expert. Encompassed topics are usually prerequisites, but prerequisites are often not fully encompassed. Skycak warns that prerequisites are not necessarily _activated_, so treating prerequisite edges as encompassings produces incorrect credit. — [Skycak, "Hierarchical Spaced Repetition (HSRS): Spaced Repetition Compression and FIRe" (orig. 2023-10-05)](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Fractional weights.** A partial encompassing carries a weight, the fraction of the simpler topic practiced inside the advanced topic. It is loosely the probability that a random advanced problem exercises a random simpler problem. Weights are set by hand only where they are nontrivial, can't be inferred through repetition flow, and the topics are close in the prerequisite graph. All other weights are 0. A weight can be 0 even for a true prerequisite when only conceptual familiarity, not mastery, is needed. No numeric weights are published, and the implementation is proprietary. — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Credit flows down, multi-hop.** A passed review on an advanced topic gives implicit repetitions to encompassed topics, scaled by weight, continuing through second- and third-order encompassings. Full encompassings form a "trunk" where credit passes without loss, and partial ones make it fade along branches ("credit travels downwards through the knowledge graph like lightning bolts"). — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Penalties flow up.** A failed review on a simpler topic penalizes the advanced topics that encompass it. The reasoning: if you can't add a one-digit number to a two-digit number, you can't multiply a two-digit number by a one-digit number ("penalties travel upwards through the knowledge graph like growing trees"). — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Update rule, structure only.** `repNum ← max(0, repNum + speed · decay^failed · rawDelta)` and `memory ← max(0, memory + rawDelta) · 0.5^(days/interval)`. A review is due when `memory` is low enough. `rawDelta` is discounted for early reviews. `decay` starts at 1 and grows as a review becomes more overdue, which models severe forgetting such as the summer slide. — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Per-student, per-topic speed gate.** Each student–topic pair has a learning speed (ability ÷ difficulty) that scales credit: 2× speed means one review counts as 2 repetitions. **If speed < 1, the topic discards all incoming implicit credit and requires explicit reviews.** — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/); also [Math Academy, How Our AI Works](https://www.mathacademy.com/how-our-ai-works) ("Explicit review for hard topics")
- **Repetition compression and "no waiting."** The scheduler picks tasks whose implicit repetitions knock out several due reviews at once. In one example, a single 2-digit×1-digit review clears three due multiplication reviews. If a review is due and can't be knocked out implicitly, it becomes an explicit review now: "the system won't wait for an implicit opportunity." — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Review load numbers.** About 300 topics in AP Calc BC, about 20 min/topic. Lessons have about 10 questions and reviews about 3–5. Without compression, 3 new topics/day with 4-question reviews would reach about 60 review questions/day within weeks. — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Review surfacing.** Due reviews are bundled into compressed tasks. New lessons are chosen to also knock out due reviews. Practice is interleaved. Quizzes draw randomly from learned topics and target about 80% average, and missed questions trigger immediate remedial review. — [Math Academy, How Our AI Works](https://www.mathacademy.com/how-our-ai-works)
- **Diagnostic design.** The diagnostic is adaptive and course-specific, and also probes lower-grade foundations. It would otherwise need to cover 500–1,000 topics (a few hundred course topics plus about 2× that in possible missing foundations). It cuts questions "by an order of magnitude" versus testing each topic. A correct answer is positive evidence for the topic _and its prerequisites_. An incorrect answer is negative evidence for the topic _and its postrequisites_. The goal is to find the knowledge frontier. **Narrow pass-outs are marked "conditionally completed," and the system adjusts if the student struggles.** — [Math Academy, How Our AI Works](https://www.mathacademy.com/how-our-ai-works)
- **Diagnostic length.** It takes about 30–45 minutes and need not be done in one sitting. — [Math Academy FAQ / How It Works](https://www.mathacademy.com/faq) (search excerpt)
- **UI.** Learned topics are shaded, with darker shading for more successful practice. — [Math Academy How It Works](https://mathacademy.com/how-it-works) (search excerpt; not verified by direct fetch)

### Inferences

- The closest shipped analog to "FSRS on roadmap nodes" needs (a) an edge type distinct from "prerequisite" that says _how much_ of the node is exercised, and (b) per-learner gating so implicit credit can't mask a weak topic. A roadmap that only has prerequisite edges has no principled basis for propagating flashcard review credit between nodes. Skycak says outright that doing so produces incorrect credit.
- Math Academy's diagnostic credit is provisional ("conditionally completed") and revocable on struggle. A 2–3 question LLM diagnostic that marks prerequisites "known" without a revocation path is the weaker version of this design.
- Math Academy hides scheduling inside a single "next task" queue rather than asking learners to triage many due badges. It never asks learners to pick reviews off a map.

### Gaps

- No public numeric weights, interval schedule, "memory" due threshold, or diagnostic question count (only "order of magnitude fewer" and 30–45 minutes). The implementation is proprietary.
- I could not confirm from a primary source whether the student-facing knowledge-graph view shows per-topic "due for review" markers. The search excerpt mentions only shading by practice success.
- I found no published Math Academy A/B data on whether showing decay in the UI helps or hurts engagement.

---

## Q2. ALEKS / Knowledge Space Theory: inferring the state, retention, criticisms

### Takeaway

ALEKS infers a full knowledge state, a set closed under the prerequisite structure, from an adaptive assessment of **about 15–29 questions** (Initial Knowledge Check capped at **25, down from 30**). It handles retention with periodic **Progress Knowledge Checks** that can _remove_ topics from the student's "pie." ALEKS's own research found that topics at the frontier (the inner fringe) decay fastest. The vendor acknowledges that students get frustrated when they lose pie progress.

### Cited Findings

- **KST basics.** A knowledge state is a set of items a student could know while not knowing anything outside it. An item is in the **inner fringe** if removing it leaves another valid state. Intuitively, these are the "high points" that no other known item depends on. — [Matayoshi et al., "Forgetting curves and testing effect in an adaptive learning and assessment system," EDM 2018 (McGraw-Hill/ALEKS)](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Fringe theorem and outer fringe.** Each state in a learning space is characterized by its inner and outer fringes. The outer fringe is what the student is "ready to learn." — [ALEKS: A Practical Perspective on KST (McGraw-Hill)](https://www.mheducation.com/content/dam/mhe/research/prek-12/essa-tier-4/aleks-practical-perspective-knowledge-space-theory.pdf) (search excerpt); [ALEKS: Assessing the learning space](https://www.mheducation.com/content/dam/mhe/research/prek-12/essa-tier-4/aleks-assessing-learning-space.pdf) (search excerpt)
- **Assessment length and mechanics.** "Each ALEKS assessment has about 15 to 29 questions." Each item is chosen to be _maximally informative_, so the assessment adapts to the student's level rather than getting easier or harder. Students can answer "I don't know." One extra uniformly random item per assessment is asked for data collection and does not affect the evaluation. — [Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Assessment fatigue is measurable.** Across **6,132,681** initial assessments, success on the random extra problem stayed flat by question position, but the "I don't know" rate rose steadily. Students in the middle of the range (5th–6th decile) were most affected. — [Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Shorter checks.** The Initial Knowledge Check now has a maximum of **25 questions instead of 30**. Progress tests focus on the problem types a neural model predicts students are most likely to forget, with a strategic delay before revisiting. The vendor reports students "learning 9% more on average" and less "assessment fatigue." (Vendor marketing summary of Matayoshi, Cosyn & Uzun; document metadata ~2021–2025.) — [ALEKS Innovations: Shorter, Smarter Knowledge Checks](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf)
- **Frontier items decay fastest.** "Content on the 'edge' of a student's current knowledge decays at a faster rate than content that is 'deeper'." — [ALEKS Innovations PDF](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf). In the EDM 2018 data (286,345 progress assessments), success on inner-fringe items fell most over the first few days after learning and flattened between 1 and 2 weeks. Randomly chosen learned items (72,045 assessments) dropped less because later material had reinforced them. Fitted retention `R(t)=a+(1−a)·b·(1+t)^−β` gave a=0.55, b=0.56, β=0.59 for fringe items and a=0.64, b=0.42, β=0.58 for random items. — [Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Retention mechanism.** Progress Knowledge Checks run automatically after a set amount of learning and mainly check retention of recently learned material. — [What are Knowledge Checks (McGraw-Hill support)](https://www.mheducation.com/content/mheducation/us/en/support/aleks-support-center/knowledge/what-are-knowledge-checks) (search excerpt). The Initial Knowledge Check can't be skipped unless progress carries over from a prior year. — [What is a Knowledge Check (McGraw-Hill)](https://www.mheducation.com/content/mheducation/us/en/prek-12/support/knowledge/what-is-a-knowledge-check) (search excerpt)
- **Topics are removed from the pie, and students dislike it.** McGraw-Hill's instructor guide says students may lose topics on a Progress Knowledge Check and must re-practice them ("This is not a penalty – it's an opportunity!!"). Knowledge Check results can reduce the Mastered/Learned counts. The guide concedes that some students "will get frustrated as they see them as a barrier to completing other course work." — [How to talk to your students about Knowledge Checks (McGraw-Hill PDF)](https://www.mheducation.com/unitas/highered/support/alekshowtotalktoyourstudentaboutknowledgechecks.pdf) (search excerpt)
- **Instructors removing topics can remove needed prerequisites.** McGraw-Hill warns that removing topics "may remove prerequisites that students need to be successful." — [What happens to the ALEKS Pie if topics are removed](https://www.mheducation.com/support/aleks-support-center/knowledge/what-happens-to-the-aleks-pie-if-topics-are-removed-from-my-course.html) (search excerpt)
- **Learned vs. mastered.** ALEKS distinguishes "learned" (practiced in learning mode) from "mastered" (confirmed on a Knowledge Check). — [ALEKS FAQ: difference between mastered and learned topics](https://www.mheducation.com/support/aleks-support-center/knowledge/aleks-what-is-the-difference-between-mastered-and-learned-topics.html) (title only; content not fetched)

### Inferences

- Even KST's purpose-built assessment uses **about 15–29 adaptive items** (capped at 25) to place a student over a few hundred items, and its own data show fatigue setting in within that length. A 2–3 question LLM diagnostic is roughly an order of magnitude below the shipped floor for marking prerequisite sets "known." The only credible use is provisional or conditional credit, as with Math Academy.
- ALEKS's finding that the frontier decays fastest means "due" badges would cluster on the most recently completed roadmap nodes. That is exactly where a learner looks for progress, so a red or decayed indicator there reads as regression.
- ALEKS distinguishes "learned" from "mastered" and lets retention checks _revoke_ progress. This is a defensible model, but the vendor's own documentation shows it generates frustration. Visible progress loss costs motivation.

### Gaps

- I did not fetch the original Falmagne/Doignon texts. The fringe and assessment descriptions come from ALEKS papers and support pages.
- No public numbers on what fraction of topics students typically lose per Progress Knowledge Check.
- No independent (non-vendor) replication of the "9% more learning" claim.

---

## Q3. Khan Academy mastery system: levels, multi-skill credit, decay, reversals

### Takeaway

Khan uses four per-skill levels: **Attempted → Familiar → Proficient → Mastered**. Levels move **up or down based on performance** on exercises, quizzes, unit tests, and course challenges. Decay is performance-triggered, not time-triggered. Unit tests and course challenges credit many skills at once. Khan's dedicated spaced-review mechanic (**Mastery Challenges**, 6 questions over 3 skills) and older spaced-repetition features were dropped in redesigns, and users have asked for their return. The 2025–26 "Khan Academy Reimagined" experience drops the Course Mastery view in favor of per-unit skill counts at Proficient or higher.

### Cited Findings

- **Current levels.** As learners complete exercises, quizzes, unit tests, and challenges, skills progress through four levels (Attempted, Familiar, Proficient, Mastered). "Your skill level can move up or down based on your performance as you continue practicing." — [How do Khan Academy's Mastery levels work?](https://support.khanacademy.org/hc/tr/articles/5548760867853) (search excerpt; en-us page 403)
- **Mastery %.** Mastery percentage is the share of skills at Proficient or Mastered. Not started, Attempted, and Familiar don't count. — [How is my mastery percentage calculated?](https://support.khanacademy.org/hc/en-us/articles/48411237993357-How-is-my-mastery-percentage-calculated) (search excerpt); see also [Update: How mastery percentage is calculated](https://support.khanacademy.org/hc/en-us/articles/48431088309645-Update-How-mastery-percentage-is-calculated-on-Khan-Academy) (title only)
- **Reimagined experience.** Progress is measured by the number of skills reaching Proficient or higher within each Unit Mission, and Course Mastery is not shown. — [Why don't I see Course Mastery in the reimagined Khan Academy experience?](https://support.khanacademy.org/hc/en-us/articles/47216131257997-Why-don-t-I-see-Course-Mastery-in-the-reimagined-Khan-Academy-experience) (search excerpt; launch date not confirmed); [Where can I view my skill progress in Khan Academy Reimagined](https://support.khanacademy.org/hc/articles/47078681852045-Where-can-I-view-my-skill-progress-in-Khan-Academy-Reimagined) (search excerpt)
- **Superseded, 2018 points model.** Each skill was worth 100 mastery points: Familiar 50, Proficient 80, Mastered 100. Familiar came from ≥70% on practice or a correct answer on a quiz or unit test. — [Update (May 2018): New Unit Mastery [beta]](https://support.khanacademy.org/hc/es/community/posts/115001845151/comments/115001099151) (search excerpt)
- **Superseded, 2018 multi-skill credit and demotion.** Reaching Mastered required starting at Proficient and answering all of that skill's questions correctly on a Unit Test or Course Challenge. From Mastered, 70–99% on an exercise dropped the skill to Proficient and <70% dropped it to Familiar. A Familiar skill scoring <70% dropped to Attempted. The separate 20% course-challenge component was removed so learners could reach 100% through unit mastery alone. — [Update: Mastery Mechanics Changes September 2018](https://support.khanacademy.org/hc/de/community/posts/360023249611/comments/360003245051) (search excerpt)
- **Mastery Challenges (spaced review).** "Mastery Challenges always consist of 6 questions that review 3 skills." Khan's rationale was that spiraling skills over time "is a key component to minimizing student learning loss and improving knowledge retention." — [What are Mastery Challenges in course mastery?](https://support.khanacademy.org/hc/en-us/articles/360037127892) (search excerpt)
- **Removal and backlash (user-reported).** Community posts ask Khan to "bring back comprehensive spaced repetition" and to keep the spaced-repetition features of the old Missions. A teacher noted that removing mastery challenges in Reimagined disrupts review-based routines. — [Please bring back comprehensive spaced repetition](https://support.khanacademy.org/hc/hy/community/posts/360077091931/comments/360014535432); [Retain some of the very useful features of Missions](https://support.khanacademy.org/hc/hy/community/posts/360056745372/comments/360009181292); [Implementing Customizable Site-Wide Spaced Repetition](https://support.khanacademy.org/hc/hy/community/posts/39811850715021/comments/39864110417165) (search excerpts; user commentary, not official)

### Inferences

- Khan keeps a skill's level stable until new evidence arrives. Demotion requires a poor result, not elapsed time. This avoids the "everything decays while I'm away" problem, but it means levels overstate retention for skills not recently tested.
- Khan's repeated simplification (Missions → Course/Unit Mastery → Reimagined unit-level counts) points toward fewer, coarser progress signals. That is the opposite of adding per-node decay badges. This is an inference from the sequence of changes; I found no Khan statement of intent.

### Gaps

- Could not fetch Khan's en-us help pages (HTTP 403), so the current exact promotion/demotion thresholds are unconfirmed. The 2018 thresholds are historical.
- No official date or rationale for removing Mastery Challenges or spaced-repetition features. Evidence is user-reported only.
- No official launch date for "Khan Academy Reimagined" found.

---

## Q4. Duolingo: HLR, strength meters, cracked skills, the 2022 path redesign

### Takeaway

Duolingo has shown per-skill decay on a tree for about 10 years in three forms: Leitner strength bars (2012), HLR-driven strength meters (2016), and cracked Level-5 skills (circa 2020–2022). It then removed visible decay entirely in the **Nov 1, 2022** linear-path redesign and folded review into the path. The HLR paper documents three failure modes of visible decay: practice done "just to keep the tree gold," practice that doesn't target real weaknesses, and complaints about skills decaying "rapidly, regardless of how often they practiced."

### Cited Findings

- **Strength meters (2016).** Meters under each skill show the average probability of recalling a random target word in that skill. "At four bars, the skill is 'golden'… At fewer bars, the skill has grown stale and may need practice… strength meters continuously update and decay until the student practices." — [Settles & Meeder, "A Trainable Spaced Repetition Model for Language Learning," ACL 2016, §2.2](https://aclanthology.org/P16-1174.pdf)
- **Why HLR was built.** Duolingo first used a Leitner variant. HLR "was motivated by… student complaints that the Leitner-based skill meters did not adequately reflect what they had learned." — [Settles & Meeder 2016, §3.2](https://aclanthology.org/P16-1174.pdf)
- **Model and accuracy.** `p = 2^(−Δ/h)`, `ĥ = 2^(Θ·x)`. On 12.9M traces, HLR MAE was 0.128 versus 0.235 for Leitner (≥45% reduction). AUC was 0.538 versus 0.542 for Leitner, and Leitner actually ranked slightly better. Half-life is bounded to [15 min, 9 months]. — [Settles & Meeder 2016, Table 2, App. A.3](https://aclanthology.org/P16-1174.pdf)
- **Experiment I (HLR vs. Leitner, 6 weeks, ~1M students).** Any-activity retention +0.3%, lesson +0.3%, practice **−7.3%** (significant). "Many students claimed that they would practice instead of learning new material 'just to keep the tree gold,' but that practice sessions did not review what they thought they needed most." Duolingo read the drop in practice as a _positive_ (less meter-chasing) and shipped HLR. — [Settles & Meeder 2016, §4.3, Table 4](https://aclanthology.org/P16-1174.pdf)
- **Experiment II (HLR−lex vs. HLR, 2 weeks, 3.3M students).** "Active students pointed out that particular words or skills would decay rapidly, regardless of how often they practiced." This was traced to overfit per-word difficulty weights. Removing them raised retention for any activity by **+12.0%**, lessons by +1.7%, and practice by +9.5%. "Vocal students… who previously complained about rapid decay… were also positive about the change." — [Settles & Meeder 2016, §4.4, Table 4](https://aclanthology.org/P16-1174.pdf)
- **Meters as engagement levers.** The +12% headline figure ("improve Duolingo daily student engagement by 12%") comes from Experiment II, i.e., from making decay _less aggressive and less noisy_, not from adding decay. — [Settles & Meeder 2016, abstract](https://aclanthology.org/P16-1174.pdf)
- **Crowns (April 2018).** Crown Levels let learners choose between deeper levels of a skill and moving on to new skills. — [TechCrunch, 2018-04-09](https://techcrunch.com/2018/04/09/duolingo-adds-new-language-exercises-and-revamps-its-leveling-system) (search excerpt; I did not confirm whether strength bars were removed at this time)
- **Cracked skills.** When the spaced-repetition algorithm deems it time to review, a skill turns "from Level 5 gilded to a Level 5 cracked skill. The crack will not reduce the number of crowns earned, but rather signals to the learner that it's time to review." — [Duolingo blog, "How we learn how you learn"](https://blog.duolingo.com/how-we-learn-how-you-learn) (search excerpt; publication date not confirmed)
- **Removal (Nov 1, 2022).** The new path launched for all learners on Nov 1, 2022. "Practice is built into your path (so you won't have to worry about jumping around or going back to 'cracked' skills)." The path mixes new and review lessons using spaced repetition, and the stated rationale is that learners often weren't sure they were using Duolingo the "correct" way. Legendary status moved to whole units, granted where previously-Legendary skills made up >50% of a unit. — [Duolingo blog, New home screen design](https://blog.duolingo.com/new-duolingo-home-screen-design/)
- **User reaction.** A change.org petition sought to reverse the path ("extremely rigid and confusing"). — [change.org, Reverse Duolingo's path update](https://www.change.org/p/reverse-duolingo-s-path-update). Press reported scrambled progress for some users. — [Korben](https://korben.info/en/duolingo-overhauled-courses-alienated-users.html) (search excerpt). Another account of reaction: [NBC News interview with Luis von Ahn](https://www.nbcnews.com/tech/tech-news/duolingos-update-redesign-luis-von-ahn-interview-rcna44655) (not fetched).

### Inferences

- Duolingo's own data say visible decay meters create **meter-chasing**: practice to restore the badge rather than to target weakness. When the decay model was noisy, they also produced **distrust and frustration** ("decays regardless of how often I practice"). FSRS-6 card-level stability aggregated to a roadmap node has the same exposure. A node containing a few lapsing hard cards may look "due" constantly.
- Duolingo's last tree-era design showed decay only on **fully completed (Level 5) skills**, and the crack did not remove earned crowns. Visible decay was decoupled from earned progress. Duolingo then removed it entirely in favor of a single forward queue. This points the same way as Math Academy (hidden scheduling, one next-task queue) and Khan (coarser progress signals).
- The 2022 backlash was about loss of _choice and structure_ (the tree to a rigid path) and scrambled progress, not about losing cracks. Removing decay badges was not the controversial part.

### Gaps

- No primary Duolingo source quantifying the engagement effect of cracked skills specifically, or of their removal.
- Exact introduction date of cracked skills is unconfirmed. A circa-2020 date is inferred from secondary mentions, not verified.

---

## Q5. Cross-cutting: do decay or "needs review" indicators on a map help or hurt? How many diagnostic questions are credible?

### Takeaway

I found no shipped product or primary study showing that per-node decay badges on a map improve learning or retention. All four leaders moved toward hiding the schedule behind a single next-task queue (Math Academy, Duolingo 2022) or coarsening progress signals (Khan). The documented harms are meter-chasing, distrust from noisy decay, frustration at visible progress loss, and assessment fatigue. Shipped diagnostics that credit prerequisite sets use roughly 15–30 adaptive items or 30–45 minutes, and still mark the credit as provisional.

### Cited Findings

- **Meter-chasing:** practice "just to keep the tree gold." — [Settles & Meeder 2016 §4.3](https://aclanthology.org/P16-1174.pdf)
- **Noisy decay erodes trust:** "skills would decay rapidly, regardless of how often they practiced." Fixing it was worth +12% daily retention. — [Settles & Meeder 2016 §4.4](https://aclanthology.org/P16-1174.pdf)
- **Visible progress loss frustrates.** ALEKS concedes students get frustrated losing topics on Knowledge Checks. — [McGraw-Hill instructor guide](https://www.mheducation.com/unitas/highered/support/alekshowtotalktoyourstudentaboutknowledgechecks.pdf) (search excerpt)
- **Decay concentrates at the frontier.** Badges will cluster on recently completed nodes. — [ALEKS Innovations](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf); [Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Review volume explodes without compression.** About 60 review questions/day within weeks at 3 topics/day. — [Skycak HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)
- **Integration over badges.** Duolingo: "Practice is built into your path." — [Duolingo blog 2022](https://blog.duolingo.com/new-duolingo-home-screen-design/). Math Academy: new lessons chosen to knock out due reviews. — [How Our AI Works](https://www.mathacademy.com/how-our-ai-works)
- **Diagnostic length benchmarks:**
  - ALEKS: 15–29 items, Initial Knowledge Check max 25 (was 30). — [EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf); [ALEKS Innovations](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf)
  - Math Academy: 30–45 min, with provisional "conditionally completed" credit. — [FAQ](https://www.mathacademy.com/faq); [How Our AI Works](https://www.mathacademy.com/how-our-ai-works)
  - Assessment fatigue rises with length, so there is a real tradeoff. — [EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)
- **Users do value spaced review when it is removed.** Khan users asked for spaced repetition back after redesigns. — [Khan community](https://support.khanacademy.org/hc/hy/community/posts/360077091931/comments/360014535432). Demand for _review_ is real. The open question is how it is surfaced.

### Inferences (for the Sara roadmap and FSRS plan)

- **Propagation risk.** Mapping FSRS card retrievability onto roadmap nodes and inheriting status along prerequisite edges is the specific error Skycak warns against: prerequisites are not encompassings. Without hand-authored encompassing weights, which is infeasible across about 95 catalog roadmaps, the safe design is **no cross-node credit propagation**. Each node's status comes only from cards linked to it.
- **"Everything is red" risk.** FSRS targets about 90% retention per card. A node holding many cards will almost always have _some_ card due, so a "due" badge defined as "any card due" will be near-permanently lit on active nodes. ALEKS data say it will concentrate on the newest nodes. Duolingo's history suggests this drives badge-chasing and distrust. Mitigations seen in shipped products: show decay only on completed nodes and never subtract earned completion (Duolingo cracks), and route review through one queue instead of per-node badges (Math Academy, Duolingo path).
- **Diagnostic credibility.** A 2–3 question diagnostic is about 10× smaller than ALEKS's 15–25 items. Its credit should be provisional (Math Academy's "conditionally completed") and should not seed FSRS state or "mastered" status for prerequisite nodes. Treat it as routing evidence only.
- **Scale.** At about 400 users there is no data to fit propagation weights or validate a node-level decay model, as HLR's lexeme weights overfit even on millions of traces. That argues for the simplest, per-node, non-propagating signal, or none at all.

### Gaps

- I found no controlled study (academic or industry) isolating the effect of per-node decay indicators on a map/tree on retention or anxiety. The evidence is product reversals plus the two Duolingo experiments, which varied the decay _model_, not badge presence.
- I found no public data on Duolingo's engagement change from removing cracked skills specifically.
- I found no source giving a minimum question count for a credible prerequisite diagnostic outside ALEKS and Math Academy practice. The benchmarks above are shipped practice, not psychometric minima.
