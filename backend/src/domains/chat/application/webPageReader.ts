import { readPdfText } from "../../../platform/pdf/pdfText.js";
import { safeFetchExternal, type SafeFetchOptions } from "../../../platform/security/safeFetch.js";
import { readPageText } from "./webPageText.js";

export interface WebPage {
  /** Where the page was found, after any redirects within its site. */
  url: string;
  title: string;
  text: string;
  links: string[];
  /** The page is longer than what was read. */
  isCut: boolean;
}

/** A page that could not be read, in words for the model. */
export class WebPageError extends Error {}

type PageResponse = Awaited<ReturnType<typeof safeFetchExternal>>;
type FetchPage = (url: string, options: SafeFetchOptions) => Promise<PageResponse>;

const TIMEOUT_MS = 20_000;
const MAX_PAGE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 100_000;
const MAX_REDIRECTS = 5;
/** Below this, a page with scripts most likely shows its text only in a browser. */
const FEW_CHARS = 50;

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; PageReader/1.0)",
  Accept: "text/markdown, text/html;q=0.9, text/plain;q=0.8, application/pdf;q=0.7, */*;q=0.1",
  "Accept-Language": "en, *;q=0.5",
};

/**
 * Opens a public web page or PDF and returns its text. Sara's server makes the request, so private and
 * internal addresses are refused, also when a public name or a redirect leads to one.
 */
export async function readWebPage(
  rawUrl: string,
  signal: AbortSignal,
  fetchPage: FetchPage = safeFetchExternal
): Promise<WebPage> {
  let url = parsePageUrl(rawUrl);
  const deadline = AbortSignal.timeout(TIMEOUT_MS);
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const response = await fetchPage(url.href, {
        redirect: "manual",
        // `readBytes` keeps the start of a page that is too long, instead of refusing it.
        maxResponseBytes: Infinity,
        headers: HEADERS,
        signal: AbortSignal.any([signal, deadline]),
      });
      const location = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !location) {
        return await readResponse(url, response, signal);
      }
      await response.body?.cancel();
      const next = parsePageUrl(new URL(location, url).href);
      // The user may have allowed this site only, so another one is asked for by name.
      if (siteOf(next) !== siteOf(url)) {
        throw new WebPageError(`${url.href} moved to ${next.href}. Open that address instead.`);
      }
      url = next;
    }
    throw new WebPageError(`${url.host} keeps redirecting, so the page could not be opened.`);
  } catch (error) {
    if (error instanceof WebPageError || signal.aborted) throw error;
    if (deadline.aborted) {
      throw new WebPageError(`${url.host} did not answer within ${TIMEOUT_MS / 1_000} seconds.`);
    }
    throw new WebPageError(
      isBlockedAddress(error)
        ? `${url.host} is a private or internal address, which Sara does not open.`
        : `${url.host} could not be reached.`
    );
  }
}

/** Plain `http` addresses are opened securely, and an address may come without `https://`. */
export function parsePageUrl(raw: string): URL {
  const text = raw.trim();
  const address = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol === "http:") url.protocol = "https:";
  if (url?.protocol !== "https:" || url.port || url.username || url.password) {
    throw new WebPageError(`"${text.slice(0, 200)}" is not the address of a public web page.`);
  }
  url.hash = "";
  return url;
}

export function siteOf(url: URL): string {
  return url.hostname.replace(/^www\./, "");
}

/** `fetch` wraps the reason for a refused connection, sometimes more than once. */
function isBlockedAddress(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause.message.startsWith("SSRF_")) return true;
  }
  return false;
}

async function readResponse(
  url: URL,
  response: PageResponse,
  signal: AbortSignal
): Promise<WebPage> {
  if (response.status !== 200) {
    await response.body?.cancel();
    const status = `${response.status} ${response.statusText}`.trim();
    const hint =
      response.status === 403 || response.status === 429 || response.status === 503
        ? " Try another source or rely on search snippets instead of retrying this URL."
        : "";
    throw new WebPageError(`${url.host} answered "${status}" instead of the page.${hint}`);
  }
  const [type = "", ...parameters] = (response.headers.get("content-type") ?? "text/html")
    .toLowerCase()
    .split(";")
    .map((part) => part.trim());
  if (
    type === "application/pdf" ||
    (type.endsWith("/octet-stream") && /\.pdf$/i.test(url.pathname))
  )
    return readPdf(url, response, signal);
  const isHtml = type === "text/html" || type === "application/xhtml+xml";
  if (!isHtml && !/^text\/|[/+](?:json|xml|yaml|javascript)$/.test(type)) {
    await response.body?.cancel();
    throw new WebPageError(`${url.href} is a file of type ${type}, not a page of text.`);
  }

  const { bytes, isCut } = await readBytes(response.body, MAX_PAGE_BYTES);
  const charset = parameters.find((part) => part.startsWith("charset="))?.slice(8);
  const source = decode(bytes, charset?.replace(/"/g, ""));
  const page = isHtml ? readPageText(source, url.href) : { title: "", text: source, links: [] };
  if (isHtml && page.text.length < FEW_CHARS && /<script/i.test(source)) {
    page.text = `${page.text}\n\n[This page builds its text in the browser, so most of it is missing here.]`;
  }
  return {
    url: url.href,
    title: page.title,
    text: page.text.slice(0, MAX_TEXT_CHARS).trim(),
    links: page.links,
    isCut: isCut || page.text.length > MAX_TEXT_CHARS,
  };
}

async function readPdf(url: URL, response: PageResponse, signal: AbortSignal): Promise<WebPage> {
  const { bytes, isCut: isTooLarge } = await readBytes(response.body, MAX_PDF_BYTES);
  if (isTooLarge) {
    throw new WebPageError(
      `${url.href} is a PDF of more than ${MAX_PDF_BYTES / 1024 / 1024} MB, too large to open here.`
    );
  }
  const pdf = await readPdfText(bytes, { maxChars: MAX_TEXT_CHARS, signal }).catch(() => {
    signal.throwIfAborted();
    throw new WebPageError(`${url.href} is a PDF that can't be opened.`);
  });
  const text = pdf.pages
    .map((page, index) => (page ? `[Page ${index + 1}]\n${page}` : ""))
    .filter(Boolean)
    .join("\n\n");
  return {
    url: url.href,
    title: pdf.title,
    text:
      text.slice(0, MAX_TEXT_CHARS) ||
      `[This PDF has no text, only pictures. Number of pages: ${pdf.pageCount}.]`,
    links: [],
    isCut: pdf.pages.length < pdf.pageCount || text.length > MAX_TEXT_CHARS,
  };
}

/** Counts what arrives, unpacked, because a site can send more than it announces. */
async function readBytes(
  body: PageResponse["body"],
  maxBytes: number
): Promise<{ bytes: Uint8Array; isCut: boolean }> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (body ?? []) as AsyncIterable<Uint8Array>) {
    chunks.push(chunk);
    size += chunk.byteLength;
    if (size > maxBytes) break;
  }
  return {
    bytes: Buffer.concat(chunks, Math.min(size, maxBytes)),
    isCut: size > maxBytes,
  };
}

function decode(bytes: Uint8Array, declared: string | undefined): string {
  const start = Buffer.from(bytes.subarray(0, 2_048)).toString("latin1");
  const charset = declared || /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(start)?.[1];
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
