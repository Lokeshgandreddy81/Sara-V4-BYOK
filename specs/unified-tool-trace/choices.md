# Choices

- **Tools describe themselves; `toolTrace.ts` knows no tool.** Each tool family exports a
  `ToolTraceSpec` (domain, action, input keys that name the target, trust). The lead loop builds
  one registry per turn from the knowledge tools and the bound MCP connectors. This keeps
  `toolTrace.ts` free of imports and avoids a cycle with `knowledgeGroundingTools.ts`.
- **Trust decides who may word the trace.** An internal tool's own `lookupTrace` is shown as is
  (still stripped of control characters, URLs and secret-shaped values, but keeping `<`, `>` and
  brackets, which 207 roadmap node titles use as content, e.g. `LCP < 2.5s`). A connector's
  `trace`/`lookupTrace` is always prefixed with Sara's own `Connector (<server>)` label, so a
  server cannot impersonate another domain, and loses JSON/markup brackets.
- **Segment caps: 80 characters untrusted, 160 trusted.** Roadmap node lines run to 343
  characters; 541 of 13,881 possible lines exceed 160 and are now shortened with `…`. Every
  other Roadmaps/Benchmarks trace line is unchanged.
- **Result traces are computed at execution time from the full output, keyed by tool call id.**
  The loop may spill outputs over 6,000 characters to the workspace, which would hide
  `lookupTrace`; the id (added to the loop's execution context and trace) also keeps parallel
  calls of the same tool from swapping labels.
- **Secret redaction is shape-based**: known key prefixes, `Bearer` values, long hex, and long
  mixed-case-plus-digit runs. Lowercase slugs such as roadmap node ids are left intact.
- **URLs are reduced to their host name**, which drops paths, query strings and tokens.
- **Plugins are traced as connectors.** A plugin has no tools of its own; its calls are the
  connector's MCP tools. Labelling them `Plugin (...)` would need installed plugin ids threaded
  from the credentials domain and would still name the connector actually called.
- **Connector guidance lives in `dynamicToolGuidance`**, built from the connector tools actually in
  the turn's tool list, and adds nothing when none are bound.
