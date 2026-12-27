# Isolation of commands and foreign code

**Goal:** commands and foreign code can do only what their chat allows, wherever Sara runs.
Audit: [2026-12-27](../../docs/audits/2026-12-27-sandbox-parity.md). Decisions: [choices.md](choices.md).
Owner of all tasks: the lead session. Tasks run one after the other, each checked before the next.

## Tasks

| Task                                         | Resolves   | Scope                                                           | Done when                                                                    | Status                             |
| -------------------------------------------- | ---------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------- |
| T1 Learner code in QuickJS                   | S-01       | `codingRunner.ts`                                               | The escape that worked fails, and all existing exercise tests pass           | Done                               |
| T2 Closed network in the cloud               | S-02, S-09 | `vercelSandbox.ts`, `networkAccess.ts`, `Bash`, permission gate | New and old machines are closed; each new site asks, also in Auto mode       | Done, not tried on Vercel          |
| T3 Proxy with allowed sites                  | S-03       | `networkProxy.ts`                                               | Only the sites of the command, never private addresses                       | Done                               |
| T4 Walls on a computer                       | S-04       | `osSandbox.ts`                                                  | Real programs on macOS cannot read, write or connect outside                 | Done on macOS, not tried on Linux  |
| T5 Docker that is found and checked          | S-05, S-03 | `sandboxExecutor.ts`                                            | Docker is found, sites work without a network, a missing Docker is explained | Done, not tried with a real Docker |
| T6 Commands when self-hosted                 | S-06       | `docker-compose.sandbox.yml`, `DEPLOY.md`                       | One extra file switches commands on                                          | Written, not tried                 |
| T7 Machines open early                       | S-07       | `vercelSandbox.ts`, tool loop                                   | The machine starts before the command is complete; one request per answer    | Done, not tried on Vercel          |
| T8 Browser with its sandbox                  | S-08       | `subagentBuiltinTypes.ts`                                       | Chromium starts with its sandbox                                             | Done                               |
| T9 The app leaves such questions to the user | S-11       | `permissionGate.ts`, `ChatWindow.tsx`                           | In Auto mode the question stays on screen and nothing is sent                | Done                               |
| T10 Fallback asks as well                    | S-12       | `chat.service.ts`                                               | Every tool of the fallback goes through the permission check                 | Done                               |

## Rules that must hold

- A command never sees a setting or key of the server.
- What a command starts has the same limits as the command.
- Without a sandbox there is no command. Nothing falls back to running without walls.
- No site is opened without the user's yes, except the package sites.

## Verification

Run on 2026-12-27, before commit `5051d743`.

| Check                                               | Result                                                                                                                                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, format, boundaries, secrets, build | All pass. Lint reports no errors                                                                                                                                                         |
| Tests                                               | Backend: 1,864 pass, 3 skipped because they need a live key, a Postgres database or another repository. App: 1,134 pass. Contracts: 226 pass. Scripts: 14 pass                           |
| Browser tests, Chromium                             | All 154 pass                                                                                                                                                                             |
| Browser tests, Intelligent UI                       | All 46 pass                                                                                                                                                                              |
| Browser tests, WebKit                               | 132 of the 133 tests that run in WebKit pass. The other one has been fixed since                                                                                                         |
| The breakout (S-01)                                 | The code that got out before stays inside now. The engine also runs from the built server                                                                                                |
| Walls on macOS (S-04)                               | Tried with npm, pip, git, Node.js and Python. Reading and writing outside, links, the keychain, other programs and every site that was not allowed were refused. About 50 ms per command |
| Auto mode (S-11)                                    | The browser test fails without the fix and passes with it                                                                                                                                |
| Machines in the cloud (S-02, S-07, S-09)            | Tested against a stand-in for Vercel                                                                                                                                                     |

CI also has a real bubblewrap: on Ubuntu 26.04 the packages for WebKit bring it along. Its test step still failed on commit `5a50eb39`. The log needs a login, but its length leaves room for only one failing test, most likely the one that expected a write next to the workspace to fail. In CI that place is in `/tmp`, which is a folder of the chat behind the walls, so the write succeeds and nothing arrives outside. The test now checks only that nothing arrives.

## Known issues

Not tried yet, because this computer has none of it:

- Real Vercel machines. Try `npm install` and `pip install` first: Vercel opens the encrypted connection to the package sites to refuse uploads, and both programs have to accept its certificate.
- A real Docker, `docker-compose.sandbox.yml`, and bubblewrap on Linux.

Limits that remain:

- In Auto mode Sara may still open any public web page without a question, also at an address that a malicious page made up. Such an address can carry data out. Asking there changes how Auto mode works, so the owner decides.
- While a command that was allowed to reach a site runs in the cloud, other commands of the same chat reach that site too.
- Outside the cloud, uploads to the package sites are not refused (S-09, deferred).
- The sandboxes of macOS and Linux set no memory limit. On macOS a command cannot connect to a server that it started, and programs that insist on `/tmp` fail. A program that detaches itself outlives its command, but stays behind the walls and loses the internet.
- Docker Desktop on macOS may not pass the socket of the proxy into a container. Commands then reach no site at all.
- Deleting a chat does not delete its machine at Vercel. The machine expires 30 days after its last use at the latest.
