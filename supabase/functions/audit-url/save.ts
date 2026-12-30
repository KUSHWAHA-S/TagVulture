import type { SupabaseClient } from "@supabase/supabase-js";
import type { PageSpeedResult, SeoData, VitalsData } from "../_shared/audit-types.ts";

type SaveInput = {
  domain: string;
  url: string;
  seoData: SeoData;
  vitalsData: VitalsData;
  mobile: PageSpeedResult | null;
  framework: string | null;
};

export async function saveResult(supabase: SupabaseClient, input: SaveInput): Promise<boolean> {
  const { domain, url, seoData, vitalsData, mobile, framework } = input;

  // Decision 2: don't cache failures
  if (!mobile) return false;

  // Decision 3: use real-user data if it exists, otherwise lab data
  const real = mobile.field && mobile.field.lcpMs !== null ? mobile.field : null;

  // Decision 4: audits first (history points to it)
  const { error: auditError } = await supabase.from("audits").upsert(
    {
      domain,
      url,
      seo_data: seoData,
      vitals_data: vitalsData,
      score: mobile.score,
      framework,
      has_field_data: real !== null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "domain" },          //insert a new row, or update it if this domain already exists
  );
  if (auditError) throw new Error(`audits upsert failed: ${auditError.message}`);

  const { error: historyError } = await supabase.from("audit_history").insert({
    domain,
    score: mobile.score,
    lcp_ms: real ? real.lcpMs : mobile.lab.lcpMs,
    inp_ms: real ? real.inpMs : null,
    cls: real ? real.cls : mobile.lab.cls,
    ttfb_ms: real ? real.ttfbMs : null,
    source: real ? "field" : "lab",
  });
  if (historyError) throw new Error(`audit_history insert failed: ${historyError.message}`);

  return true;
}