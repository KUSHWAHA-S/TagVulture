import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "@supabase/supabase-js";
import { parseAuditUrl } from "../_shared/url.ts";
import { corsHeaders, json } from "../_shared/http.ts";
import { getClientIp, hashIp } from "./ip.ts";
import { runAudit } from "./run-audit.ts";

const CACHE_HOURS = 24;
const RATE_LIMIT = 10;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }
  if (!SUPABASE_URL || !SERVICE_KEY) {
    return json({ error: "Server not configured" }, 500);
  }
  const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

  let body: { url?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (typeof body.url !== "string") {
    return json({ error: "url is required" }, 400);
  }

  const parsed = parseAuditUrl(body.url);
  if (!parsed.ok) {
    return json({ error: parsed.error }, 400);
  }

  const target = new URL(parsed.url);
  target.search = "";
  const url = target.toString();
  const domain = parsed.domain;

  // 1. Cache check (free, so it comes before the rate limit)
  const since = new Date(Date.now() - CACHE_HOURS * 60 * 60 * 1000).toISOString();
  const { data: cached, error: cacheError } = await supabase
    .from("audits")
    .select("domain")
    .eq("domain", domain)
    .gte("updated_at", since)
    .maybeSingle();
  if (cacheError) return json({ error: "Database error" }, 500);
  if (cached) return json({ status: "cached", domain });

  // 2. Rate limit
  const ipHash = await hashIp(getClientIp(req));
  const { data: allowed, error: limitError } = await supabase.rpc("hit_rate_limit", {
    p_ip_hash: ipHash,
    p_limit: RATE_LIMIT,
    p_window: "1 hour",
  });
  if (limitError) return json({ error: "Database error" }, 500);
  if (!allowed) {
    return json({ error: `You've reached ${RATE_LIMIT} audits this hour. Please try again later.` }, 429);
  }

  // 3. Create job, or join the running one
  const { data: job, error: insertError } = await supabase
    .from("audit_jobs")
    .insert({ domain, url })
    .select("id")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: active } = await supabase
        .from("audit_jobs")
        .select("id")
        .eq("domain", domain)
        .in("status", ["pending", "seo_done"])
        .maybeSingle();
      if (active) return json({ status: "running", jobId: active.id, domain }, 202);
    }
    return json({ error: "Could not start audit" }, 500);
  }

  // 4. Work in the background, reply now
  EdgeRuntime.waitUntil(runAudit(supabase, job.id, url, domain));
  return json({ status: "started", jobId: job.id, domain }, 202);
});



// index.ts is the front door of your audit function. Every request from the browser arrives here first. It decides whether to do the audit, reuse an old result, or say no, and it answers in under a second.

// It doesn't do the slow audit work itself. It hands that to runAudit in the background and replies right away with a ticket number (the job id).

// Key points:

// It checks everything first: the request type, the body and the URL. Never trust what comes from outside.
// It saves work: if a fresh result exists, it returns that and stops.
// It protects you: the rate limit stops one user from using up your Google quota.
// It avoids duplicates: if the same site is already being audited, the user joins that job.
// It replies fast: the slow work runs in the background.