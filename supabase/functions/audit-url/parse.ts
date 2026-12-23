import { parseHTML } from "linkedom";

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

export function parseSeo(html: string, pageUrl: string): SeoTags {
  const { document } = parseHTML(html);

  const meta = (selector: string) =>
    document.querySelector(selector)?.getAttribute("content")?.trim() || null;
  const clean = (value: string | null | undefined) =>
    value?.replace(/\s+/g, " ").trim() || null;
  const absolute = (value: string | null) => {
    if (!value) return null;
    try {
      return new URL(value, pageUrl).toString();
    } catch {
      return null;
    }
  };

  const jsonLdTypes: string[] = [];
  let invalidBlocks = 0;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      collectTypes(JSON.parse(script.textContent ?? ""), jsonLdTypes);
    } catch {
      invalidBlocks++;
    }
  }

  return {
    title: clean(document.querySelector("title")?.textContent),
    metaDescription: meta('meta[name="description"]'),
    canonical: absolute(document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null),
    robotsMeta: meta('meta[name="robots"]'),
    lang: document.documentElement?.getAttribute("lang") || null,
    hasViewport: document.querySelector('meta[name="viewport"]') !== null,
    headings: {
      h1: [...document.querySelectorAll("h1")]
        .map((h) => clean(h.textContent))
        .filter((t): t is string => t !== null)
        .slice(0, 5)
        .map((t) => t.slice(0, 150)),
      h2Count: document.querySelectorAll("h2").length,
      h3Count: document.querySelectorAll("h3").length,
    },
    openGraph: {
      title: meta('meta[property="og:title"]'),
      description: meta('meta[property="og:description"]'),
      image: absolute(meta('meta[property="og:image"]')),
      type: meta('meta[property="og:type"]'),
    },
    twitter: {
      card: meta('meta[name="twitter:card"]'),
      title: meta('meta[name="twitter:title"]'),
      image: absolute(meta('meta[name="twitter:image"]')),
    },
    jsonLd: { types: [...new Set(jsonLdTypes)], invalidBlocks },
    framework: { nextjs: html.includes("__NEXT_DATA__") || html.includes("/_next/") },
  };
}

function collectTypes(node: unknown, out: string[]): void {
  if (Array.isArray(node)) {
    node.forEach((item) => collectTypes(item, out));
    return;
  }
  if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    const type = obj["@type"];
    if (typeof type === "string") out.push(type);
    if (Array.isArray(type)) type.forEach((t) => typeof t === "string" && out.push(t));
    if (obj["@graph"]) collectTypes(obj["@graph"], out);
  }
}


// linkedom: a fast, small HTML parser that gives you document.querySelector like in the browser. It's much safer than regex. Regex breaks on real-world HTML, for example with attributes in a different order or with extra spaces.
// meta(selector): a small helper. It finds a meta tag and returns its content trimmed, or null.
// clean(): removes extra spaces and new lines from text.
// absolute(): turns /images/og.png into https://site.com/images/og.png. The social preview card needs a full URL.
// H1 list: you keep the text (max 5, 150 characters each) because "missing H1" and "too many H1s" are common SEO issues. For H2/H3 you only need counts.
// JSON-LD: each script block is parsed with JSON.parse in a try. Broken JSON is counted as invalidBlocks, which is a real SEO bug worth showing users.
// collectTypes: JSON-LD comes in many shapes: one object, an array, @graph lists, or @type as an array. This function walks all of them and collects types like Organization or Product.
// new Set(...): removes duplicate types.
// framework.nextjs: Next.js pages contain __NEXT_DATA__ (Pages Router) or /_next/ paths (both routers). This powers your Next.js-specific fixes later.