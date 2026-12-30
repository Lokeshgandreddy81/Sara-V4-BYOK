import dns from "node:dns/promises";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import type { Duplex } from "node:stream";
import { assertPublicUnicastIp } from "../security/safeFetch.js";
import { PACKAGE_SITES } from "./networkAccess.js";

/*
 * The only way out of a sandbox on this server. Each command gets a proxy of its own, which knows
 * the sites of that command and passes on encrypted connections to them, and nothing else.
 */

const MAX_CONNECTIONS = 100;
const IDLE_MS = 2 * 60_000;

type Connect = (host: string) => Promise<net.Socket>;

/** Connects to a site, unless its name leads into this server's own network. */
const connectToSite: Connect = async (host) => {
  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  for (const { address } of addresses) assertPublicUnicastIp(address);
  const [first] = addresses;
  if (!first) throw new Error(`${host} has no address.`);
  // To the address that was checked: the name could lead somewhere else a moment later.
  const socket = net.connect({ host: first.address, port: 443, timeout: IDLE_MS });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("error", reject);
    socket.once("timeout", () => socket.destroy(new Error(`${host} does not answer.`)));
  });
  return socket;
};

function refuse(client: Duplex, reason: string): void {
  client.end(
    `HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(reason)}\r\nConnection: close\r\n\r\n${reason}`
  );
}

export interface NetworkProxy {
  /** Where it listens on 127.0.0.1, if it was given no socket file. */
  port: number | undefined;
  close(): void;
}

export async function startNetworkProxy(
  sites: readonly string[],
  { socketFile, connect = connectToSite }: { socketFile?: string; connect?: Connect } = {}
): Promise<NetworkProxy> {
  const allowed = new Set([...PACKAGE_SITES, ...sites]);
  const open = new Set<Duplex>();
  const track = (socket: Duplex) => {
    open.add(socket);
    socket.on("close", () => open.delete(socket));
    socket.on("error", () => socket.destroy());
  };
  const server = http.createServer((_request, response) => {
    response.writeHead(403, { "Content-Type": "text/plain", Connection: "close" });
    response.end("Only encrypted connections (https) can leave the sandbox.\n");
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.on("connection", track);
  server.on("connect", (request, client: Duplex, head: Buffer) => {
    const [, host = "", port] = /^([^:]+):(\d+)$/.exec(request.url ?? "") ?? [];
    const site = host.toLowerCase().replace(/\.$/, "");
    if (!allowed.has(site) || port !== "443") {
      refuse(client, `${site || "This address"} is not among the sites of this command.\n`);
      return;
    }
    connect(site).then(
      (target) => {
        track(target);
        if (client.destroyed) return void target.destroy();
        target.on("timeout", () => target.destroy());
        client.on("close", () => target.destroy());
        target.on("close", () => client.destroy());
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        target.write(head);
        client.pipe(target).pipe(client);
      },
      () => refuse(client, `${site} could not be reached.\n`)
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    if (socketFile) server.listen(socketFile, resolve);
    else server.listen(0, "127.0.0.1", resolve);
  });
  server.unref();
  // The command may run as another user, who has to be able to connect.
  if (socketFile) {
    try {
      await fs.chmod(socketFile, 0o666);
    } catch (error) {
      server.close();
      await fs.unlink(socketFile).catch(() => undefined);
      throw error;
    }
  }
  const address = server.address();
  return {
    port: address && typeof address === "object" ? address.port : undefined,
    close: () => {
      server.close();
      for (const socket of open) socket.destroy();
      if (socketFile) void fs.unlink(socketFile).catch(() => undefined);
    },
  };
}

/** The settings with which programs find the proxy. */
export function proxyEnvironment(port: number): Record<string, string> {
  const proxy = `http://127.0.0.1:${port}`;
  return {
    HTTPS_PROXY: proxy,
    https_proxy: proxy,
    HTTP_PROXY: proxy,
    http_proxy: proxy,
    NODE_USE_ENV_PROXY: "1",
  };
}
