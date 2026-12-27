import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { runScript, type ScriptOptions } from "./scriptRunner.js";

const echo: ScriptOptions["callTool"] = async (name, input) => `${name}:${JSON.stringify(input)}`;
const run = (code: string, options: Partial<ScriptOptions> = {}) =>
  runScript(code, { callTool: echo, ...options });

test("a script calls tools, combines what they return, and gives back a value", async () => {
  assert.deepEqual(
    await run(`
      const pages = await Promise.all([1, 2, 3].map((page) => tools.read({ page })));
      console.log("read", pages.length, { ok: true });
      return pages.filter((page) => !page.includes("2"));
    `),
    {
      value: '[\n "read:{\\"page\\":1}",\n "read:{\\"page\\":3}"\n]',
      log: 'read 3 {"ok":true}\n',
      error: undefined,
    }
  );
  assert.equal((await run("return 'plain text'")).value, "plain text");
  assert.equal((await run("const nothing = 1;")).value, "");
});

test("tools run at the same time, and one that fails can be caught", async () => {
  let active = 0;
  let most = 0;
  const callTool = async (name: string) => {
    active += 1;
    most = Math.max(most, active);
    await wait(20);
    active -= 1;
    if (name === "broken") throw new Error("Not found");
    return "fine";
  };
  const code = `
    const [first, second] = await Promise.allSettled([tools.broken(), tools.works()]);
    return first.reason.message + ", " + second.value;`;
  assert.equal((await run(code, { callTool })).value, "Not found, fine");
  assert.equal(most, 2);
  assert.match((await run("await tools.broken()", { callTool })).error!, /^Error: Not found/);
});

test("mistakes in a script are named with their line", async () => {
  assert.match((await run("const a = 1;\nreturn a +;")).error!, /^SyntaxError: .*\(line 2\)$/);
  assert.match((await run("const a = 1;\n\nreturn b;")).error!, /^ReferenceError: .*\(line 3\)$/);
});

test("a script reaches nothing but its tools", async () => {
  const { value } = await run(`
    return ["process", "require", "fetch", "ask", "print", "setTimeout", "WebAssembly", "Buffer"]
      .filter((name) => typeof globalThis[name] !== "undefined");`);
  assert.equal(value, "[]");
  assert.ok((await run(`return (await import("node:fs")).readdirSync("/")`)).error);
  const escape = `return tools.any.constructor("return typeof process + typeof require")()`;
  assert.equal((await run(escape)).value, "undefinedundefined");
});

test("a script that never ends, or takes all memory, is stopped without holding up others", async () => {
  let ticks = 0;
  const clock = setInterval(() => (ticks += 1), 10);
  const [endless, later, full, stuck] = await Promise.all([
    run("while (true) {}", { computeMs: 300 }),
    run("await tools.a(); while (true) {}", { computeMs: 300 }),
    run("const all = []; while (true) all.push([1, 2, 3]);"),
    run("await new Promise(() => {});"),
  ]);
  clearInterval(clock);
  assert.match(endless.error!, /computed for too long/);
  assert.match(later.error!, /computed for too long/);
  assert.match(full.error!, /out of memory/);
  assert.match(stuck.error!, /never happen/);
  assert.ok(ticks > 5, `the server went on meanwhile: ${ticks}`);
});

test("the time a tool takes does not count, but the number of calls does", async () => {
  const slow = async () => {
    await wait(250);
    return "done";
  };
  assert.equal(
    (await run("return tools.slow()", { callTool: slow, computeMs: 150 })).value,
    "done"
  );
  const { error } = await run("for (let i = 0; i < 9; i++) await tools.a();", { maxCalls: 5 });
  assert.match(error!, /5 tools at most/);
});

test("a script cannot flood the server with text", async () => {
  const { value, log } = await run(`
    for (let i = 0; i < 1000; i++) console.log("x".repeat(1000));
    return await tools.a({ text: "x".repeat(2e6) }).catch((error) => error.message);`);
  assert.equal(value, "The arguments are too long.");
  assert.ok(log.length <= 100_000 && log.length > 99_000, `${log.length} characters printed`);
  assert.match((await run("return 'x'.repeat(3e6)")).error!, /3000000 characters\. Return less/);
});

test("what a script leaves unfinished is stopped with it, and so is a script with its run", async () => {
  let stopped = 0;
  const callTool: ScriptOptions["callTool"] = (_name, _input, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        stopped += 1;
        reject(new Error("stopped"));
      });
    });
  assert.equal((await run("tools.a(); return 'over'", { callTool })).value, "over");
  assert.equal(stopped, 1);

  const controller = new AbortController();
  const waiting = run("return tools.a()", { callTool, signal: controller.signal });
  setTimeout(() => controller.abort(new Error("The user stopped it.")), 100);
  await assert.rejects(waiting, /The user stopped it/);
  assert.equal(stopped, 2);
});
