import { AuditError } from "./errors.ts";
import { assertPublicHost } from "./ssrf.ts";

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
export const USER_AGENT = "TagVultureBot/1.0";

export type FetchedPage = {
  finalUrl: string;
  status: number;
  ttfbMs: number; // final page only
  redirectMs: number; // time spent on earlier redirect hops (0 if none)
  redirects: string[];
  html: string;
};

export async function fetchPage(startUrl: string): Promise<FetchedPage> {
  let current = startUrl;
  const redirects: string[] = [];
  let redirectMs = 0;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = new URL(current);
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      throw new AuditError("BAD_REDIRECT", "The site redirected to a non-web address");
    }
    await assertPublicHost(u.hostname);

    const started = performance.now();
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: "manual",
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new AuditError("FETCH_FAILED", "The site didn't respond in time or blocked our check");
    }
    const ttfbMs = Math.round(performance.now() - started);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel();    // don't read the body of redirects, so connections and memory aren't left open
      if (!location) {
        throw new AuditError("BAD_REDIRECT", "The site sent a redirect without a target");
      }
      redirects.push(current);
      redirectMs += ttfbMs;
      current = new URL(location, current).toString();
      continue;
    }

    if (res.status >= 400) {
      await res.body?.cancel();
      throw new AuditError(
        "SITE_ERROR",
        `The site answered with error ${res.status}, so we couldn't read the page`,
      );
    }

    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("text/html") && !type.includes("application/xhtml")) {
      await res.body?.cancel();
      throw new AuditError("NOT_HTML", "This URL doesn't return a web page");
    }

    let html: string;
    try {
      html = await readLimited(res, MAX_HTML_BYTES);
    } catch {
      throw new AuditError("FETCH_FAILED", "The site stopped sending the page before it finished");
    }
    return { finalUrl: current, status: res.status, ttfbMs, redirectMs, redirects, html };
  }

  throw new AuditError("TOO_MANY_REDIRECTS", "The site redirected too many times");
}

export async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.length > maxBytes) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.length;
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(merged);
}

// redirect: "manual": you follow redirects yourself, so every hop gets the IP check. With automatic redirects, fetch would follow public-site.com → http://127.0.0.1 without asking you.
// new URL(location, current): redirect targets can be relative (/home). This turns them into full URLs.
// await res.body?.cancel(): closes responses you don't read, so connections and memory aren't left open.
// AbortSignal.timeout(8000): a slow site can't hang your function.
// ttfbMs: time until the FINAL page's response headers arrived (the timer restarts on every hop). It's measured from Supabase's server, not from real users, so treat it as a rough number. Real-user TTFB comes from CrUX in Part 3.
// redirectMs: total time spent on the redirect hops before the final page (0 if there were none). A visitor waits ttfbMs + redirectMs before the page starts, so add them for a visitor-style TTFB.
// The content-type check: if the URL is a PDF or an image, it stops early instead of downloading it.
// readLimited: reads the page in pieces and stops at 2MB. A huge page can't eat your memory (256MB limit) or your CPU time (2s). The SEO tags are near the top of the page anyway.
// Merging the chunks: the pieces arrive as separate byte arrays. They're joined into one, then turned into text.