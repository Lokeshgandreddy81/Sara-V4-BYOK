import * as dns from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch, type RequestInit as UndiciInit } from "undici";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums as [number, number, number, number];
}

function classifyIpv4Range(octets: [number, number, number, number]): string {
  const [a, b, c] = octets;
  if (a === 0) return "unspecified";
  if (a === 10) return "private";
  if (a === 100 && b >= 64 && b <= 127) return "carrierGradeNat";
  if (a === 127) return "loopback";
  if (a === 169 && b === 254) return "linkLocal";
  if (a === 172 && b >= 16 && b <= 31) return "private";
  if (a === 192 && b === 0 && c === 0) return "reserved";
  if (a === 192 && b === 0 && c === 2) return "documentation";
  if (a === 192 && b === 168) return "private";
  if (a === 198 && (b === 18 || b === 19)) return "benchmarking";
  if (a === 198 && b === 51 && c === 100) return "documentation";
  if (a === 203 && b === 0 && c === 113) return "documentation";
  if (a >= 224 && a <= 239) return "multicast";
  if (a >= 240) return "reserved";
  return "unicast";
}

function expandIpv6Groups(raw: string): number[] | null {
  const ip = raw.toLowerCase().split("%")[0] ?? "";
  // Handle IPv4-embedded suffix (e.g. ::ffff:127.0.0.1)
  let normalized = ip;
  const lastColon = ip.lastIndexOf(":");
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4Octets(ip.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    normalized = `${ip.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;

  const full = [...left, ...Array<string>(missing).fill("0"), ...right];
  if (full.length !== 8) return null;
  const groups: number[] = [];
  for (const g of full) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    groups.push(parseInt(g, 16));
  }
  return groups;
}

export function classifyIpRange(rawAddress: string): string {
  const cleaned = rawAddress.trim().replace(/^\[|\]$/g, "");
  const version = isIP(cleaned);
  if (version === 4) {
    const octets = parseIpv4Octets(cleaned);
    return octets ? classifyIpv4Range(octets) : "invalid";
  }
  if (version === 6) {
    const groups = expandIpv6Groups(cleaned);
    if (!groups) return "invalid";
    const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
    // Unspecified ::
    if (groups.every((g) => g === 0)) return "unspecified";
    // Loopback ::1
    if (
      g0 === 0 &&
      g1 === 0 &&
      g2 === 0 &&
      g3 === 0 &&
      g4 === 0 &&
      g5 === 0 &&
      g6 === 0 &&
      g7 === 1
    ) {
      return "loopback";
    }
    // IPv4-mapped IPv6 ::ffff:0:0/96 -> classify the embedded IPv4 address!
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
      return classifyIpv4Range([(g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff]);
    }
    // IPv4-translated / NAT64 well-known prefix 64:ff9b::/96
    if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      return classifyIpv4Range([(g6 >> 8) & 0xff, g6 & 0xff, (g7 >> 8) & 0xff, g7 & 0xff]);
    }
    // Unique local fc00::/7
    if ((g0 & 0xfe00) === 0xfc00) return "uniqueLocal";
    // Link-local fe80::/10
    if ((g0 & 0xffc0) === 0xfe80) return "linkLocal";
    // Multicast ff00::/8
    if ((g0 & 0xff00) === 0xff00) return "multicast";
    // Documentation 2001:db8::/32
    if (g0 === 0x2001 && g1 === 0x0db8) return "documentation";
    return "unicast";
  }
  return "invalid";
}

export function assertPublicUnicastIp(rawAddress: string): void {
  const range = classifyIpRange(rawAddress);
  if (range !== "unicast") {
    throw new Error(`SSRF_BLOCKED_IP_RANGE:${range}`);
  }
}

export function assertSafeExternalHostname(hostname: string): void {
  const lower = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (
    !lower ||
    BLOCKED_HOSTNAMES.has(lower) ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower.endsWith(".localhost")
  ) {
    throw new Error("SSRF_BLOCKED_HOSTNAME");
  }
  if (isIP(lower) !== 0) {
    assertPublicUnicastIp(lower);
  }
}

export const ssrfSafeDispatcher = new Agent({
  connectTimeout: 5_000,
  headersTimeout: 15_000,
  bodyTimeout: 30_000,
  connect: {
    lookup: (hostname, opts, cb) => {
      try {
        assertSafeExternalHostname(hostname);
      } catch (err) {
        return cb(err as NodeJS.ErrnoException, "", 4);
      }
      dns
        .lookup(hostname, { all: true, verbatim: true })
        .then((records) => {
          if (!records.length) {
            return cb(new Error("DNS_NO_RECORDS"), "", 4);
          }
          for (const rec of records) {
            assertPublicUnicastIp(rec.address);
          }
          if (opts?.all) {
            return (
              cb as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: LookupAddress[]
              ) => void
            )(null, records);
          }
          const first = records[0]!;
          return cb(null, first.address, first.family);
        })
        .catch((err) => cb(err as NodeJS.ErrnoException, "", 4));
    },
  },
});

export interface SafeFetchOptions extends Omit<UndiciInit, "dispatcher" | "redirect"> {
  expectedOrigin?: string;
  maxResponseBytes?: number;
  /** `manual`: a redirect is returned, and its target has to be fetched safely in turn. */
  redirect?: "error" | "manual";
}

export function validateExternalUrl(rawUrl: string, expectedOrigin?: string): URL {
  const target = new URL(rawUrl);
  if (target.protocol !== "https:") {
    throw new Error("SSRF_HTTPS_REQUIRED");
  }
  if (target.username || target.password) {
    throw new Error("SSRF_CREDENTIALS_IN_URL_BLOCKED");
  }
  assertSafeExternalHostname(target.hostname);
  if (expectedOrigin && target.origin !== expectedOrigin) {
    throw new Error("SSRF_ORIGIN_MISMATCH");
  }
  return target;
}

/**
 * Socket-pinned external HTTPS fetch for MCP OAuth discovery, PRM fetches, custom provider
 * endpoints and web pages. Never follows HTTP redirects and blocks all
 * non-unicast IPv4/IPv6 targets (including IPv4-mapped IPv6 & DNS rebinding).
 */
export async function safeFetchExternal(rawUrl: string, opts: SafeFetchOptions = {}) {
  const { expectedOrigin, maxResponseBytes = 5 * 1024 * 1024, ...rest } = opts;
  const target = validateExternalUrl(rawUrl, expectedOrigin);
  const res = await undiciFetch(target.href, {
    ...rest,
    dispatcher: ssrfSafeDispatcher,
    redirect: rest.redirect ?? "error",
  });
  const contentLen = Number(res.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLen) && contentLen > maxResponseBytes) {
    throw new Error("RESPONSE_TOO_LARGE");
  }
  return res;
}
