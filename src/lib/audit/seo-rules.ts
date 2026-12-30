import type { SeoData } from "./types";

export type CheckStatus = "pass" | "warn" | "fail";
export type CheckCategory = "search" | "social" | "crawl";

export type SeoCheck = {
  id: string;
  category: CheckCategory;
  status: CheckStatus;
  title: string;
  detail: string;
};

export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 160;

export function runSeoChecks(seo: SeoData): SeoCheck[] {
  return [
    checkTitle(seo),
    checkDescription(seo),
    checkH1(seo),
    checkCanonical(seo),
    checkRobotsMeta(seo),
    checkViewport(seo),
    checkLang(seo),
    checkJsonLd(seo),
    checkOgTags(seo),
    checkTwitterCard(seo),
    checkRobotsTxt(seo),
    checkSitemap(seo),
    checkRedirects(seo),
  ];
}

function checkTitle(seo: SeoData): SeoCheck {
  const title = seo.title;
  if (!title) {
    return { id: "title", category: "search", status: "fail", title: "Missing page title", detail: "Add a <title> tag. It's the blue link in Google results." };
  }
  if (title.length > TITLE_MAX) {
    return { id: "title", category: "search", status: "warn", title: "Title is too long", detail: `${title.length} characters. Google shows about ${TITLE_MAX}, so the end may be cut off.` };
  }
  return { id: "title", category: "search", status: "pass", title: "Good page title", detail: `${title.length} characters.` };
}

function checkH1(seo: SeoData): SeoCheck {
  const count = seo.headings?.h1?.length ?? 0;
  if (count === 0) {
    return { id: "h1", category: "search", status: "fail", title: "No H1 heading", detail: "Add one <h1> that says what the page is about." };
  }
  if (count > 1) {
    return { id: "h1", category: "search", status: "warn", title: "More than one H1", detail: `${count} H1 headings found. Use exactly one.` };
  }
  return { id: "h1", category: "search", status: "pass", title: "One H1 heading", detail: seo.headings.h1[0] };
}

function checkDescription(seo: SeoData): SeoCheck {
  const description = seo.metaDescription;
  if (!description) {
    return { id: "description", category: "search", status: "fail", title: "Missing meta description", detail: "Add a meta description. It's the grey text under the link in Google results." };
  }
  if (description.length > DESCRIPTION_MAX) {
    return { id: "description", category: "search", status: "warn", title: "Description is too long", detail: `${description.length} characters. Google shows about ${DESCRIPTION_MAX}, so the end may be cut off.` };
  }
  return { id: "description", category: "search", status: "pass", title: "Good meta description", detail: `${description.length} characters.` };
}

function checkCanonical(seo: SeoData): SeoCheck {
  if (!seo.canonical) {
    return { id: "canonical", category: "search", status: "warn", title: "No canonical URL", detail: 'Add <link rel="canonical"> so Google knows which version of this page to index.' };
  }
  return { id: "canonical", category: "search", status: "pass", title: "Canonical URL set", detail: seo.canonical };
}

function checkRobotsMeta(seo: SeoData): SeoCheck {
  const robots = seo.robotsMeta ?? "";
  if (/\bnoindex\b/i.test(robots)) {
    return { id: "robots-meta", category: "search", status: "fail", title: "Page is blocked from search (noindex)", detail: `The robots meta tag says "${robots}". Google will not show this page. Remove noindex if that's not what you want.` };
  }
  return { id: "robots-meta", category: "search", status: "pass", title: "Page can be indexed", detail: robots ? `The robots meta tag says "${robots}".` : "No robots meta tag, so search engines can index the page." };
}

