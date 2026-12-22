import type { SupabaseClient } from "@supabase/supabase-js";

export async function runAudit(supabase: SupabaseClient, jobId: string, url: string) {
  try {
    // Part 2: fetch HTML + read SEO tags
    // Part 3: CrUX + PageSpeed + save result
    throw new Error(`Audit steps not built yet for ${url}`);
  } catch (err) {
    await supabase
      .from("audit_jobs")
      .update({ status: "failed", error: String(err), updated_at: new Date().toISOString() })
      .eq("id", jobId);
  }
}


// A placeholder that marks the job failed: this matters even now. If it did nothing, every job would stay pending forever. Your unique index would then block that domain permanently, the "stuck job" problem from last time.
// try / catch around everything: in the background no one sees errors. Whatever goes wrong, the job must end as failed with a reason, so the UI can show it.