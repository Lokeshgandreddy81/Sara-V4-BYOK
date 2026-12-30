import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { OsSandboxExecutor, withSkillsAt } from "./osSandbox.js";
import {
  DockerSandboxExecutor,
  chooseSandboxExecutor,
  forgetSandboxesForTesting,
  runCommand,
  type SandboxExecutor,
} from "./sandboxExecutor.js";

async function useFolders(t: TestContext) {
  const baseDir = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "walls-"));
  t.after(() => fs.rm(baseDir, { recursive: true, force: true }));
  const paths = {
    baseDir,
    workspaceDir: path.join(baseDir, "workspace"),
    skillsMountDir: path.join(baseDir, "skills"),
    attachmentsDir: path.join(baseDir, "attachments"),
  };
  await fs.mkdir(paths.workspaceDir);
  await fs.mkdir(paths.skillsMountDir);
  await fs.writeFile(path.join(paths.skillsMountDir, "hello.sh"), "echo from a skill");
  await fs.writeFile(path.join(baseDir, "private.txt"), "another chat");
  const run = async (executor: SandboxExecutor, command: string, sites: string[] = []) => {
    const { stdout, stderr, exitCode } = await runCommand(executor, command, paths, { sites });
    return { exitCode, said: `${stdout}${stderr}`.trim() };
  };
  return { baseDir, paths, run };
}

function setEnv(t: TestContext, values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    const before = process.env[name];
    const set = (to: string | undefined) => {
      if (to === undefined) delete process.env[name];
      else process.env[name] = to;
    };
    set(value);
    t.after(() => set(before));
  }
  forgetSandboxesForTesting();
  t.after(forgetSandboxesForTesting);
}

/** Puts a program in front of all others that does what this script says. */
async function useProgram(t: TestContext, name: string, script: string) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "program-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  await fs.writeFile(path.join(folder, name), `#!/bin/sh\n${script}`, { mode: 0o755 });
  setEnv(t, { PATH: `${folder}:${process.env["PATH"]}` });
}

/** Asks the proxy, as every program does, for a connection to a site, and prints its answer. */
const askFor = (site: string) => `python3 -c '
import os, socket, urllib.parse
proxy = urllib.parse.urlparse(os.environ["HTTPS_PROXY"])
line = socket.create_connection((proxy.hostname, proxy.port), 5)
line.sendall(b"CONNECT ${site}:443 HTTP/1.1\\r\\n\\r\\n")
print(line.recv(1000).decode())'`;

const hasWalls = await new OsSandboxExecutor().isAvailable();
const walls = { skip: hasWalls ? false : "This computer has no such sandbox." };

test(
  "commands work in their workspace, with skills and the programs of the computer",
  walls,
  async (t) => {
    const { run, paths } = await useFolders(t);
    const executor = new OsSandboxExecutor();
    const checks = await Promise.all([
      run(executor, "echo hi > a.txt && cat a.txt && pwd"),
      run(executor, `node -e 'console.log(1 + 1)'`),
      run(executor, "sh /mnt/skills/hello.sh"),
      run(executor, 'f=$(mktemp) && echo temporary > "$f" && cat "$f"'),
      run(executor, "exit 7"),
    ]);
    assert.deepEqual(checks, [
      { exitCode: 0, said: `hi\n${paths.workspaceDir}` },
      { exitCode: 0, said: "2" },
      { exitCode: 0, said: "from a skill" },
      { exitCode: 0, said: "temporary" },
      { exitCode: 7, said: "" },
    ]);
  }
);

