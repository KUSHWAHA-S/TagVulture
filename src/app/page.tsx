import type { Metadata } from "next";
import AuditForm from "@/components/audit/AuditForm";
import VultureLoader from "@/components/ui/VultureLoader";

export const metadata: Metadata = {
  description:
    "Paste any URL to check Core Web Vitals, SEO tags and social previews in one place. Free.",
};

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-8 px-6 py-24">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight">Why is your website slow?</h1>
        <p className="mt-4 text-lg text-zinc-600 dark:text-zinc-400">
          Check Core Web Vitals, SEO tags and social previews for any URL — free, in one place.
        </p>
      </div>
      <AuditForm />
      <VultureLoader label="Auditing…" />
    </main>
  );
}