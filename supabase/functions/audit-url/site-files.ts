import { assertPublicHost } from "./ssrf.ts";
import { readLimited, USER_AGENT } from "./fetch-page.ts";

export type SiteFiles = {
  robotsTxt: { found: boolean; sitemaps: string[] };
  sitemapFound: boolean;
};

export async function checkSiteFiles(origin: string): Promise<SiteFiles> {
  const robots = await fetchSmallText(`${origin}/robots.txt`);
  const sitemaps = robots
    ? [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]).slice(0, 5)
    : [];

  const sitemapUrl = sitemaps[0] ?? `${origin}/sitemap.xml`;
  const sitemapFound = (await fetchSmallText(sitemapUrl)) !== null;

  return { robotsTxt: { found: robots !== null, sitemaps }, sitemapFound };
}

async function fetchSmallText(url: string): Promise<string | null> {
  try {
    await assertPublicHost(new URL(url).hostname);
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status !== 200) {
      await res.body?.cancel();
      return null;
    }
    return await readLimited(res, 64 * 1024);
  } catch {
    return null;
  }
}

// robots.txt: tells crawlers what they may visit. It often lists the sitemap location (Sitemap: https://…).
// The regex with gim flags: g finds all matches, i ignores case (Sitemap or sitemap), and m makes ^ match at the start of every line.
// The sitemap check: uses the one from robots.txt if listed, otherwise tries /sitemap.xml.
// IP check again: the sitemap can live on a different domain, so it gets checked too.
// Read only 64KB: you only need to know whether the file exists. Sitemaps can be huge.
// catch → null: a missing robots.txt isn't an error for your audit, it's a finding.