test("neither a command nor what it starts gets past the walls", walls, async (t) => {
  const { run, baseDir, paths } = await useFolders(t);
  const executor = new OsSandboxExecutor();
  setEnv(t, { WALLS_TEST_KEY: "a key of the server" });
  const secret = path.join(baseDir, "private.txt");
  await fs.symlink(secret, path.join(paths.workspaceDir, "link"));
  const outside = [
    `cat ${secret}`,
    "cat link",
    `ln ${secret} hard && cat hard`,
    `node -e 'require("child_process").execFileSync("cat", ["${secret}"], { stdio: "inherit" })'`,
    `ls ${os.homedir()}`,
    `rm ${secret}`,
    "echo x > /mnt/skills/hello.sh",
    `kill -0 ${process.pid}`,
    `node -e 'require("net").connect(443, "1.1.1.1").on("error", () => process.exit(1))'`,
  ];
  const results = await Promise.all(outside.map((command) => run(executor, command)));
  for (const [index, { exitCode, said }] of results.entries()) {
    assert.notEqual(exitCode, 0, outside[index]);
    assert.doesNotMatch(said, /another chat/, outside[index]);
  }
  // Bubblewrap lets this succeed when the folder is in /tmp, which is a folder of the chat inside.
  // What counts is that nothing arrives here.
  await run(executor, `echo x > ${baseDir}/new.txt`);
  assert.doesNotMatch((await run(executor, "env")).said, /WALLS_TEST_KEY/);
  assert.equal(await fs.readFile(secret, "utf8"), "another chat");
  const skill = await fs.readFile(path.join(paths.skillsMountDir, "hello.sh"), "utf8");
  assert.equal(skill, "echo from a skill");
  assert.deepEqual((await fs.readdir(baseDir)).sort(), [
    "private.txt",
    "skills",
    "tmp",
    "workspace",
  ]);
});

test("a command only gets connections to its sites", walls, async (t) => {
  const { run } = await useFolders(t);
  const executor = new OsSandboxExecutor();
  assert.match((await run(executor, askFor("example.com"))).said, /403 .*not among the sites/s);
  const allowed = await run(executor, askFor("example.com"), ["example.com"]);
  assert.match(allowed.said, /200 Connection Established|could not be reached/);
});

const FAKE_BWRAP = `
[ "$1" = --unshare-all ] && [ $# -lt 9 ] && exit 0
printf '%s\\n' "$@" > "$BWRAP_LOG"
while [ "$1" != -- ]; do
  if [ "$1" = --setenv ]; then export "$2=$3"; shift 2; fi
  shift
done
shift
exec "$@"`;

test("on Linux, bubblewrap gets everything it needs, and the bridge leads to the proxy", async (t) => {
  const { run, paths, baseDir } = await useFolders(t);
  const log = path.join(baseDir, "log.txt");
  await useProgram(t, "bwrap", FAKE_BWRAP.replace("$BWRAP_LOG", log));
  const { platform } = process;
  Object.defineProperty(process, "platform", { value: "linux" });
  t.after(() => Object.defineProperty(process, "platform", { value: platform }));
  const executor = new OsSandboxExecutor();
  assert.equal(await executor.isAvailable(), true);
  const refused = await run(executor, askFor("example.com"));
  assert.match(refused.said, /403 .*not among the sites/s);
  assert.equal((await run(executor, "exit 9")).exitCode, 9);
  assert.equal((await run(executor, "kill -TERM $$")).exitCode, 143);

  const given = (await fs.readFile(log, "utf8")).split("\n");
  assert.ok(given.includes("--unshare-all") && given.includes("--clearenv"));
  const mounted = given.flatMap((entry, index) =>
    entry.startsWith("--bind") || entry.startsWith("--ro-bind")
      ? [`${entry} ${given[index + 1]}`]
      : []
  );
  assert.deepEqual(
    mounted.filter((entry) => entry.startsWith("--bind")).sort(),
    [`--bind ${path.join(baseDir, "tmp")}`, `--bind ${paths.workspaceDir}`].sort()
  );
  assert.ok(!mounted.some((entry) => entry.endsWith(` ${baseDir}`) || entry.endsWith(" /")));
});

/** Runs what a container would run right here, with the proxy's socket file where it really is. */
const FAKE_DOCKER = `
if [ "$1" = info ]; then echo "$DOCKER_FAKE_INFO"; [ -n "$DOCKER_FAKE_INFO" ]; exit; fi
printf '%s\\n' "$@" > "$DOCKER_FAKE_LOG"
while [ "$1" != sh ]; do
  case "$2" in *:/run/sandbox-proxy:ro) socket=\${2%%:*};; esac
  case "$1" in -e) export "$2"; shift;; esac
  shift
done
export HOME=/ TMPDIR=/tmp
[ $# -gt 4 ] && exec "$1" "$2" "$3" "$4" "$5" "$socket" "$7" "$8"
exec "$@"`;

