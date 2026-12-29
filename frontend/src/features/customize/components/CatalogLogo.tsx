import React, { type ReactNode } from "react";
import { CATALOG_BRAND_ICONS, CATALOG_IMAGE_LOGOS } from "./catalogLogoMarks";
import {
  siAsana,
  siAtlassian,
  siCloudflare,
  siDatadog,
  siFigma,
  siGithub,
  siGitlab,
  siGmail,
  siGooglecalendar,
  siGoogledocs,
  siGoogledrive,
  siGooglesheets,
  siGoogleslides,
  siHubspot,
  siHuggingface,
  siJira,
  siLinear,
  siMongodb,
  siNetlify,
  siNotion,
  siPostgresql,
  siRedis,
  siRender,
  siSentry,
  siShopify,
  siSnowflake,
  siStripe,
  siSupabase,
  siVercel,
  type SimpleIcon,
} from "simple-icons";
import {
  BarChart3,
  BookOpen,
  Calendar,
  Cloud,
  Code2,
  Cpu,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GitBranch,
  Globe,
  HardDrive,
  Layers,
  Mail,
  MessageSquare,
  Palette,
  Presentation,
  Shield,
  Sparkles,
  Terminal,
  TrendingUp,
} from "lucide-react";

interface CatalogLogoProps {
  id: string;
  name: string;
  category?: string;
  size?: number;
}

/** Name patterns for servers added by hand (not from the catalog). */
const BRAND_ICONS: Array<{ match: RegExp; icon: SimpleIcon }> = [
  { match: /github/i, icon: siGithub },
  { match: /gitlab/i, icon: siGitlab },
  { match: /vercel/i, icon: siVercel },
  { match: /netlify/i, icon: siNetlify },
  { match: /cloudflare/i, icon: siCloudflare },
  { match: /render/i, icon: siRender },
  { match: /sentry/i, icon: siSentry },
  { match: /datadog/i, icon: siDatadog },
  { match: /notion/i, icon: siNotion },
  { match: /linear/i, icon: siLinear },
  { match: /figma/i, icon: siFigma },
  { match: /stripe/i, icon: siStripe },
  { match: /supabase/i, icon: siSupabase },
  { match: /postgres/i, icon: siPostgresql },
  { match: /mongodb/i, icon: siMongodb },
  { match: /redis/i, icon: siRedis },
  { match: /snowflake/i, icon: siSnowflake },
  { match: /gmail/i, icon: siGmail },
  { match: /gdrive|google-drive|google drive/i, icon: siGoogledrive },
  { match: /gdocs|google-docs|google docs/i, icon: siGoogledocs },
  { match: /gsheets|google-sheets|google sheets/i, icon: siGooglesheets },
  { match: /gslides|google-slides|google slides/i, icon: siGoogleslides },
  { match: /gcalendar|google-calendar|google calendar/i, icon: siGooglecalendar },
  { match: /atlassian/i, icon: siAtlassian },
  { match: /jira/i, icon: siJira },
  { match: /asana/i, icon: siAsana },
  { match: /hubspot/i, icon: siHubspot },
  { match: /shopify/i, icon: siShopify },
  { match: /hugging/i, icon: siHuggingface },
];

type LucideIcon = typeof Globe;

