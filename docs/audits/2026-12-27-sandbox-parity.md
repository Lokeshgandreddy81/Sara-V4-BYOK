# Audit: isolation of commands and foreign code (2026-12-27)

Question from the owner: are Sara's sandboxes on the level of Codex and Antigravity? Compared were
isolation, limits that child programs inherit, write limits, network switches, proxies, hosted and
self-hosted containers, prepared machines and fallbacks.

**Verdict: no, for three reasons.** Learner code could break out onto the server. Commands in the
cloud had the open internet. On a developer's computer and in the self-hosted setup there were
either no walls or no commands at all.

## What the others ship

| Topic          | Codex                                                                                     | Antigravity                                                              | OpenCode                        |
| -------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------- |
| Local walls    | Seatbelt on macOS, bubblewrap on Linux and WSL2, its own sandbox on Windows               | Namespaces on Linux, `sandbox-exec` on macOS, AppContainer on Windows 11 | The permissions page names none |
| Child programs | Inherit the limits                                                                        | Inherit the limits                                                       | –                               |
| Writing        | Workspace and temporary folders; `.git` and its own settings stay read-only               | Workspace                                                                | Rules per tool                  |
| Reading        | Whole disk by default                                                                     | `.env`, `~/.ssh` and similar are blocked                                 | Rules per tool                  |
| Network        | Off by default; optional proxy with allowed and denied domains, private addresses blocked | Off by default; allowed domains reach the sandbox                        | –                               |
| Cloud          | A container per task, reused for up to 12 hours; internet off while the agent works       | –                                                                        | –                               |

Sources, read on 2026-12-27:
[Codex approvals and security](https://developers.openai.com/codex/agent-approvals-security),
[Codex cloud internet access](https://developers.openai.com/codex/cloud/internet-access),
[Codex source: sandboxing](https://github.com/openai/codex/tree/main/codex-rs/sandboxing),
[Antigravity sandbox](https://antigravity.google/docs/sandbox),
[OpenCode permissions](https://opencode.ai/docs/permissions),
[Anthropic sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime),
[Vercel Sandbox firewall](https://vercel.com/docs/sandbox/concepts/firewall),
[Vercel persistent sandboxes](https://vercel.com/docs/sandbox/concepts/persistent-sandboxes),
[Docker image, rootless variant](https://github.com/docker-library/docs/tree/master/docker).

## Findings

"Shown" means that harmless code of our own proved it on 2026-12-27. "Read" means that it follows
from the code or the documentation.

| ID   | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                             | Evidence |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| S-01 | **Learner code can break out onto the server.** Coding exercises run in `node:vm`, which Node.js itself calls no security mechanism. The error of a refused `import()` belongs to the server's own realm and hands over its `Function`. From there, code can read and write the server's files and, on Linux, the settings the server was started with, which hold its keys. In the code since 2026-12-17; a fix on that day closed other ways out. | Shown    |
| S-02 | **Commands in the cloud have the open internet.** No `networkPolicy` is set, and Vercel's default allows everything. In Auto mode commands run without a question, so a malicious page or file can have a chat's files sent anywhere.                                                                                                                                                                                                               | Read     |
| S-03 | Outside the cloud the network is all or nothing: a command cannot be given one site.                                                                                                                                                                                                                                                                                                                                                                | Read     |
| S-04 | Developer mode (`unsafe-local`) has no walls. It refuses some words, such as `curl`, but a Python script reads and writes anywhere and gets online. It cannot be switched on in production.                                                                                                                                                                                                                                                         | Shown    |
| S-05 | The Docker runner gets an empty environment, so it finds Docker only in `/usr/bin`, never where Docker Desktop puts it, and ignores `DOCKER_HOST`. Nobody checks whether Docker runs, so commands end in an unclear error.                                                                                                                                                                                                                          | Shown    |
| S-06 | The self-hosted setup (`docker-compose.yml`) gives the server no Docker, so commands cannot run there.                                                                                                                                                                                                                                                                                                                                              | Read     |
| S-07 | A chat's machine is only opened when the command is ready, and asked for again up to twice for each tool call.                                                                                                                                                                                                                                                                                                                                      | Read     |
| S-08 | The built-in browser (off by default) opens foreign pages in Chromium without Chromium's own sandbox, as that is Playwright's default.                                                                                                                                                                                                                                                                                                              | Read     |
| S-09 | Package sites can be used to send data out as well: `npm publish` with a stranger's key.                                                                                                                                                                                                                                                                                                                                                            | Read     |
| S-10 | There is no sandbox for servers that run directly on Windows.                                                                                                                                                                                                                                                                                                                                                                                       | Read     |
| S-11 | **In Auto mode the app answered every question by itself,** also the ones the server had put to the user: a connector's own confirmation, and later the question about a new site. One "Allow always" had the same effect on all later questions of its kind.                                                                                                                                                                                       | Shown    |
| S-12 | One fallback for Anthropic models, used when no adapter could be set up, ran tools without the permission check.                                                                                                                                                                                                                                                                                                                                    | Read     |

Checked and in order: exercise SQL cannot attach or write other databases (shown), limits hold for
child programs in the cloud and in containers, commands get none of the server's settings, and
scripts of the lead run in QuickJS.

## What no version of this can do

Closing the network to all but a few sites narrows the ways out; it does not make them zero. A site
that was allowed can receive data. Vercel matches the name in the TLS handshake, and its
documentation says that some hosts can be reached through the name of another (domain fronting).
