import type { RoadmapNodeGuide, RoleNodeGuideMap } from "./types";

export type {
  RoadmapFreeResource,
  RoadmapNodeGuide,
  RoadmapResourceKind,
  RoleNodeGuideMap,
} from "./types";

type GuideModuleLoader = () => Promise<{ default: RoleNodeGuideMap }>;

// Vite rewrites `import.meta.glob(...)` into a static loader map at build time;
// `import.meta.glob` itself never exists at runtime, so it cannot be the guard.
// `import.meta.env` is present under Vite and absent under plain Node test runs.
const guideLoaders: Record<string, GuideModuleLoader> = import.meta.env
  ? import.meta.glob<{ default: RoleNodeGuideMap }>("./*.json")
  : {};

const guideCache = new Map<string, RoleNodeGuideMap | null>();
const inflightLoads = new Map<string, Promise<RoleNodeGuideMap | null>>();

export function normalizeNodeGuideKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getCachedRoleNodeGuides(roadmapId?: string | null): RoleNodeGuideMap | null {
  if (!roadmapId) return null;
  return guideCache.get(roadmapId) ?? null;
}

export async function loadRoleNodeGuides(
  roadmapId?: string | null
): Promise<RoleNodeGuideMap | null> {
  if (!roadmapId) return null;
  if (guideCache.has(roadmapId)) {
    return guideCache.get(roadmapId) ?? null;
  }
  const pending = inflightLoads.get(roadmapId);
  if (pending) return pending;

  const loader = guideLoaders[`./${roadmapId}.json`];
  if (!loader) {
    guideCache.set(roadmapId, null);
    return null;
  }

  const loadPromise = loader()
    .then((mod) => {
      const data = mod?.default ?? null;
      guideCache.set(roadmapId, data);
      return data;
    })
    .catch(() => {
      guideCache.set(roadmapId, null);
      return null;
    })
    .finally(() => {
      inflightLoads.delete(roadmapId);
    });

  inflightLoads.set(roadmapId, loadPromise);
  return loadPromise;
}

export function resolveNodeGuide(
  guides: RoleNodeGuideMap | null | undefined,
  topicId: string,
  topicTitle?: string
): RoadmapNodeGuide | null {
  if (!guides) return null;
  if (guides[topicId]) return guides[topicId];
  const normalizedId = normalizeNodeGuideKey(topicId);
  if (normalizedId && guides[normalizedId]) return guides[normalizedId];
  if (topicTitle) {
    const normalizedTitle = normalizeNodeGuideKey(topicTitle);
    if (normalizedTitle && guides[normalizedTitle]) return guides[normalizedTitle];
  }
  return null;
}
