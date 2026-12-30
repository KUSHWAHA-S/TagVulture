// Re-export only. The real types live in supabase/functions/_shared/audit-types.ts,
// so the audit function (writer) and the app (reader) share one definition.
export type * from "../../../supabase/functions/_shared/audit-types";
