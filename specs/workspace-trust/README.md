# Workspace trust and supply chain

**Goal:** nothing from outside works in Sara until someone has seen it, and nothing changes afterwards without being seen again.
Audit: [2026-12-27](../../docs/audits/2026-12-27-workspace-trust.md). Decisions: [choices.md](choices.md).
Owner of all tasks: the lead session. Tasks run one after the other, each checked before the next.

## Tasks

| Task                                     | Resolves         | Scope                                                                 | Done when                                                                                       | Status |
| ---------------------------------------- | ---------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------ |
| T1 Approval of one version               | W-01, W-02, W-03 | `skillRepository.ts`, `skill.controller.ts`                           | New content of an approved skill reaches nobody before an admin has approved exactly that one   | Open   |
| T2 Checksums and seal                    | W-04             | `skillTrust.ts`, all readers of skill files                           | A changed file reaches neither the prompt nor the sandbox                                       | Open   |
| T3 New packages are off                  | W-05             | `skill.controller.ts`, `chatSkillContext.ts`                          | An uploaded skill has no effect in a chat until its owner trusts it                             | Open   |
| T4 Inspection                            | W-05             | `skillInspector.ts`                                                   | Finds each kind of problem, and nothing in ordinary Telugu, Hindi, Persian or emoji             | Open   |
| T5 Review in the app                     | W-02, W-05       | `SkillDetailModal.tsx`, `SkillsMenuModal.tsx`, `CustomizeSkillsTab.tsx` | Upload, review and trust work in a browser test                                               | Open   |
| T6 Only reading tools run by themselves  | W-07             | `mcpToolSafety.ts` and its five callers                               | None of the writing names from the audit passes                                                 | Open   |
| T7 Pinned tools                          | W-06, W-09       | `connectorVault.ts`, `subagentExternalAdapters.ts`, connector pages   | A changed tool stays off until it has been reviewed; catalog servers go by address              | Open   |
| T8 Scheduled runs need a yes             | W-08             | `connectorVault.ts`, `scheduledTaskService.ts`, connector pages       | A server without that yes is left out, and the result says so                                   | Open   |
| T9 Say what a server gets                | W-11             | Connector pages                                                       | The dialog names the token and the sandbox                                                      | Open   |
| T10 Build                                | W-10             | `.github/`, `scripts/check-supply-chain.mjs`                          | A check fails for a movable tag, missing limits, or a new package with install scripts          | Open   |

## Rules that must hold

- Trust is given to exact content, never to a name.
- Whoever gives it has been shown that content.
- What is not trusted has no effect at all. Nothing falls back to using it.
- Sara never calls anything safe.

## Verification

Follows.

## Known issues

Follow.
