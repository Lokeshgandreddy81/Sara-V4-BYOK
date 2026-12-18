import type { Request } from "express";

/**
 * The OAuth redirect target, if it is exactly this app's `returnPath` on the requesting origin:
 * HTTPS, or localhost outside production. Anything else could send a code to another site.
 */
export function appRedirectUri(
  req: Request,
  redirectUri: string,
  returnPath: string
): string | null {
  const origin = req.get("origin");
  if (!origin) return null;
  try {
    const target = new URL(redirectUri);
    const local = target.hostname === "localhost" || target.hostname === "127.0.0.1";
    if (target.origin !== origin || target.pathname + target.search !== returnPath || target.hash) {
      return null;
    }
    if (target.protocol !== "https:" && !(local && process.env["NODE_ENV"] !== "production")) {
      return null;
    }
    return target.toString();
  } catch {
    return null;
  }
}
