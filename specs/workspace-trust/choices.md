# Decisions: workspace trust and supply chain

Findings are in the [audit](../../docs/audits/2026-12-27-workspace-trust.md).

## Triage

| Finding                                     | Verdict                  | Reason                                                                                                     |
| ------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| W-01 Approval survives a change             | **ACT NOW (P0)**         | One author reaches every user of a shared skill                                                            |
| W-02 Admin approves blind                   | **ACT NOW (P0)**         | The review that W-01 relies on cannot happen                                                               |
| W-07 Writing tools count as reading         | **ACT NOW (P0)**         | A plugin workflow can run SQL without a question                                                           |
| W-03 Submitted as one of Sara's own         | **ACT NOW (P1)**         | Goes around the admin                                                                                      |
| W-04 Checksums are never compared           | **ACT NOW (P1)**         | The data is there, only the comparison is missing                                                          |
| W-05 Packages work at once                  | **ACT NOW (P1)**         | 13.4% of the public skills that Snyk examined had a critical problem                                       |
| W-06 Servers change unnoticed               | **ACT NOW (P1)**         | Text of the server reaches the model before any question                                                   |
| W-08 Scheduled runs use every server        | **ACT NOW (P1)**         | No one is there to notice                                                                                  |
| W-09 Passing as a catalog server            | **ACT NOW (P1)**         | The decisions on W-06 and W-08 depend on it                                                                |
| W-10 Build trusts movable names             | **ACT NOW (P1)**         | Has hit thousands of projects, and costs nothing to fix                                                    |
| W-11 App does not say what a server gets    | **ACT NOW (P1)**         | One sentence in the new dialog                                                                             |
| Signatures of publishers                    | **SCALE-GATED (DEFER)**  | When Sara fetches packages from elsewhere, or a common way to sign skills exists                           |
| Rules for a whole organization              | **SCALE-GATED (DEFER)**  | When the first organization with more than 10 members asks for it                                          |
| Locked versions of the Python packages      | **SCALE-GATED (DEFER)**  | With the next change to the Python service, because it needs a build of the real image to test             |
| Hooks, local servers, marketplace sync      | **REJECT / KILL**        | Sara runs none of them, and rule 13 freezes the marketplace                                                |
| A verdict "safe"                            | **REJECT / KILL**        | No filter can give it                                                                                      |

Rule 13 freezes the Skills Marketplace. This work adds nothing to it: no new page, no new source of skills, no new dependency. It changes what may happen to a skill before someone has looked at it.

## How trust works

**A new package is off until its owner has reviewed it.** Off means: not in the prompt, not in the sandbox, no specialists. This is Sara's Restricted Mode. The chat is told which skills are waiting, so it can say so.

**Trust belongs to one version.** The review shows a version and the digest of its files, and the answer names both. If the skill has changed since, the answer is refused. Every change turns the skill off again, for everyone who uses it.

**What the user writes in Sara needs no review.** Nor do Sara's own skills and those that an admin has approved.

**Existing skills stay on.** They were in use before there was a review, and turning them off without a word would look like lost work. Their next change goes through the review.

**No new table or column.** The state fits into `approval_status`, and the seal into the record that Sara already keeps for each version. The server can therefore go live before or after any migration.

**The seal is an HMAC, not a public-key signature.** In Codex one side signs and another one checks. Here Sara's server does both. The key comes from `BYOK_ENCRYPTION_KEY`, and older keys in `BYOK_FALLBACK_ENCRYPTION_KEYS` still count, so that changing the key does not turn skills off. A record without a seal is an older approval; its files are still compared with their checksums.

**An author's update of a shared skill takes it offline until an admin has approved it.** Keeping the old version alive in the meantime needs two versions per skill in the database. That is worth it once shared skills have more than a handful of authors.

## Connected servers

**Servers from the catalog are trusted by their address, all others by their tools.** Vendors change their tools every week, and a question each time would teach users to click it away. The address decides, not the ID that came with the request.

**A server that was added by address starts with its tools off.** The user sees the list with the full descriptions and turns them on. A tool that changes or is new later stays off until it has been reviewed. The other tools keep working.

**Servers that are already connected are pinned the next time they are used.** What they offer then counts as reviewed.

**Only tools that are known to read run without a question.** The name has to begin with a reading word, or a reviewed server has to declare the tool as reading. A tool that says it writes never counts as reading. Everything else is left out. Some harmless tools are lost that way, and none that write get in.

**Scheduled runs use servers from the catalog, and others only after an explicit yes.** The first run without that yes says so in its result.

## The inspection

It uses fixed rules: hidden characters, sentences that try to override Sara, commands that download and run something, encoded blocks, places where keys are stored, keys in the text, and files that Sara never runs (hooks, settings of MCP servers). Joiners that Telugu, Hindi, Persian and emoji need are not reported. Findings are hints for the reader. A package without findings is called "no findings", never "safe".
