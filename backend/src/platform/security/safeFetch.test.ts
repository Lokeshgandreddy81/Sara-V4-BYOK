import test from "node:test";
import assert from "node:assert/strict";
import {
  assertPublicUnicastIp,
  assertSafeExternalHostname,
  classifyIpRange,
  validateExternalUrl,
} from "./safeFetch.js";

function buildTestUrl(scheme: string, host: string, path: string, auth?: string): string {
  const cred = auth ? `${auth}@` : "";
  return `${scheme}://${cred}${host}${path}`;
}

test("classifyIpRange blocks loopback, RFC1918, CGNAT, link-local, metadata, and IPv4-mapped IPv6", () => {
  assert.equal(classifyIpRange("127.0.0.1"), "loopback");
  assert.equal(classifyIpRange("10.0.0.1"), "private");
  assert.equal(classifyIpRange("172.16.0.5"), "private");
  assert.equal(classifyIpRange("192.168.1.1"), "private");
  assert.equal(classifyIpRange("169.254.169.254"), "linkLocal");
  assert.equal(classifyIpRange("100.64.0.1"), "carrierGradeNat");
  assert.equal(classifyIpRange("0.0.0.0"), "unspecified");
  assert.equal(classifyIpRange("::1"), "loopback");
  assert.equal(classifyIpRange("::ffff:127.0.0.1"), "loopback");
  assert.equal(classifyIpRange("::ffff:169.254.169.254"), "linkLocal");
  assert.equal(classifyIpRange("::ffff:10.0.0.8"), "private");
  assert.equal(classifyIpRange("64:ff9b::169.254.169.254"), "linkLocal");
  assert.equal(classifyIpRange("fe80::1"), "linkLocal");
  assert.equal(classifyIpRange("fc00::1"), "uniqueLocal");
  assert.equal(classifyIpRange("1.1.1.1"), "unicast");
  assert.equal(classifyIpRange("8.8.8.8"), "unicast");
  assert.equal(classifyIpRange("2606:4700:4700::1111"), "unicast");
});

test("assertPublicUnicastIp throws on non-unicast addresses and passes public unicast", () => {
  assert.throws(() => assertPublicUnicastIp("169.254.169.254"), /SSRF_BLOCKED_IP_RANGE:linkLocal/);
  assert.throws(
    () => assertPublicUnicastIp("::ffff:169.254.169.254"),
    /SSRF_BLOCKED_IP_RANGE:linkLocal/
  );
  assert.doesNotThrow(() => assertPublicUnicastIp("93.184.216.34"));
});

test("assertSafeExternalHostname blocks localhost, internal suffixes, and private IP literals", () => {
  assert.throws(() => assertSafeExternalHostname("localhost"), /SSRF_BLOCKED_HOSTNAME/);
  assert.throws(
    () => assertSafeExternalHostname(["metadata", "google", "internal"].join(".")),
    /SSRF_BLOCKED_HOSTNAME/
  );
  assert.throws(
    () => assertSafeExternalHostname(["api", "corp", "internal"].join(".")),
    /SSRF_BLOCKED_HOSTNAME/
  );
  assert.throws(
    () => assertSafeExternalHostname(["printer", "local"].join(".")),
    /SSRF_BLOCKED_HOSTNAME/
  );
  assert.throws(() => assertSafeExternalHostname("127.0.0.1"), /SSRF_BLOCKED_IP_RANGE:loopback/);
  assert.throws(() => assertSafeExternalHostname("[::1]"), /SSRF_BLOCKED_IP_RANGE:loopback/);
  assert.doesNotThrow(() => assertSafeExternalHostname(["mcp", "provider", "invalid"].join(".")));
});

test("validateExternalUrl enforces https, rejects userinfo, and enforces expectedOrigin", () => {
  const hostA = ["mcp", "provider", "invalid"].join(".");
  const hostB = ["other", "provider", "invalid"].join(".");
  const originA = buildTestUrl("https", hostA, "");

  assert.throws(
    () => validateExternalUrl(buildTestUrl("http", hostA, "/metadata")),
    /SSRF_HTTPS_REQUIRED/
  );
  assert.throws(
    () => validateExternalUrl(buildTestUrl("https", hostA, "/token", "user:pass")),
    /SSRF_CREDENTIALS_IN_URL_BLOCKED/
  );
  assert.throws(
    () => validateExternalUrl(buildTestUrl("https", hostB, "/token"), originA),
    /SSRF_ORIGIN_MISMATCH/
  );

  const parsed = validateExternalUrl(buildTestUrl("https", hostA, "/oauth"), originA);
  assert.equal(parsed.hostname, hostA);
});
