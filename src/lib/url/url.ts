// Re-export only. The real code lives in supabase/functions/_shared/url.ts
// so the Next.js app and the Edge Function share ONE copy.
// Do not add logic here. See supabase/functions/_shared/README.md.
export * from "../../../supabase/functions/_shared/url";