test("a container has no network but the bridge to its proxy, and nothing of the server", async (t) => {
  const { run, baseDir, paths } = await useFolders(t);
  await useProgram(t, "docker", FAKE_DOCKER);
  const log = path.join(baseDir, "log.txt");
  setEnv(t, {
    DOCKER_FAKE_INFO: '29.1.0 ["name=seccomp,profile=builtin"]',
    DOCKER_FAKE_LOG: log,
    WALLS_TEST_KEY: "a key of the server",
    SANDBOX_NETWORK_ALLOW: undefined,
  });
  const executor = new DockerSandboxExecutor();
  assert.equal(await executor.isAvailable(), true);
  assert.match((await run(executor, askFor("example.com"))).said, /403 .*not among the sites/s);
  assert.equal((await run(executor, "exit 9")).exitCode, 9);
  assert.equal((await run(executor, "kill -TERM $$")).exitCode, 143);
  assert.equal((await run(executor, "read line; echo unread")).said, "unread");

  const given = (await fs.readFile(log, "utf8")).split("\n");
  for (const limit of ["--network=none", "--read-only", "--cap-drop=ALL", "--user=1000:1000"]) {
    assert.ok(given.includes(limit), limit);
  }
  assert.ok(given.includes(`${paths.workspaceDir}:/work:rw`));
  assert.ok(!given.some((entry) => entry.includes("WALLS_TEST_KEY")));
  // The proxy's socket files are gone with their commands.
  assert.deepEqual(
    (await fs.readdir(baseDir)).filter((name) => name.startsWith("net-")),
    []
  );

  process.env["DOCKER_FAKE_INFO"] = '29.1.0 ["name=rootless"]';
  const rootless = new DockerSandboxExecutor();
  assert.equal(await rootless.isAvailable(), true);
  await run(rootless, "true");
  assert.match(await fs.readFile(log, "utf8"), /--user=0:0/);
});

test("without walls nothing runs, and production does not take weaker ones by itself", async (t) => {
  await useProgram(t, "docker", FAKE_DOCKER);
  setEnv(t, { DOCKER_FAKE_INFO: "", VERCEL: undefined, SANDBOX_MODE: undefined });
  const choose = async (nodeEnv: string, mode?: string) => {
    setEnv(t, { NODE_ENV: nodeEnv, SANDBOX_MODE: mode });
    return (await chooseSandboxExecutor()).name;
  };
  await assert.rejects(choose("production"), /Docker does not answer/);
  await assert.rejects(choose("production", "unsafe-local"), /Docker does not answer/);
  if (hasWalls) {
    assert.equal(await choose("production", "os"), "os-sandbox");
    assert.equal(await choose("development"), "os-sandbox");
  }
  assert.equal(await choose("development", "unsafe-local"), "unsafe-local");
  setEnv(t, { DOCKER_FAKE_INFO: "29.1.0 []" });
  assert.equal(await choose("production"), "docker");
  assert.equal(await choose("development", "docker"), "docker");
});

test("withSkillsAt escapes paths according to the surrounding shell quote context", () => {
  // Unquoted path with spaces is single-quoted so the shell keeps it as one argument.
  assert.equal(
    withSkillsAt("cat /mnt/skills/hello.sh", "/tmp/my skills"),
    "cat '/tmp/my skills'/hello.sh"
  );
  // Double-quoted context escapes $, ", `, and \ without closing the double quote.
  assert.equal(
    withSkillsAt('cat "/mnt/skills/hello.sh"', '/tmp/a$b"c`d\\e'),
    'cat "/tmp/a\\$b\\"c\\`d\\\\e/hello.sh"'
  );
  // Single-quoted context uses POSIX '\'' escaping for embedded single quotes.
  assert.equal(
    withSkillsAt("cat '/mnt/skills/hello.sh'", "/tmp/o'brien"),
    "cat '/tmp/o'\\''brien/hello.sh'"
  );
  // Already-rewritten command containing the target folder is left unchanged.
  assert.equal(
    withSkillsAt("cat '/tmp/my skills'/hello.sh", "/tmp/my skills"),
    "cat '/tmp/my skills'/hello.sh"
  );
  // Plain unquoted path stays unquoted.
  assert.equal(
    withSkillsAt("cat /mnt/skills/hello.sh", "/tmp/skills-123"),
    "cat /tmp/skills-123/hello.sh"
  );
});
