# AGENTS.md — Autonomous Execution & Multi-Agent Operating Guidelines

These are mandatory operating guidelines and architectural moats for all agents, automations, and pair-programming tasks in this repository. Every agent must adhere to these principles 100%.

---

## The 4 Core Moats

### 1. Task Decomposition (One Small Atomic Piece at a Time)

- **Never perform monolithic multi-part changes.**
- Every high-level goal must first be deconstructed into granular, self-contained subtasks.
- Complete and verify **one small atomic piece at a time** before advancing to the next.
- Small increments guarantee pinpoint accuracy, trivial rollbacks, and zero regression drift.

### 2. Single-Agent Single-Responsibility

- Each decomposed subtask must be executed by a single, focused subagent with an explicit, singular objective.
- The subagent has sole ownership of that scoped piece: reading relevant files, making the targeted change, and verifying its correctness.
- Prevent scope creep: a subagent working on component A must never touch component B.

### 3. Multi-Context Sharing & Transparent Synthesis

- The orchestrator (lead agent) coordinates context sharing across subagents.
- Context shared between agents must be concise, structured, and factual (exact file paths, type definitions, test failures, design metrics).
- Subagents communicate findings and completions back to the orchestrator, which reconciles and maintains the holistic system view.

### 4. Parallel Execution & Isolated Concurrency

- When subtasks are mutually independent (e.g. updating independent components, running simultaneous tests, research vs. implementation), launch dedicated subagents to execute in parallel.
- Dependent tasks must execute sequentially with verification gates in between.

---

## Mandatory Execution & Verification Workflow

Full protocols, escalation rules, Sara update guidelines, and copy-ready templates live in [docs/multi-agent-workflow.md](docs/multi-agent-workflow.md).

1. **Plan & Decompose:**
   - Break incoming requests into atomic tasks (`T1`, `T2`, ...) in `specs/<feature>/README.md` with one owner, explicit allowed write scope, dependencies, constraints, and Definition of Done.
   - Run independent, disjoint-scope tasks in parallel (using isolated subagents or git worktrees); keep dependent or shared-hotspot tasks sequential with verification gates in between.

2. **Delegate & Coordinate:**
   - Assign each subtask with the Task Assignment template in [docs/multi-agent-workflow.md](docs/multi-agent-workflow.md).
   - Record architecture and scope decisions in `specs/<feature>/choices.md`. Never edit outside the assigned write scope; raise a Blocker immediately if an assumption breaks or cross-scope work is needed.

3. **Review & Aggregate:**
   - Review each worker's handoff against the task Definition of Done, invariants, and domain standards (including the repository design system—editorial serif headings, `rounded-full` pill badges, `tabular-nums`, clean borders—whenever frontend UI files change).

4. **Quality Gate Verification:**
   - Run from the repository root so `@charan-interiors/contracts` builds before downstream typechecks:
     - `npm run typecheck` (must report 0 errors)
     - `npm test` (must pass 100% of tests)
     - `npm run build` (must build cleanly)
   - Run applicable CI gates from [.github/workflows/ci.yml](.github/workflows/ci.yml) (`npm run format:check`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, `npm run audit:secrets`, Playwright, or Python `unittest`/`ruff`) before integration.

5. **Updates to Sara (Stakeholder):**
   - Only the Coordinator sends updates to Sara (at kickoff, meaningful progress, blockers/plan changes, verification, and completion).
   - Always record decisions, status, and verification evidence in the shared spec/PR first, and link to that record in the update to Sara. Do not confuse Sara (Stakeholder) with the Sara product or `sara-executive-orchestrator`.

---

## Related Documentation

- [Multi-Agent Workflow & Templates (docs/multi-agent-workflow.md)](docs/multi-agent-workflow.md)
- [Executive Orchestrator Operating Charter (ORCHESTRATOR.md)](ORCHESTRATOR.md)
- [Production Deployment Guide (DEPLOY.md)](DEPLOY.md)
- [Repository Overview & Architecture (README.md)](README.md)
- [Autonomous Concurrency & Sync Engine (scripts/autonomous-sync.mjs)](scripts/autonomous-sync.mjs)

---

## Rule 11 — Verification & Bounded Rework (added Phase 1, 2026-11-22)

