import { AuditError } from "./errors.ts";

const PSI_URL = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const TIMEOUT_MS = 60_000;

export type Strategy = "mobile" | "desktop";

export type PageSpeedResult = {
  strategy: Strategy;
  score: number | null; // 0–100
  lab: { lcpMs: number | null; cls: number | null; tbtMs: number | null };
  field: { lcpMs: number | null; inpMs: number | null; cls: number | null; ttfbMs: number | null } | null;
  fieldScope: "page" | "origin" | null;
};

export async function runPageSpeed(url: string, strategy: Strategy): Promise<PageSpeedResult> {
  const params = new URLSearchParams({
    url,
    strategy,
    category: "performance",
    key: Deno.env.get("GOOGLE_API_KEY") ?? "",
  });

  // Time + failure: network problems or timeout
  let res: Response;
  try {
    res = await fetch(`${PSI_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new AuditError("PSI_TIMEOUT", "Google's speed test took too long");
  }

  // Failure: Google answered with an error (wrong key, quota, bad URL)
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 429) {
      throw new AuditError("PSI_QUOTA", "The speed test limit is reached for today. Please try again later.");
    }
    throw new AuditError("PSI_FAILED", `Google's speed test failed (error ${res.status})`);
  }

  const data = await res.json();
  const audits = data.lighthouseResult?.audits;
  if (!audits) {
    throw new AuditError("PSI_FAILED", "Google's speed test returned no results");
  }

  // Lab numbers (Google's test phone), rounded
  const lab = {
    lcpMs: roundOrNull(audits["largest-contentful-paint"]?.numericValue),
    cls: roundOrNull(audits["cumulative-layout-shift"]?.numericValue, 3),
    tbtMs: roundOrNull(audits["total-blocking-time"]?.numericValue),
  };

  // Score: 0.82 → 82 (rounded, so 0.29 doesn't become 28.999999999999996)
  const rawScore = data.lighthouseResult?.categories?.performance?.score;
  const score = typeof rawScore === "number" ? Math.round(rawScore * 100) : null;

  // Real-user numbers: any of them may be missing
  const m = data.loadingExperience?.metrics;
  const clsRaw = m?.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile;
  const field = m
    ? {
        lcpMs: m.LARGEST_CONTENTFUL_PAINT_MS?.percentile ?? null,
        inpMs: m.INTERACTION_TO_NEXT_PAINT?.percentile ?? null,
        cls: typeof clsRaw === "number" ? clsRaw / 100 : null,
        ttfbMs: m.EXPERIMENTAL_TIME_TO_FIRST_BYTE?.percentile ?? null,
      }
    : null;

  // Trust: is the real-user data for THIS page, or for the whole site?
  const fieldScope = !m ? null : data.loadingExperience?.origin_fallback ? "origin" : "page";

  return { strategy, score, lab, field, fieldScope };
}

function roundOrNull(value: unknown, decimals = 0): number | null {
  if (typeof value !== "number") return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}