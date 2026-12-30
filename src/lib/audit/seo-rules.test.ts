import { describe, it, expect } from "vitest";
import { runSeoChecks, TITLE_MAX, DESCRIPTION_MAX } from "./seo-rules";
import type { SeoData } from "./types";

// A "perfect" page. Each test changes ONE thing.
function makeSeo(overrides: Partial<SeoData> = {}): SeoData {
  return {
    fetch: { finalUrl: "https://example.com/", status: 200, ttfbMs: 100, redirectMs: 0, redirects: [] },
    title: "Example title",
    metaDescription: "A good description.",
    canonical: "https://example.com/",
    robotsMeta: null,
    lang: "en",
    hasViewport: true,
    headings: { h1: ["Main heading"], h2Count: 2, h3Count: 1 },
    openGraph: { title: "OG", description: "OG desc", image: "https://example.com/og.png", type: "website" },
    twitter: { card: "summary_large_image", title: null, image: null },
    jsonLd: { types: ["Organization"], invalidBlocks: 0 },
    framework: { nextjs: false },
    robotsTxt: { found: true, sitemaps: ["https://example.com/sitemap.xml"] },
    sitemapFound: true,
    ...overrides,
  };
}

const findCheck = (seo: SeoData, id: string) => runSeoChecks(seo).find((c) => c.id === id);
const statusOf = (seo: SeoData, id: string) => findCheck(seo, id)?.status;

describe("title", () => {
  it("fails when missing", () => {
    expect(statusOf(makeSeo({ title: null }), "title")).toBe("fail");
  });
  it("passes at exactly the max length", () => {
    expect(statusOf(makeSeo({ title: "a".repeat(TITLE_MAX) }), "title")).toBe("pass");
  });
  it("warns at max length + 1", () => {
    expect(statusOf(makeSeo({ title: "a".repeat(TITLE_MAX + 1) }), "title")).toBe("warn");
  });
});

describe("h1", () => {
  it("fails with no H1", () => {
    expect(statusOf(makeSeo({ headings: { h1: [], h2Count: 0, h3Count: 0 } }), "h1")).toBe("fail");
  });
  it("warns with two H1s", () => {
    expect(statusOf(makeSeo({ headings: { h1: ["A", "B"], h2Count: 0, h3Count: 0 } }), "h1")).toBe("warn");
  });
});

describe("description", () => {
  it("fails when missing", () => {
    expect(statusOf(makeSeo({ metaDescription: null }), "description")).toBe("fail");
  });
  it("fails when empty", () => {
    expect(statusOf(makeSeo({ metaDescription: "" }), "description")).toBe("fail");
  });
  it("passes at 1 character", () => {
    expect(statusOf(makeSeo({ metaDescription: "a" }), "description")).toBe("pass");
  });
  it("passes at exactly the max length", () => {
    expect(statusOf(makeSeo({ metaDescription: "a".repeat(DESCRIPTION_MAX) }), "description")).toBe("pass");
  });
  it("warns at max length + 1", () => {
    expect(statusOf(makeSeo({ metaDescription: "a".repeat(DESCRIPTION_MAX + 1) }), "description")).toBe("warn");
  });
});

describe("h1 (more cases)", () => {
  it("passes with exactly one H1", () => {
    expect(statusOf(makeSeo(), "h1")).toBe("pass");
  });
});

describe("canonical", () => {
  it("passes when present", () => {
    expect(statusOf(makeSeo(), "canonical")).toBe("pass");
  });
  it("warns when missing", () => {
    expect(statusOf(makeSeo({ canonical: null }), "canonical")).toBe("warn");
  });
});

describe("robots-meta", () => {
  it("passes with no robots meta tag", () => {
    expect(statusOf(makeSeo({ robotsMeta: null }), "robots-meta")).toBe("pass");
  });
  it("passes with index, follow", () => {
    expect(statusOf(makeSeo({ robotsMeta: "index, follow" }), "robots-meta")).toBe("pass");
  });
  it("passes with nofollow only (that is not noindex)", () => {
    expect(statusOf(makeSeo({ robotsMeta: "nofollow" }), "robots-meta")).toBe("pass");
  });
  it("fails when it contains noindex", () => {
    expect(statusOf(makeSeo({ robotsMeta: "noindex, nofollow" }), "robots-meta")).toBe("fail");
  });
  it("fails on noindex in any letter case", () => {
    expect(statusOf(makeSeo({ robotsMeta: "NoIndex" }), "robots-meta")).toBe("fail");
  });
});

describe("viewport", () => {
  it("passes when present", () => {
    expect(statusOf(makeSeo({ hasViewport: true }), "viewport")).toBe("pass");
  });
  it("fails when missing", () => {
    expect(statusOf(makeSeo({ hasViewport: false }), "viewport")).toBe("fail");
  });
});

describe("lang", () => {
  it("passes when present", () => {
    expect(statusOf(makeSeo({ lang: "en" }), "lang")).toBe("pass");
  });
  it("warns when missing", () => {
    expect(statusOf(makeSeo({ lang: null }), "lang")).toBe("warn");
  });
});