const ICON_RULES: Array<{ match: RegExp; icon: LucideIcon; tone: string }> = [
  // Plugins that run on no connector.
  { match: /deep-researcher|research/i, icon: Globe, tone: "bg-sky-700 text-white" },
  { match: /executive-brief|brief/i, icon: FileText, tone: "bg-neutral-800 text-white" },
  { match: /github|gitlab|bitbucket|git/i, icon: GitBranch, tone: "bg-neutral-900 text-white" },
  {
    match: /vercel|netlify|cloudflare|render|aws|gcp|azure|cloud/i,
    icon: Cloud,
    tone: "bg-sky-600 text-white",
  },
  {
    match: /sentry|datadog|semgrep|snyk|security|auth/i,
    icon: Shield,
    tone: "bg-purple-700 text-white",
  },
  {
    match: /postgres|mysql|sqlite|mongo|redis|supabase|neon|snowflake|bigquery|data/i,
    icon: Database,
    tone: "bg-emerald-700 text-white",
  },
  { match: /gmail|mail|resend|sendgrid|postmark/i, icon: Mail, tone: "bg-red-600 text-white" },
  {
    match: /slack|discord|gchat|google-chat|intercom|zendesk|chat/i,
    icon: MessageSquare,
    tone: "bg-indigo-600 text-white",
  },
  {
    match: /gdrive|google-drive|dropbox|box|drive/i,
    icon: HardDrive,
    tone: "bg-blue-600 text-white",
  },
  {
    match: /gdocs|google-docs|notion|confluence|wiki|docs|context7|deepwiki/i,
    icon: BookOpen,
    tone: "bg-neutral-800 text-white",
  },
  {
    match: /gsheets|google-sheets|airtable|excel|sheet/i,
    icon: FileSpreadsheet,
    tone: "bg-emerald-600 text-white",
  },
  { match: /gslides|google-slides|slide/i, icon: Presentation, tone: "bg-amber-500 text-white" },
  {
    match: /gcalendar|google-calendar|cal|schedule/i,
    icon: Calendar,
    tone: "bg-blue-600 text-white",
  },
  {
    match: /linear|jira|asana|monday|trello|clickup|gtasks|google-tasks|project/i,
    icon: FolderKanban,
    tone: "bg-indigo-600 text-white",
  },
  { match: /figma|canva|design|ui/i, icon: Palette, tone: "bg-rose-500 text-white" },
  {
    match: /stripe|shopify|paypal|square|payment|commerce/i,
    icon: CreditCard,
    tone: "bg-indigo-600 text-white",
  },
  {
    match: /posthog|mixpanel|amplitude|analytics|hubspot|salesforce|crm/i,
    icon: BarChart3,
    tone: "bg-orange-600 text-white",
  },
  {
    match: /hugging|openai|anthropic|gemini|ai|ml/i,
    icon: Sparkles,
    tone: "bg-violet-600 text-white",
  },
  {
    match: /terminal|cli|shell|docker|kubernetes/i,
    icon: Terminal,
    tone: "bg-neutral-800 text-white",
  },
  { match: /code|dev|api/i, icon: Code2, tone: "bg-neutral-900 text-white" },
];

const CATEGORY_FALLBACK: Array<{ match: RegExp; icon: LucideIcon; tone: string }> = [
  { match: /developer/i, icon: Code2, tone: "bg-neutral-900 text-white" },
  { match: /docs|knowledge/i, icon: FileText, tone: "bg-neutral-800 text-white" },
  { match: /project/i, icon: FolderKanban, tone: "bg-indigo-600 text-white" },
  { match: /design/i, icon: Palette, tone: "bg-rose-500 text-white" },
  { match: /data|database/i, icon: Database, tone: "bg-emerald-700 text-white" },
  { match: /payment|commerce/i, icon: CreditCard, tone: "bg-indigo-600 text-white" },
  { match: /analytics/i, icon: TrendingUp, tone: "bg-orange-600 text-white" },
  { match: /communication|sales|crm/i, icon: MessageSquare, tone: "bg-blue-600 text-white" },
  { match: /files|automation/i, icon: Layers, tone: "bg-sky-600 text-white" },
  { match: /google/i, icon: Globe, tone: "bg-blue-600 text-white" },
];

function isDarkMonochromeHex(hex: string): boolean {
  const clean = hex.replace(/^#/, "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.25 && max - min < 64;
}

export function CatalogLogo({ id, name, category = "", size = 32 }: CatalogLogoProps): ReactNode {
  const logoId = id;
  const haystack = `${id} ${name}`;
  const image = CATALOG_IMAGE_LOGOS[logoId];
  const brand =
    CATALOG_BRAND_ICONS[logoId] ??
    (image ? undefined : BRAND_ICONS.find((b) => b.match.test(haystack))?.icon);
  const iconSize = Math.max(20, Math.round(size * 0.78));

  if (image) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[8px]"
      >
        <img
          src={image}
          alt=""
          width={Math.round(size * 0.86)}
          height={Math.round(size * 0.86)}
          loading="lazy"
          decoding="async"
          className="object-contain"
        />
      </span>
    );
  }

  if (brand) {
    const isMonoDark = isDarkMonochromeHex(brand.hex);
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`inline-flex shrink-0 items-center justify-center rounded-[8px] ${
          isMonoDark ? "text-[var(--text-strong,#161616)]" : ""
        }`}
      >
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill={isMonoDark ? "currentColor" : `#${brand.hex}`}
          role="img"
          aria-label={brand.title}
        >
          <path d={brand.path} />
        </svg>
      </span>
    );
  }

  const matched =
    ICON_RULES.find((r) => r.match.test(haystack)) ??
    CATEGORY_FALLBACK.find((r) => r.match.test(category));

  const Icon = matched?.icon ?? Cpu;
  const tone = matched?.tone ?? "bg-neutral-800 text-white";

  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, color: "#ffffff" }}
      className={`inline-flex shrink-0 items-center justify-center rounded-xl ${tone}`}
    >
      <Icon size={iconSize} strokeWidth={1.9} />
    </span>
  );
}
