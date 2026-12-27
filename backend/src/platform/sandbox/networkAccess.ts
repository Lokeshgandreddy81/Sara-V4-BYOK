import { assertSafeExternalHostname } from "../security/safeFetch.js";

/*
 * What commands may reach on the internet: the sites that packages come from, and those that the
 * user has allowed for the command. The same rule holds wherever commands run.
 */

/** Where npm and pip get packages. No question is asked about these. */
export const PACKAGE_SITES: readonly string[] = [
  "registry.npmjs.org",
  "pypi.org",
  "files.pythonhosted.org",
];

const MAX_SITES = 5;
/** As much as the question to the user shows. A site that is cut off could not be judged. */
const MAX_SITES_CHARS = 120;
const HOST_NAME = /^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

function hostNameOf(site: string): string | null {
  const address = site.includes("://") ? site : `https://${site}`;
  if (!URL.canParse(address)) return null;
  const host = new URL(address).hostname.replace(/\.$/, "");
  if (!HOST_NAME.test(host)) return null;
  try {
    assertSafeExternalHostname(host);
    return host;
  } catch {
    return null;
  }
}

/** The sites that a call of `Bash` names, apart from those for packages. Throws on a wrong one. */
export function sitesOf(input: Record<string, unknown>): string[] {
  const given = input["sites"] ?? [];
  const named = Array.isArray(given) ? given.map(String) : String(given).split(/[\s,]+/);
  const sites = new Set<string>();
  for (const site of named.map((name) => name.trim()).filter(Boolean)) {
    const host = hostNameOf(site);
    if (!host) {
      throw new Error(
        `'${site.slice(0, 100)}' cannot be used in sites. Name each host on its own, such as github.com, without * and without IP addresses.`
      );
    }
    if (!PACKAGE_SITES.includes(host)) sites.add(host);
  }
  if (sites.size > MAX_SITES || [...sites].join(", ").length > MAX_SITES_CHARS) {
    throw new Error(`A command can name ${MAX_SITES} sites at most, and only with short names.`);
  }
  return [...sites].sort();
}

const BLOCKED_NETWORK =
  /could ?n[o']t resolve|temporary failure in name resolution|name or service not known|nodename nor servname|getaddrinfo|ENOTFOUND|EAI_AGAIN|ENETUNREACH|network is unreachable|failed to establish a new connection|CONNECT tunnel failed|tunnel connection failed|proxy (?:error|response)|SSL_ERROR_SYSCALL|connection reset by peer|ECONNRESET|unable to access 'http/i;

/** What to tell a model whose command failed and looks as if it could not reach a site. */
export const networkHint = (output: string): string =>
  BLOCKED_NETWORK.test(output)
    ? "\n[Commands only reach the package sites of npm and Python. If this one needs another, run it again and name the host in sites. The user is asked about it.]"
    : "";
