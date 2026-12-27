# Decisions: isolation of commands and foreign code

Findings: [audit of 2026-12-27](../../docs/audits/2026-12-27-sandbox-parity.md). The owner approved
the whole order on 2026-12-27, including that commands ask for new sites in Auto mode too.

## Triage

| Finding                                        | Verdict                               | Reason                                                                                                           |
| ---------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| S-01 learner code breaks out                   | **ACT NOW (P0)**                      | Any signed-in user could reach the server's keys.                                                                |
| S-02 open internet in the cloud                | **ACT NOW (P0)**                      | A malicious page could have files sent out without a question.                                                   |
| S-09 sending data through package sites        | **ACT NOW (P0)**, in the cloud        | Vercel can refuse everything but reading.                                                                        |
| S-03 no choice of sites elsewhere              | **ACT NOW (P1)**                      | The same rule has to hold wherever commands run.                                                                 |
| S-04 no walls in developer mode                | **ACT NOW (P1)**                      | Both rivals ship this, and macOS and Linux have what it takes.                                                   |
| S-05 Docker is not found                       | **ACT NOW (P1)**                      | A bug.                                                                                                           |
| S-06 no commands when self-hosted              | **ACT NOW (P1)**, opt-in              | See below.                                                                                                       |
| S-07 waiting for the machine                   | **ACT NOW (P1)**, by opening it early | See below.                                                                                                       |
| S-08 browser without its sandbox               | **ACT NOW (P1)**                      | One setting, with a way out for hosts that cannot do it.                                                         |
| S-07 a pool of machines or a prepared snapshot | **SCALE-GATED (DEFER)**               | See below. Trigger: the median wait for a new chat's first command is above 3 seconds in production.             |
| S-09 refusing uploads outside the cloud        | **SCALE-GATED (DEFER)**               | Needs our own certificate authority inside every sandbox. Trigger: a self-hosted server with more than one user. |
| S-10 sandbox for native Windows                | **REJECT**                            | Sara is a website. Only a server that runs directly on Windows would gain, and WSL2 counts as Linux.             |
| S-11 the app answers for the user              | **ACT NOW (P0)**                      | Without this, S-02 stays open in Auto mode.                                                                      |
| S-12 a fallback without permissions            | **ACT NOW (P0)**                      | A bug.                                                                                                           |

## Decisions

1. **QuickJS replaces `node:vm` for learner code.** It is already used for the lead's scripts, and it
   is an engine of its own in WebAssembly: there is no server object to reach. No new dependency.
2. **Closed by default, everywhere.** Commands reach the package sites of npm and Python. Everything
   else has to be named in the call (`sites`), so that the question can say which site it is for.
3. **Naming a site always asks, also in Auto mode.** Auto mode means "work without asking me", not
   "send my files anywhere". An answer "for the rest of the chat run" is remembered per site. A site
   is open only while the command that asked for it runs.
4. **If the rule cannot be set, the command does not run.**
5. **One proxy per command outside the cloud.** It knows only that command's sites, refuses private
   addresses after looking the name up, and is the only thing the sandbox can connect to.
6. **Developer mode has real walls by default:** Seatbelt on macOS, bubblewrap on Linux and WSL2,
   then Docker, then a clear refusal. `unsafe-local` stays for tests and has to be asked for by name.
7. **Reading is a list of what is allowed,** not of what is forbidden. Codex lets commands read the
   whole disk; on a server that would include other chats and the settings file.
8. **Production without Vercel uses Docker only,** unless the operator chooses `SANDBOX_MODE=os`. The
   walls of the operating system set no memory limit.
9. **Self-hosting gets a second Docker, not the host's.** Handing over the host's Docker socket makes
   whoever breaks into the server the owner of the machine. The second one is rootless, knows none
   of Sara's keys, and is opt-in because its container still has to be privileged.
10. **Machines open early instead of standing by.** A chat's machine starts while the model is still
    writing the command. A pool would need a table of who owns which machine, and costs money while
    nobody uses it. A snapshot shortens setting up, and Sara sets up nothing but a folder.
11. **The server says which questions only the user can answer** (`needsUser`): a new site and a
    connector's own question. The app shows them in every mode. The rule is with the question, so a
    new kind of question cannot be forgotten in the app.
12. **At most five sites per command, 120 characters together.** That is what the question shows in
    full. A site that is cut off could not be judged.
