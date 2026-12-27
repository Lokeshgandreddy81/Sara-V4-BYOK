import assert from "node:assert/strict";
import dns from "node:dns/promises";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { startNetworkProxy } from "./networkProxy.js";

/** A site that sends back whatever it gets. */
async function useEcho(t: TestContext) {
  const server = net.createServer((socket) => socket.pipe(socket));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const { port } = server.address() as net.AddressInfo;
  const reached: string[] = [];
  const connect = async (host: string) => {
    reached.push(host);
    return net.connect(port, "127.0.0.1");
  };
  return { reached, connect };
}

/** Sends this through the proxy and returns what comes back until it falls silent. */
const send = (target: net.NetConnectOpts, ...parts: string[]) =>
  new Promise<string>((resolve, reject) => {
    const socket = net.connect(target);
    let received = "";
    socket.on("error", reject);
    socket.on("data", (data) => {
      received += data;
      const next = parts.shift();
      if (next) socket.write(next);
      else socket.end();
    });
    socket.on("close", () => resolve(received));
    socket.write(parts.shift()!);
  });
const ask = (host: string) => `CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\n\r\n`;

test("only the sites of a command and those for packages are let through", async (t) => {
  const { reached, connect } = await useEcho(t);
  const proxy = await startNetworkProxy(["github.com"], { connect });
  t.after(() => proxy.close());
  const target = { host: "127.0.0.1", port: proxy.port! };
  assert.match(await send(target, ask("GitHub.com:443"), "hello"), /^HTTP\/1\.1 200 .*hello$/s);
  assert.match(await send(target, ask("pypi.org:443"), "hello"), /hello$/);
  for (const other of ["example.com:443", "api.github.com:443", "github.com:22", "[::1]:443"]) {
    assert.match(await send(target, ask(other)), /^HTTP\/1\.1 403 .*not among the sites/s, other);
  }
  const plain = "GET http://github.com/ HTTP/1.1\r\nHost: github.com\r\n\r\n";
  assert.match(await send(target, plain), /^HTTP\/1\.1 403 .*Only encrypted/s);
  assert.deepEqual(reached, ["github.com", "pypi.org"]);
});

test("a name that leads into the server's own network is refused", async (t) => {
  for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "::ffff:192.168.0.1"]) {
    const lookup = t.mock.method(dns, "lookup", async () => [
      { address: "93.184.216.34", family: 4 },
      { address, family: address.includes(":") ? 6 : 4 },
    ]);
    const connections = t.mock.method(net, "connect");
    const proxy = await startNetworkProxy(["rebind.example"]);
    const target = { host: "127.0.0.1", port: proxy.port! };
    assert.match(await send(target, ask("rebind.example:443")), /could not be reached/, address);
    assert.equal(lookup.mock.callCount(), 1);
    // Ours to the proxy, and none from there.
    assert.equal(connections.mock.callCount(), 1);
    t.mock.restoreAll();
    proxy.close();
  }
});

test("a proxy on a socket file ends its connections when it is closed", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "proxy-"));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const { connect } = await useEcho(t);
  const socketFile = path.join(folder, "p");
  const proxy = await startNetworkProxy([], { socketFile, connect });
  assert.match(await send({ path: socketFile }, ask("pypi.org:443"), "hello"), /hello$/);
  const left = net.connect({ path: socketFile });
  left.on("error", () => undefined);
  await new Promise<void>((resolve) => {
    left.once("data", () => resolve());
    left.write(ask("pypi.org:443"));
  });
  const ended = new Promise((resolve) => left.once("close", resolve));
  proxy.close();
  await ended;
  await assert.rejects(fs.access(socketFile));
});