function checkViewport(seo: SeoData): SeoCheck {
  if (!seo.hasViewport) {
    return { id: "viewport", category: "search", status: "fail", title: "No viewport tag", detail: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">. Without it, phones show a tiny zoomed-out page.' };
  }
  return { id: "viewport", category: "search", status: "pass", title: "Viewport tag present", detail: "The page can adapt to phone screens." };
}

function checkLang(seo: SeoData): SeoCheck {
  if (!seo.lang) {
    return { id: "lang", category: "search", status: "warn", title: "No page language", detail: 'Add a lang attribute, like <html lang="en">. It helps search engines and screen readers.' };
  }
  return { id: "lang", category: "search", status: "pass", title: "Page language set", detail: `lang="${seo.lang}".` };
}

function checkJsonLd(seo: SeoData): SeoCheck {
  const broken = seo.jsonLd?.invalidBlocks ?? 0;
  const types = seo.jsonLd?.types ?? [];
  if (broken > 0) {
    return { id: "json-ld", category: "search", status: "fail", title: "Broken structured data", detail: `${broken} JSON-LD block${broken === 1 ? "" : "s"} could not be read. Google will ignore ${broken === 1 ? "it" : "them"}. Check the JSON for typos.` };
  }
  if (types.length === 0) {
    return { id: "json-ld", category: "search", status: "warn", title: "No structured data", detail: "Add JSON-LD (for example Organization or WebSite) so Google can show richer results." };
  }
  return { id: "json-ld", category: "search", status: "pass", title: "Structured data found", detail: types.join(", ") };
}

function checkOgTags(seo: SeoData): SeoCheck {
  const hasTitle = Boolean(seo.openGraph?.title);
  const hasImage = Boolean(seo.openGraph?.image);
  if (!hasTitle || !hasImage) {
    const missing = [!hasTitle && "og:title", !hasImage && "og:image"].filter(Boolean).join(" and ");
    return { id: "og-tags", category: "social", status: "warn", title: "Social preview is incomplete", detail: `Missing ${missing}. Links shared on WhatsApp, LinkedIn and Facebook may look plain.` };
  }
  return { id: "og-tags", category: "social", status: "pass", title: "Social preview tags present", detail: "og:title and og:image are set." };
}

function checkTwitterCard(seo: SeoData): SeoCheck {
  if (!seo.twitter?.card) {
    return { id: "twitter-card", category: "social", status: "warn", title: "No Twitter/X card", detail: 'Add <meta name="twitter:card" content="summary_large_image"> for a bigger preview on X.' };
  }
  return { id: "twitter-card", category: "social", status: "pass", title: "Twitter/X card present", detail: `twitter:card is "${seo.twitter.card}".` };
}

function checkRobotsTxt(seo: SeoData): SeoCheck {
  if (!seo.robotsTxt?.found) {
    return { id: "robots-txt", category: "crawl", status: "warn", title: "No robots.txt", detail: "Add /robots.txt to tell crawlers where they may go and where your sitemap is." };
  }
  return { id: "robots-txt", category: "crawl", status: "pass", title: "robots.txt found", detail: "Crawlers can read your crawl rules." };
}

function checkSitemap(seo: SeoData): SeoCheck {
  if (!seo.sitemapFound) {
    return { id: "sitemap", category: "crawl", status: "warn", title: "No sitemap", detail: "Add a sitemap.xml so search engines can find all your pages." };
  }
  return { id: "sitemap", category: "crawl", status: "pass", title: "Sitemap found", detail: "Search engines can discover your pages from it." };
}

function checkRedirects(seo: SeoData): SeoCheck {
  const count = seo.fetch?.redirects?.length ?? 0;
  if (count > 0) {
    const ms = seo.fetch?.redirectMs;
    const cost = typeof ms === "number" ? `, costing ${ms} ms` : "";
    return { id: "redirects", category: "crawl", status: "warn", title: "The page redirects", detail: `${count} redirect${count === 1 ? "" : "s"} before the final page${cost}. Link straight to the final URL.` };
  }
  return { id: "redirects", category: "crawl", status: "pass", title: "No redirects", detail: "The URL loads directly." };
}