11. **Rework:** An independent Verifier evaluates completed work against the Definition of Done and invariants, classifying findings as **BLOCKING** (breaks DoD, fails required gates, violates invariants/security, or regresses behavior) vs. **NON-BLOCKING** (style or follow-up polish). After a Verifier `FAIL`, fix **only BLOCKING defects**, in **at most 2 rework rounds**. Do not add new rules or invariants during rework. Log all non-blocking findings under `Known Issues` in `specs/<feature>/README.md`. If Round 2 still fails, stop rework and escalate to the Coordinator (and Sara if scope or timeline is affected).

---

## Rule 12 — Brutal Audit Gate: Evidence Before Action (added 2026-12-20)

12. **No Brutal Audit, No Code:** Sara does not ship vibe-driven features, speculative rewrites, or Not-Invented-Here subsystems. Every non-trivial improvement, architectural change, or new capability must survive an adversarial, web-grounded Deep Research audit against real shipped SOTA products and primary engineering sources **before** implementation begins.

- **Audit-Gated (Mandatory Deep Research + Triage before any code):**
  - Any new user-facing feature, agent capability, workflow, or subsystem.
  - Any architectural, database/schema, infra, deployment, streaming, or state-management change.
  - Any security, auth, encryption, sandbox, or MCP/connector protocol change.
  - Any new external dependency, provider/SDK adoption, or major UX/layout redesign.
  - Any "improve / upgrade / modernize X" initiative.
- **Fast Path (Explicitly Exempt — do not stall or fabricate audits):**
  - Confirmed bug fixes, regressions, and production security hotfixes.
  - Test additions, lint/typecheck fixes, copy/theme polish, and scoped refactors strictly inside an existing approved pattern.
  - Atomic subtasks (`T1`, `T2`, ...) already governed by an approved epic/wave audit.
- **Mandatory Artifact & Anti-Bloat Triage:**
  - Save the raw brutal audit report under `docs/audits/YYYY-MM-DD-<topic>.md` (or `specs/<feature>/audit.md`), citing real shipped competitors, primary docs/RFCs, and concrete failure modes.
  - **Never blindly implement Deep Research recommendations.** Before planning tasks, triage every finding in `specs/<feature>/choices.md` into one of three verdicts backed by external SOTA **and/or** internal proof (prod logs, evals, latency/cost data, or user feedback):
    - **`ACT NOW (P0/P1)`** — Closes a real security hole, correctness/scaling cliff, or high-impact product gap at Sara's current stage.
    - **`SCALE-GATED (DEFER)`** — Valid pattern, explicitly parked behind a measurable trigger (e.g., `>2,000 active users` or multi-replica deployment).
    - **`REJECT / KILL`** — Enterprise hype or feature sprawl that adds maintenance burden without moving reliability or retention.
- **Enforcement (Hard Stop):**
  - Every audit-gated spec (`specs/<feature>/README.md`) must link to its audit file and cite the exact finding IDs it resolves.
  - One brutal audit governs an entire epic/wave; do not re-run full audits for every atomic subtask unless scope or external SOTA materially shifts.
  - Any PR, spec, or agent proposal for an audit-gated change that skips the audit or triage is an automatic **BLOCKING** rejection—no code review, no merge, no exceptions.

---

## Rule 13 — Core Wedge Focus & Non-Core Feature Freeze (added 2026-12-20)

13. **Defend the 10x Wedge; Freeze Sprawl:** Per [2026-12-20-sara-v4-brutal-audit.md](docs/audits/2026-12-20-sara-v4-brutal-audit.md), Sara V4's existential strategic risk is feature sprawl across a dozen overlapping surfaces for ~400 users. All engineering effort must concentrate on Sara's defensible **Core Wedge**:
   - **BYOK Multi-Provider Workspace** (prompt caching, OTel `gen_ai.*` observability, envelope-encrypted vault, enforced CSP & sandboxed artifacts)
   - **Source-Grounded Study & Hybrid RAG** (`chapter_engine`, `pgvector` HNSW + Postgres FTS RRF, project knowledge grounding)
   - **Active Learning Engine** (LearnHarness + FSRS-6 spaced repetition)

- **Frozen Surfaces (Maintenance-Only — Zero New Features, UI Entrypoints, or Dependencies):**
  - `Receipts` scanner (`backend/src/domains/receipts/`)
  - `Skills Marketplace` / community catalog expansion
  - `Custom Workflows` builder
  - Niche visualizers (`abcjs`, `smiles-drawer`)
  - New slash commands outside the core study/chat set
- **Policy:** Keep existing backend routes and user data intact so active users never experience data loss, but reject any new feature PRs, prompt additions, or dependencies targeting frozen surfaces unless a founder explicitly lifts the freeze with retention metrics in `specs/<feature>/choices.md`.
