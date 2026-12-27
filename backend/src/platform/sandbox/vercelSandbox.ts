import { Sandbox, type NetworkPolicy, type NetworkPolicyRule } from "@vercel/sandbox";
import { PACKAGE_SITES } from "./networkAccess.js";

const REMOTE_ROOT = "/vercel/sandbox";
export const REMOTE_WORKSPACE_DIR = `${REMOTE_ROOT}/workspace`;
export const REMOTE_SKILLS_DIR = `${REMOTE_ROOT}/mnt/skills`;

export const isVercel = (): boolean => process.env["VERCEL"] === "1";

/** The name of a chat's sandbox at Vercel, which keeps the chat's files between answers. */
const sandboxNameOf = (conversationId: string): string =>
  `openedup-${conversationId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`;

/** Packages can be fetched, but nothing can be sent to where they come from. */
const NO_UPLOADS: NetworkPolicyRule[] = [
  { match: { method: ["POST", "PUT", "PATCH", "DELETE"] }, response: { statusCode: 403 } },
];

/** Vercel allows everything unless it is given a list. */
const networkFor = (sites: readonly string[]): NetworkPolicy => ({
  allow: Object.fromEntries([
    ...PACKAGE_SITES.map((site) => [site, NO_UPLOADS]),
    ...sites.map((site) => [site, []]),
  ]),
});

/** A chat's sandbox that this server has used a moment ago. */
interface Machine {
  sandbox: Promise<Sandbox>;
  /** The sites that each running command needs. */
  needs: Set<readonly string[]>;
  /** Which sites are open now. Undefined while that is not certain. */
  open: string | undefined;
  /** Settles when the last change of the network has been made. */
  changed: Promise<void>;
  forgetting?: ReturnType<typeof setTimeout>;
}

/** How long a sandbox is used again without asking Vercel for it. */
const REUSE_MS = 60_000;
const machines = new Map<string, Machine>();

function machineOf(name: string): Machine {
  const known = machines.get(name);
  if (known) return known;
  const machine: Machine = {
    sandbox: Sandbox.getOrCreate({
      name,
      runtime: "node24",
      timeout: 5 * 60 * 1000,
      networkPolicy: networkFor([]),
      onCreate: async (sandbox) => {
        machine.open = "";
        await sandbox.fs.mkdir(REMOTE_WORKSPACE_DIR, { recursive: true });
      },
    }),
    needs: new Set(),
    open: undefined,
    changed: Promise.resolve(),
  };
  machines.set(name, machine);
  return machine;
}

function forget(name: string, machine: Machine): void {
  clearTimeout(machine.forgetting);
  if (machines.get(name) === machine) machines.delete(name);
}

/** Keeps a sandbox at hand for a while after its last use. */
function keep(name: string, machine: Machine): void {
  clearTimeout(machine.forgetting);
  if (machine.needs.size > 0) return;
  machine.forgetting = setTimeout(() => forget(name, machine), REUSE_MS).unref();
}

/** Opens exactly the sites that the running commands need. */
function limitNetwork(machine: Machine): Promise<void> {
  const change = async () => {
    const sandbox = await machine.sandbox;
    const sites = [...new Set([...machine.needs].flat())].sort();
    const wanted = sites.join(" ");
    if (machine.open === wanted) return;
    machine.open = undefined;
    await sandbox.update({ networkPolicy: networkFor(sites) });
    machine.open = wanted;
  };
  // One after the other, so that the last change is also the one that counts.
  machine.changed = machine.changed.then(change, change);
  return machine.changed;
}

/**
 * The chat's sandbox, with these sites within its reach until `close` is called. Fails if its
 * network cannot be limited: nothing may run in it then.
 */
export async function openSandboxFor(
  conversationId: string,
  sites: readonly string[]
): Promise<{ sandbox: Sandbox; close: () => Promise<void> }> {
  const name = sandboxNameOf(conversationId);
  for (let attempt = 1; ; attempt += 1) {
    const machine = machineOf(name);
    const need = [...sites];
    if (need.length > 0) machine.needs.add(need);
    try {
      await limitNetwork(machine);
      const sandbox = await machine.sandbox;
      keep(name, machine);
      return {
        sandbox,
        close: async () => {
          if (!machine.needs.delete(need)) return;
          keep(name, machine);
          // If this fails, the next command closes the network before it runs.
          await limitNetwork(machine).catch(() => undefined);
        },
      };
    } catch (error) {
      machine.needs.delete(need);
      // The one that was kept may be gone by now.
      forget(name, machine);
      if (attempt === 2) throw error;
    }
  }
}

export const openSandbox = async (conversationId: string): Promise<Sandbox> =>
  (await openSandboxFor(conversationId, [])).sandbox;

/** Starts opening the chat's sandbox, which takes a moment, for a tool that is about to need it. */
export function prepareSandbox(conversationId: string): void {
  // The tool itself tries again, and says what is wrong.
  if (isVercel()) openSandbox(conversationId).catch(() => undefined);
}

/** The chat's sandbox if it has one. Does not make one, which takes time and costs money. */
export const findSandbox = (conversationId: string): Promise<Sandbox | null> =>
  Sandbox.get({ name: sandboxNameOf(conversationId) }).catch(() => null);