describe("json-ld", () => {
  it("passes with one type and no broken blocks", () => {
    expect(statusOf(makeSeo({ jsonLd: { types: ["Organization"], invalidBlocks: 0 } }), "json-ld")).toBe("pass");
  });
  it("warns when there is no JSON-LD", () => {
    expect(statusOf(makeSeo({ jsonLd: { types: [], invalidBlocks: 0 } }), "json-ld")).toBe("warn");
  });
  it("fails with one broken block", () => {
    expect(statusOf(makeSeo({ jsonLd: { types: [], invalidBlocks: 1 } }), "json-ld")).toBe("fail");
  });
  it("fails on a broken block even when other blocks are fine", () => {
    expect(statusOf(makeSeo({ jsonLd: { types: ["Organization"], invalidBlocks: 1 } }), "json-ld")).toBe("fail");
  });
});

describe("og-tags", () => {
  it("passes with og:title and og:image", () => {
    expect(statusOf(makeSeo(), "og-tags")).toBe("pass");
  });
  it("warns when og:title is missing", () => {
    const seo = makeSeo({ openGraph: { title: null, description: null, image: "https://example.com/og.png", type: null } });
    expect(statusOf(seo, "og-tags")).toBe("warn");
    expect(findCheck(seo, "og-tags")?.detail).toContain("og:title");
  });
  it("warns when og:image is missing", () => {
    const seo = makeSeo({ openGraph: { title: "OG", description: null, image: null, type: null } });
    expect(statusOf(seo, "og-tags")).toBe("warn");
    expect(findCheck(seo, "og-tags")?.detail).toContain("og:image");
  });
  it("warns when both are missing", () => {
    const seo = makeSeo({ openGraph: { title: null, description: null, image: null, type: null } });
    const detail = findCheck(seo, "og-tags")?.detail;
    expect(statusOf(seo, "og-tags")).toBe("warn");
    expect(detail).toContain("og:title");
    expect(detail).toContain("og:image");
  });
});

describe("twitter-card", () => {
  it("passes when present", () => {
    expect(statusOf(makeSeo(), "twitter-card")).toBe("pass");
  });
  it("warns when missing", () => {
    expect(statusOf(makeSeo({ twitter: { card: null, title: null, image: null } }), "twitter-card")).toBe("warn");
  });
});

describe("robots-txt", () => {
  it("passes when found", () => {
    expect(statusOf(makeSeo(), "robots-txt")).toBe("pass");
  });
  it("warns when missing", () => {
    expect(statusOf(makeSeo({ robotsTxt: { found: false, sitemaps: [] } }), "robots-txt")).toBe("warn");
  });
});

describe("sitemap", () => {
  it("passes when found", () => {
    expect(statusOf(makeSeo({ sitemapFound: true }), "sitemap")).toBe("pass");
  });
  it("warns when missing", () => {
    expect(statusOf(makeSeo({ sitemapFound: false }), "sitemap")).toBe("warn");
  });
});

describe("redirects", () => {
  it("passes with 0 redirects", () => {
    expect(statusOf(makeSeo(), "redirects")).toBe("pass");
  });
  it("warns with exactly 1 redirect and shows the time it cost", () => {
    const seo = makeSeo({
      fetch: { finalUrl: "https://example.com/", status: 200, ttfbMs: 100, redirectMs: 230, redirects: ["http://example.com/"] },
    });
    expect(statusOf(seo, "redirects")).toBe("warn");
    expect(findCheck(seo, "redirects")?.detail).toContain("230 ms");
  });
  it("warns with several redirects", () => {
    const seo = makeSeo({
      fetch: { finalUrl: "https://example.com/", status: 200, ttfbMs: 100, redirectMs: 400, redirects: ["http://example.com/", "https://example.com"] },
    });
    expect(statusOf(seo, "redirects")).toBe("warn");
  });
});

describe("runSeoChecks as a whole", () => {
  it("returns all 13 checks, in table order, with no repeated ids", () => {
    const ids = runSeoChecks(makeSeo()).map((c) => c.id);
    expect(ids).toEqual([
      "title", "description", "h1", "canonical", "robots-meta", "viewport", "lang",
      "json-ld", "og-tags", "twitter-card", "robots-txt", "sitemap", "redirects",
    ]);
    expect(new Set(ids).size).toBe(13);
  });
  it("passes every check for the perfect page", () => {
    const failing = runSeoChecks(makeSeo()).filter((c) => c.status !== "pass");
    expect(failing).toEqual([]);
  });
  it("puts each check in the right category", () => {
    const category = (id: string) => findCheck(makeSeo(), id)?.category;
    expect(category("og-tags")).toBe("social");
    expect(category("twitter-card")).toBe("social");
    expect(category("robots-txt")).toBe("crawl");
    expect(category("sitemap")).toBe("crawl");
    expect(category("redirects")).toBe("crawl");
    expect(category("robots-meta")).toBe("search");
  });
});
