import type { ReactNode } from "react";

interface CatalogLogoProps {
  id: string;
  name: string;
  size?: number;
}

const BRAND_COLORS: Record<string, { bg: string; fg: string; label: string }> = {
  github: { bg: "bg-neutral-900", fg: "text-white", label: "GH" },
  gitlab: { bg: "bg-orange-600", fg: "text-white", label: "GL" },
  slack: { bg: "bg-purple-700", fg: "text-white", label: "SL" },
  notion: { bg: "bg-neutral-900", fg: "text-white", label: "N" },
  linear: { bg: "bg-indigo-600", fg: "text-white", label: "LN" },
  figma: { bg: "bg-rose-500", fg: "text-white", label: "FG" },
  stripe: { bg: "bg-indigo-600", fg: "text-white", label: "ST" },
  supabase: { bg: "bg-emerald-600", fg: "text-white", label: "SB" },
  vercel: { bg: "bg-neutral-900", fg: "text-white", label: "▲" },
  cloudflare: { bg: "bg-orange-500", fg: "text-white", label: "CF" },
  sentry: { bg: "bg-purple-800", fg: "text-white", label: "SN" },
  postgres: { bg: "bg-sky-700", fg: "text-white", label: "PG" },
  postgresql: { bg: "bg-sky-700", fg: "text-white", label: "PG" },
  gmail: { bg: "bg-red-600", fg: "text-white", label: "GM" },
  gdrive: { bg: "bg-blue-600", fg: "text-white", label: "GD" },
  "google-drive": { bg: "bg-blue-600", fg: "text-white", label: "GD" },
  gdocs: { bg: "bg-blue-500", fg: "text-white", label: "DO" },
  "google-docs": { bg: "bg-blue-500", fg: "text-white", label: "DO" },
  gsheets: { bg: "bg-emerald-600", fg: "text-white", label: "SH" },
  "google-sheets": { bg: "bg-emerald-600", fg: "text-white", label: "SH" },
  gslides: { bg: "bg-amber-500", fg: "text-white", label: "SL" },
  "google-slides": { bg: "bg-amber-500", fg: "text-white", label: "SL" },
  gcalendar: { bg: "bg-blue-600", fg: "text-white", label: "CA" },
  "google-calendar": { bg: "bg-blue-600", fg: "text-white", label: "CA" },
  gtasks: { bg: "bg-blue-500", fg: "text-white", label: "TK" },
  "google-tasks": { bg: "bg-blue-500", fg: "text-white", label: "TK" },
  gchat: { bg: "bg-emerald-600", fg: "text-white", label: "GC" },
  "google-chat": { bg: "bg-emerald-600", fg: "text-white", label: "GC" },
  atlassian: { bg: "bg-blue-700", fg: "text-white", label: "AT" },
  jira: { bg: "bg-blue-600", fg: "text-white", label: "JR" },
  asana: { bg: "bg-rose-500", fg: "text-white", label: "AS" },
  hubspot: { bg: "bg-orange-600", fg: "text-white", label: "HS" },
  shopify: { bg: "bg-emerald-700", fg: "text-white", label: "SP" },
  twilio: { bg: "bg-red-600", fg: "text-white", label: "TW" },
  datadog: { bg: "bg-purple-700", fg: "text-white", label: "DD" },
  snowflake: { bg: "bg-sky-500", fg: "text-white", label: "SF" },
  mongodb: { bg: "bg-emerald-700", fg: "text-white", label: "MG" },
  redis: { bg: "bg-red-600", fg: "text-white", label: "RD" },
};

function initialsFor(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CatalogLogo({ id, name, size = 32 }: CatalogLogoProps): ReactNode {
  const key = id.toLowerCase();
  const matched =
    BRAND_COLORS[key] ??
    Object.entries(BRAND_COLORS).find(([prefix]) => key.includes(prefix))?.[1];

  const bg = matched?.bg ?? "bg-neutral-100 border border-neutral-200";
  const fg = matched?.fg ?? "text-neutral-700";
  const label = matched?.label ?? initialsFor(name);

  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl text-[11px] font-semibold tracking-tight ${bg} ${fg}`}
    >
      {label}
    </span>
  );
}
