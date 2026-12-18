# Choices

- **One snapshot directory, read with `fs`, copied into `dist/` at build time.** The production
  runner image only receives `backend/dist/`, so files left in `backend/src/` (including the
  previous `*.generated.json` snapshots) were unreachable in production too, not only the
  `frontend/` roadmap data. Importing the JSON into the esbuild bundle was rejected: the node
  guides are ~10 MB and are only needed one roadmap at a time, so they stay lazily read per file.
- **The runtime resolves exactly one location: `<module dir>/knowledgeGroundingSnapshot`.** Under
  `tsx` that is the source directory; in the bundle it is `dist/`. The build copy step fails when
  a required file is missing, so a broken build cannot ship a blind container.
- **Concept index and node guides are copied byte-for-byte** from
  `frontend/src/features/roadmaps/data/`; the frontend stays the source of truth and `--check`
  compares bytes, including stale extra files in the snapshot directory.
- **Drift check runs in CI** as its own step (`npm run check:knowledge-grounding`).
