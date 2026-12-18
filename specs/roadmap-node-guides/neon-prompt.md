# Task: write the remaining roadmap node guides

You are completing the learning guides for Sara's skill roadmaps. Work in the repo at the root of this checkout. **Do not commit or push**; a reviewer checks your work and pushes it.

## Background

Each roadmap node opens a topic panel showing a short description and a few free links. The data lives in `frontend/src/features/roadmaps/data/nodeGuides/<roadmapId>.json`, keyed by node id:

```json
{
  "<nodeId>": {
    "description": "...",
    "resources": [{ "kind": "docs", "title": "...", "url": "https://..." }]
  }
}
```

The original data was filler (fill-in templates and one paragraph copied across sibling nodes), so it was removed. Eight roadmaps are already done properly: `frontend`, `backend`, `full-stack`, `devops`, `skill-python`, `skill-react`, `skill-sql`, `ai-engineer`. Read a few entries in `full-stack.json` and `skill-react.json` first. They are the quality bar.

**Your job:** write real guides for every node that still lacks one: 87 roadmaps, about 11,700 nodes.

## Tools (in `specs/roadmap-node-guides/tools/`)

- `python3 tools/make_todo.py --list`: roadmaps with missing guides, most missing first.
- `python3 tools/make_todo.py <roadmapId>`: writes `work/<roadmapId>.todo.json` with `{roadmapId, roadmapTitle, nodes: [{id, title, section}]}`. `section` is the parent topic (`""` for top-level stages).
- `python3 tools/check.py <roadmapId> --urls`: validates `work/<roadmapId>.out.json` and fetches every link. It must print `0 problems`.
- `python3 tools/merge.py <roadmapId> [...]`: merges passing drafts into the repo's guide files.

Run all of them from `specs/roadmap-node-guides/`. `work/` is git-ignored scratch space.

## Per-roadmap loop

1. Run `python3 tools/make_todo.py <roadmapId>`.
2. Write `work/<roadmapId>.out.json`, keyed by node id, with every id from the todo file exactly once. Work in batches of 25–40 nodes and save as you go.
3. Run `python3 tools/check.py <roadmapId> --urls` and fix everything it reports until it passes.
4. Run `python3 tools/merge.py <roadmapId>`.
5. From the repo root, run `npx prettier --write "frontend/src/features/roadmaps/data/nodeGuides/<roadmapId>.json"`.
6. From `frontend/`, run `npx tsx --test src/features/roadmaps/data/nodeGuides/nodeGuides.test.ts`. It must pass.

Do the roadmaps in the order `--list` gives. If you can run work in parallel, give each worker whole roadmaps. Never split one roadmap across workers, because uniqueness is checked per roadmap.

## Description rules (this is the whole point)

- 2–3 sentences, 120–520 characters, plain prose, no markdown.
- Say what **this** topic actually is, plus one or two concrete specifics a learner should know. That can be a mechanism, an API, a trade-off, a common pitfall, or when to use it instead of an alternative.
- Read the title in the context of its section and roadmap. For example, "Oracle" under SQL databases is the database, not a test oracle; "c" may be the id of "C#". If a node sits in an odd section, describe what the title means.
- Never write generic or templated text. These are banned:
  - "X is a key part of"
  - "belongs to the … area"
  - "In <role> work,"
  - "Within <topic>,"
  - "plays a crucial role"
  - "essential skill"
  - "under the hood"
  - "foundational pillar"
- No two nodes in a roadmap may share a description. Sibling nodes must each say something different.
- Be accurate. If you are unsure of a detail, describe the topic at a level you are sure of instead of inventing specifics. Avoid claims that date quickly, such as model rankings, prices or "latest version".
- For broad parent nodes, write a short overview of what the children cover.

## Resource rules

- 1–3 free links per node, specific to that node's topic. Put the official docs page for that exact feature or tool first, then reputable free articles or courses. Nothing paywalled.
- Deep links to the relevant page, not a site homepage. The same URL may appear on at most 6 nodes in a roadmap. A `#section` anchor counts as a different URL, but use one only when it lands on that node's own section; never use anchors just to get around the limit.
- Only use URLs you are confident exist. The checker fetches each one, and anything other than HTTP 200 fails.
- These sites block automated checks, so don't use them:
  - cloudflare.com/learning
  - realpython.com
  - dev.mysql.com
  - linuxjourney.com
  - patterns.dev
  - university.scylladb.com
  - docs.hypermode.com

  Use MDN, official vendor docs, Wikipedia, or the project's GitHub instead.

## Don'ts

- Don't edit anything except the guide JSON files and `work/`. In particular, don't change `nodeGuides.test.ts` or the tools to make a check pass.
- Don't touch the 8 finished roadmaps.
- Don't commit, push, or open a PR.

## When you finish (or stop)

Report:

1. Roadmaps completed, with each one's final `check.py` summary line.
2. Roadmaps not done.
3. Any node whose meaning you had to guess.
4. The output of `npx tsx --test src/features/roadmaps/data/nodeGuides/nodeGuides.test.ts`, run from `frontend/`.
