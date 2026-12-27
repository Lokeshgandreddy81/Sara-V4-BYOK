import { createHash } from "node:crypto";

/** Something a connected service offers to read, such as a file or a table. */
interface ServerResource {
  /** An address, or a pattern for addresses such as `file:///{path}`. */
  uri: string;
  name: string;
  mimeType?: string | undefined;
  description?: string | undefined;
}

/** What a connected service can do and has to read. */
export interface ServerOffer {
  tools: unknown[];
  /** Whether it keeps nothing between requests, so that each has to say what Sara can do. */
  isStateless: boolean;
  resources: ServerResource[];
}

type SendRequest = (method: string, params: Record<string, unknown>) => Promise<unknown>;

const MAX_LISTED_RESOURCES = 100;
/** How many resources the reading tool names, so that the model rarely has to ask for the list. */
const MAX_NAMED_RESOURCES = 20;

const oneLine = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim()
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : undefined;

function resourcesOf(reply: unknown, key: "resources" | "resourceTemplates"): ServerResource[] {
  const list = (reply as Record<string, unknown> | null)?.[key];
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_LISTED_RESOURCES).flatMap((raw: unknown) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const uri = item[key === "resources" ? "uri" : "uriTemplate"];
    if (typeof uri !== "string" || !uri) return [];
    return [
      {
        uri,
        name: oneLine(item["title"], 100) ?? oneLine(item["name"], 100) ?? uri,
        mimeType: oneLine(item["mimeType"], 60),
        description: oneLine(item["description"], 200),
      },
    ];
  });
}

const describeResource = ({ uri, name, mimeType, description }: ServerResource) =>
  `${uri} (${[name, mimeType].filter(Boolean).join(", ")})${description ? `: ${description}` : ""}`;

/** Asks for resources and for patterns of their addresses. A service may offer only one of them. */
export async function listResources(
  send: SendRequest,
  cursor?: string
): Promise<{ resources: ServerResource[]; nextCursor?: string | undefined }> {
  const [listed, templates] = await Promise.allSettled([
    send("resources/list", cursor ? { cursor } : {}),
    cursor ? Promise.resolve(null) : send("resources/templates/list", {}),
  ]);
  if (listed.status === "rejected" && templates.status === "rejected") throw listed.reason;
  const reply = listed.status === "fulfilled" ? listed.value : null;
  const next = (reply as Record<string, unknown> | null)?.["nextCursor"];
  return {
    resources: [
      ...resourcesOf(reply, "resources"),
      ...resourcesOf(
        templates.status === "fulfilled" ? templates.value : null,
        "resourceTemplates"
      ),
    ],
    nextCursor: typeof next === "string" && next ? next : undefined,
  };
}

/** The two tools that read what a service offers. None when it offers nothing. */
export function resourceTools(serverName: string, resources: readonly ServerResource[]) {
  if (resources.length === 0) return [];
  const named = resources.slice(0, MAX_NAMED_RESOURCES).map(describeResource);
  const isMore = resources.length > named.length;
  return [
    {
      name: "list_resources",
      description: `Lists what ${serverName} offers to read, with the address of each.`,
      inputSchema: {
        type: "object",
        properties: {
          cursor: { type: "string", description: "Where to go on, from an earlier call." },
        },
      },
      call: async (send: SendRequest, input: Record<string, unknown>) => {
        const cursor = typeof input["cursor"] === "string" ? input["cursor"] : undefined;
        const page = await listResources(send, cursor);
        const text = [
          ...page.resources.map(describeResource),
          ...(page.nextCursor ? [`[There is more. Go on with cursor ${page.nextCursor}.]`] : []),
        ].join("\n");
        return { content: [{ type: "text", text }] };
      },
    },
    {
      name: "read_resource",
      description: `Reads something that ${serverName} offers, by its address:\n${named.join("\n")}${isMore ? "\nlist_resources names the others." : ""}`,
      inputSchema: {
        type: "object",
        properties: {
          uri: {
            type: "string",
            description: "The address. Fill in the parts in braces, if it has any.",
          },
        },
        required: ["uri"],
      },
      call: async (send: SendRequest, input: Record<string, unknown>) => {
        const uri = typeof input["uri"] === "string" ? input["uri"].trim() : "";
        if (!uri) throw new Error("uri is required.");
        const reply = (await send("resources/read", { uri })) as Record<string, unknown>;
        const contents = Array.isArray(reply["contents"]) ? reply["contents"] : [];
        return { content: contents.map((resource: unknown) => ({ type: "resource", resource })) };
      },
    },
  ];
}

const OFFER_LIFETIME_MS = 10 * 60_000;
/** A service that cannot be reached must not hold up every message, but may soon be back. */
const FAILURE_LIFETIME_MS = 60_000;
const MAX_REMEMBERED = 300;

const remembered = new Map<string, { offer: ServerOffer | null; until: number }>();

/** Changes with the user, the service, and the access that the user gave to it. */
export function offerKey(account: string, ...parts: Array<string | boolean | undefined>): string {
  return createHash("sha256")
    .update(JSON.stringify([account, ...parts]))
    .digest("hex");
}

/** What a service offered lately, or null when it could not be reached. Undefined when not known. */
export function recallOffer(key: string | undefined): ServerOffer | null | undefined {
  const entry = key ? remembered.get(key) : undefined;
  return entry && entry.until > Date.now() ? entry.offer : undefined;
}

export function rememberOffer(key: string | undefined, offer: ServerOffer | null): void {
  if (!key) return;
  remembered.delete(key);
  remembered.set(key, {
    offer,
    until: Date.now() + (offer ? OFFER_LIFETIME_MS : FAILURE_LIFETIME_MS),
  });
  const oldest = remembered.keys().next().value;
  if (remembered.size > MAX_REMEMBERED && oldest) remembered.delete(oldest);
}

/** After a failed call, as the service may have changed its tools. */
export function forgetOffer(key: string | undefined): void {
  if (key) remembered.delete(key);
}
