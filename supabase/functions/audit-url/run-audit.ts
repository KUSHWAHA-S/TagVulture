import type { SupabaseClient } from "@supabase/supabase-js";
import { AuditError } from "./errors.ts";
import { fetchPage } from "./fetch-page.ts";
import { parseSeo } from "./parse.ts";
import { checkSiteFiles } from "./site-files.ts";
import { runPageSpeed } from "./psi.ts";
import { saveResult } from "./save.ts";
import type { PageSpeedResult, SeoData, VitalsData, VitalsResult } from "../_shared/audit-types.ts";

export async function runAudit(supabase: SupabaseClient, jobId: string, url: string, domain: string) {
  try {
    // Part 2: fetch the page and read SEO tags
    const page = await fetchPage(url);
    const origin = new URL(page.finalUrl).origin;

    const siteFilesPromise = checkSiteFiles(origin);
    const tags = parseSeo(page.html, page.finalUrl);
    const siteFiles = await siteFilesPromise;

    const seoData: SeoData = {
      fetch: {
        finalUrl: page.finalUrl,
        status: page.status,
        ttfbMs: page.ttfbMs,
        redirectMs: page.redirectMs,
        redirects: page.redirects,
      },
      ...tags,
      ...siteFiles,
    };
    await updateJob(supabase, jobId, { status: "seo_done", seo_data: seoData });

        // Part 3: mobile + desktop speed tests at the same time
    const [mobileResult, desktopResult] = await Promise.allSettled([
      runPageSpeed(page.finalUrl, "mobile"),
      runPageSpeed(page.finalUrl, "desktop"),
    ]);
    const vitalsData: VitalsData = {
      mobile: toVitals(mobileResult),
      desktop: toVitals(desktopResult),
    };
        const mobile = mobileResult.status === "fulfilled" ? mobileResult.value : null;
    await saveResult(supabase, {
      domain,
      url: page.finalUrl,
      seoData,
      vitalsData,
      mobile,
      framework: tags.framework.nextjs ? "nextjs" : null,
    });
    await updateJob(supabase, jobId, { status: "done", vitals_data: vitalsData });

  } catch (err) {
    const isKnown = err instanceof AuditError;
    if (!isKnown) console.error("runAudit crashed", err);
    const code = isKnown ? err.code : "INTERNAL";
    const message = isKnown ? err.message : "Something went wrong while auditing this site";
    await updateJob(supabase, jobId, { status: "failed", error: `${code}: ${message}` });
  }
}

async function updateJob(
  supabase: SupabaseClient,
  jobId: string,
  fields: Record<string, unknown>,
) {
  const { error } = await supabase
    .from("audit_jobs")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", jobId);
  if (error) console.error("updateJob failed", jobId, error.message);
}

function toVitals(result: PromiseSettledResult<PageSpeedResult>): VitalsResult {
  if (result.status === "fulfilled") {
    return { data: result.value, error: null };
  }
  const isKnown = result.reason instanceof AuditError;
  if (!isKnown) console.error("PageSpeed crashed", result.reason);
  return { data: null, error: isKnown ? result.reason.message : "Speed test failed" };
}


// A placeholder that marks the job failed: this matters even now. If it did nothing, every job would stay pending forever. Your unique index would then block that domain permanently, the "stuck job" problem from last time.
// try / catch around everything: in the background no one sees errors. Whatever goes wrong, the job must end as failed with a reason, so the UI can show it.
// siteFilesPromise starts before parsing: the network requests for robots.txt and the sitemap run while the CPU parses HTML. Waiting on the network and parsing on the CPU overlap, so the total time drops. This is a small but real performance trick.
// status: "seo_done": the browser (watching via Realtime) can show SEO results now, before the slow speed checks.
// throw new AuditError("NOT_BUILT"): a placeholder until Part 3, so the job ends cleanly as failed and doesn't stay seo_done forever.
// console.error only for unknown errors: real bugs show up in Edge Function logs so you can debug them. Expected problems don't fill your logs.
// updateJob logs errors and doesn't throw: it runs inside catch, and throwing there would crash with nobody catching it.