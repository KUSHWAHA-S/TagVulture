"use client";

import { useEffect, useState, type FormEvent } from "react";
import { parseAuditUrl } from "@/lib/url/url";
import VultureLoader from "@/components/ui/VultureLoader";
import type { SeoData, VitalsData } from "@/lib/audit/types";

// Loaded only when first needed (after the user presses Audit), so the Supabase
// client is not part of the first page load. The module is cached after the first call.
const getSupabase = () => import("@/lib/supabase/client").then((m) => m.supabase);

type Reply = { status: "cached" | "started" | "running"; domain: string; jobId?: string };
type Result = { seo_data: SeoData | null; vitals_data: VitalsData | null };

type AuditState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "running"; jobId: string; domain: string; step: string }
  | { kind: "done"; domain: string; result: Result; cached: boolean }
  | { kind: "failed"; message: string };

const POLL_MS = 2000;
const MAX_WAIT_MS = 3 * 60 * 1000;

export default function AuditForm() {
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  const [state, setState] = useState<AuditState>({ kind: "idle" });

  const busy = state.kind === "starting" || state.kind === "running";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    const parsed = parseAuditUrl(input);
    if (!parsed.ok) {
      setInputError(parsed.error);
      return;
    }
    setInputError(null);
    setState({ kind: "starting" });

    let supabase;
    try {
      supabase = await getSupabase();
    } catch {
      setState({ kind: "failed", message: "Couldn't load the page fully. Please refresh and try again." });
      return;
    }
    const { data, error } = await supabase.functions.invoke<Reply>("audit-url", {
      body: { url: parsed.url },
    });

    if (error || !data) {
      setState({ kind: "failed", message: await readErrorMessage(error) });
      return;
    }

    if (data.status === "cached") {
      const { data: row, error: rowError } = await supabase
        .from("audits")
        .select("seo_data, vitals_data")
        .eq("domain", data.domain)
        .single();
      if (rowError || !row) {
        setState({ kind: "failed", message: "Couldn't load the saved result. Please try again." });
        return;
      }
      setState({ kind: "done", domain: data.domain, result: toResult(row), cached: true });
      return;
    }

    if (!data.jobId) {
      setState({ kind: "failed", message: "The audit didn't start. Please try again." });
      return;
    }
    setState({ kind: "running", jobId: data.jobId, domain: data.domain, step: "Reading the page…" });
  }

  const jobId = state.kind === "running" ? state.jobId : null;
  const domain = state.kind === "running" ? state.domain : null;

  useEffect(() => {
    if (!jobId || !domain) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();

    async function poll() {
      let supabase;
      try {
        supabase = await getSupabase();
      } catch {
        if (!cancelled) setState({ kind: "failed", message: "Lost connection. Please refresh and try again." });
        return;
      }
      if (cancelled) return;

      const { data: job, error: pollError } = await supabase
        .from("audit_jobs")
        .select("status, seo_data, vitals_data, error")
        .eq("id", jobId!)
        .single();

      if (cancelled) return;

      if (pollError || !job) {
        setState({ kind: "failed", message: "We lost track of this audit. Please try again." });
        return;
      }
      if (job.status === "done") {
        setState({ kind: "done", domain: domain!, result: toResult(job), cached: false });
        return;
      }
      if (job.status === "failed") {
        setState({ kind: "failed", message: job.error ?? "The audit failed." });
        return;
      }
      if (Date.now() - startedAt > MAX_WAIT_MS) {
        setState({ kind: "failed", message: "The audit is taking too long. Please try again later." });
        return;
      }

      const step =
        job.status === "seo_done"
          ? "SEO checked. Running speed tests (10–30 seconds)…"
          : "Reading the page…";
      setState((s) => (s.kind === "running" ? { ...s, step } : s));
      timer = setTimeout(poll, POLL_MS);
    }

    poll();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId, domain]);

  return (
    <section className="w-full max-w-xl">
      <form onSubmit={handleSubmit} noValidate className="flex gap-2">
        <label htmlFor="audit-url" className="sr-only">
          Website URL
        </label>
        {/* first click has to wait while the Supabase file downloads (~100 KB), which adds a small delay. A nice trick: start the download when the user shows intent */}
        <input
          id="audit-url"
          type="text"
          inputMode="url"
          autoComplete="url"
          placeholder="example.com"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (inputError) setInputError(null);
          }}
          onFocus={() => { getSupabase().catch(() => {}); }}
          aria-invalid={inputError !== null}
          aria-describedby={inputError ? "audit-url-error" : undefined}
          className="flex-1 rounded-md border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-black px-4 py-2 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
        >
          {state.kind === "starting" ? "Starting…" : state.kind === "running" ? "Auditing…" : "Audit"}
        </button>
      </form>

      {inputError && (
        <p id="audit-url-error" role="alert" className="mt-2 text-sm text-red-600">
          {inputError}
        </p>
      )}

      <div aria-live="polite" className="mt-6">
        {busy && <VultureLoader />}
        {state.kind === "running" && (
          <p className="mt-3 text-center">
            {state.step} <span className="text-zinc-500">({state.domain})</span>
          </p>
        )}
        {state.kind === "failed" && (
          <p role="alert" className="text-red-600">
            {state.message}
          </p>
        )}
        {state.kind === "done" && (
          <div>
            <p className="font-medium">
              {state.cached ? "Cached result" : "Audit complete"} for {state.domain}
            </p>
            <pre className="mt-3 max-h-[480px] overflow-auto rounded-md bg-zinc-100 p-4 text-xs dark:bg-zinc-900">
              {JSON.stringify(state.result, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}

// The database column type is generic JSON. The audit function writes it in the shape of
// SeoData / VitalsData (shared types), so this is the one place we say so.
function toResult(row: { seo_data: unknown; vitals_data: unknown }): Result {
  return {
    seo_data: row.seo_data as SeoData | null,
    vitals_data: row.vitals_data as VitalsData | null,
  };
}

async function readErrorMessage(error: unknown): Promise<string> {
  // Imported here, not at the top, so supabase-js stays out of the first load.
  const { FunctionsHttpError } = await import("@supabase/supabase-js");
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (typeof body?.error === "string") return body.error;
    } catch {
      // body wasn't JSON, so fall through to the general message
    }
  }
  return "Couldn't reach the audit service. Please try again.";
}