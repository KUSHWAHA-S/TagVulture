// The data contract between the audit-url function (writer) and the app (reader).
// Change the shape here only — both sides import these types.

export type SeoTags = {
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  robotsMeta: string | null;
  lang: string | null;
  hasViewport: boolean;
  headings: { h1: string[]; h2Count: number; h3Count: number };
  openGraph: { title: string | null; description: string | null; image: string | null; type: string | null };
  twitter: { card: string | null; title: string | null; image: string | null };
  jsonLd: { types: string[]; invalidBlocks: number };
  framework: { nextjs: boolean };
};

export type SiteFiles = {
  robotsTxt: { found: boolean; sitemaps: string[] };
  sitemapFound: boolean;
};

export type FetchInfo = {
  finalUrl: string;
  status: number;
  ttfbMs: number;
  redirectMs: number;
  redirects: string[];
};

export type SeoData = { fetch: FetchInfo } & SeoTags & SiteFiles;

export type Strategy = "mobile" | "desktop";

export type PageSpeedResult = {
  strategy: Strategy;
  score: number | null; // 0–100
  lab: { lcpMs: number | null; cls: number | null; tbtMs: number | null };
  field: { lcpMs: number | null; inpMs: number | null; cls: number | null; ttfbMs: number | null } | null;
  fieldScope: "page" | "origin" | null;
};

export type VitalsResult = { data: PageSpeedResult | null; error: string | null };

export type VitalsData = { mobile: VitalsResult; desktop: VitalsResult };