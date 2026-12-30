# TagVulture — Plan, Design & Learning Tracker

> Single source of truth for building TagVulture. Update the checkboxes and status as you go.
> Last updated: 2026-12-22

**Two goals at the same time:**
1. Build a live Web Performance & SEO debugger people actually use.
2. Learn **System Design, Performance and SEO** deeply enough to explain them in SDE-2 / UI Engineer II interviews.

**How to use this file:** tick tasks as you build, tick learning topics when you can explain them in 2 minutes without notes, and write down every big choice in the Decision Log.

Status keys: ⬜ not started · 🟡 learning / in progress · ✅ done (can explain it)

**Contents:** 0 Current Status · 1 Project Design · 2 User Journey · 3 Roadmap · 4 Learning Tracker · 5 Decision Log · 6 Numbers Log · 7 Commands Cheat Sheet

---

## 0. Current Status

**Now:** Week 2 — steps 3–4: `/audit/[domain]` page + live progress (steps 1–2 done 30 Dec: data contract, 13 SEO rules, 42 tests). Live: https://tag-vulture.vercel.app

**Done so far**
- ✅ Next.js app scaffolded (App Router, TypeScript, Tailwind, `src/` dir, pnpm)
- ✅ URL parser + Vitest tests (`supabase/functions/_shared/url.ts`, re-exported from `src/lib/url/`)
- ✅ Google API key created, restricted to PageSpeed Insights API + Chrome UX Report API
- ✅ Supabase CLI installed (as dev dependency), project linked
- ✅ First migration pushed: 7 tables, RLS, `hit_rate_limit` function, Realtime on `audit_jobs`
- ✅ Database types generated (`src/lib/supabase/database.types.ts`)
- ✅ `audit-url` Part 1 deployed and tested (valid URL → 202 + job, bad URL → 400, missing url → 400)
- ✅ `audit-url` Part 2 deployed and tested (SEO data for zerodha.com; PRIVATE_ADDRESS, DNS_NOT_FOUND, NOT_HTML, SITE_ERROR all correct)
- ✅ `audit-url` Part 3 deployed and tested (mobile + desktop PageSpeed, saved to `audits` + `audit_history`, cache hit returns `cached`)
- ✅ Homepage audit form: validates in browser, calls the function, polls the job, shows raw result
- ✅ First Vercel deploy: https://tag-vulture.vercel.app

**Next steps (in order)**
1. Fix default metadata in `layout.tsx` (still "Create Next App")
2. Week 2: progressive results UI (keep Lighthouse at 100 while adding it)

---

## 1. Project Design

### 1.1 Main parts of the system

| Part | Tech | Job |
|---|---|---|
| Web app | Next.js App Router on Vercel | Homepage, audit UI, public pages, API routes (badge, RUM, revalidate, events) |
| CDN | Vercel Edge Network | Serves ISR pages fast from cache |
| Audit worker | Supabase Edge Function `audit-url` (Deno) | Validates URL, fetches HTML, calls Google APIs, saves results |
| Database | Supabase Postgres | Cache, history, jobs, seed list, RUM data, funnel events |
| Realtime | Supabase Realtime | Pushes job progress to the browser |
| Scheduler | Supabase Cron (pg_cron + pg_net) | Nightly refresh of seeded domains, stuck-job cleanup |
| External APIs | CrUX API, CrUX History API, PageSpeed Insights API | Real-user data, trends, lab data |

### 1.2 Architecture diagram

```mermaid
flowchart LR
  U[User browser] -->|1. enter URL| N[Next.js app on Vercel]
  N -->|2. invoke| F[Edge Function audit-url]
  F -->|cache check / save| DB[(Supabase Postgres)]
  F -->|fetch HTML| S[Target website]
  F -->|parallel| G[CrUX API + PSI API]
  DB -->|Realtime updates| U
  DB -->|webhook on update| R[/api/revalidate/]
  R -->|revalidatePath| CDN[Vercel CDN - ISR pages]
  Bot[Googlebot / visitors] --> CDN
  CRON[Supabase Cron nightly] --> F
  U -->|web-vitals beacon| RUM[/api/rum/] --> DB
```

### 1.3 Database tables

Source: `supabase/migrations/20261215122511_init.sql`

| Table | Job in one line | Like… |
|---|---|---|
| `rate_limits` | Count audits per user (IP hash) per hour | Gate counter |
| `audits` | Latest result per site (the cache) | Battery icon |
| `audit_jobs` | Progress of a running audit | Bank token number |
| `audit_history` | Every result ever (trend charts) | Battery usage graph |
| `sites` | Your list of popular sites (leaderboards) | Playlist |
| `rum_events` | Your own app's real-user speed *(Week 4)* | Fitness tracker |
| `events` | What users do — funnel *(Week 4)* | Shop footfall counter |

Key rules built into the database:
- `score` must be 0–100; `status` must be `pending | seo_done | done | failed`
- **Partial unique index** → only one running job per domain (dedupe)
- `hit_rate_limit()` → atomic counter (no race condition); only the server may call it
- **RLS on every table.** Public can READ `sites`, `audits`, `audit_history`, `audit_jobs`. Nobody but the server (service role) can WRITE. `rate_limits`, `rum_events`, `events` are fully private.

### 1.4 Flow A — User audits a URL

1. User types a URL → browser checks and cleans it (`parseAuditUrl`).
2. Browser calls `supabase.functions.invoke('audit-url', { body: { url } })`.
3. Edge Function:
   1. **CORS / method / body checks** — `OPTIONS` ok, only `POST`, `url` must be a string.
   2. **Validate** again on the server (never trust the browser). Remove `?query` before saving (public table).
   3. **Cache check** — result < 24h old → reply `cached` (< 50ms). *Done before rate limit — cached answers are free.*
   4. **Rate limit** — `hit_rate_limit(ip_hash, 10, '1 hour')` → over limit → `429`.
   5. **Create job** — insert into `audit_jobs`. Unique-index error `23505` → join the running job.
   6. **Reply `202`** with the job id immediately.
   7. **Background work** (`EdgeRuntime.waitUntil`):
      - SSRF check: resolve DNS, block private IPs; fetch HTML (timeout 8s, max 2MB, max 5 redirects, HTML only) → parse `<head>` + H1–H3 → save `seo_data`, status `seo_done`
      - `Promise.allSettled([CrUX, PSI mobile, PSI desktop])` → save `vitals_data`
      - Compute score → upsert `audits` → insert `audit_history` → status `done`
      - Any error → status `failed` with a reason
4. Browser goes to `/audit/[domain]` and listens with **Realtime** → SEO section first (~1s), then vitals (10–30s).
5. `audits` changes → DB webhook → `/api/revalidate` → `/audit/[domain]` refreshed on the CDN.

### 1.5 Flow B — Someone opens `/audit/zerodha.com`

1. Request hits the Vercel CDN.
2. Cached page exists → served instantly (static HTML).
3. Older than `revalidate` (24h) → old page served now, new one built in background (stale-while-revalidate).
4. Never built → built on first request (`dynamicParams = true`), then cached.
5. Seeded top domains pre-built at deploy with `generateStaticParams`.

### 1.6 Flow C — Nightly jobs (Supabase Cron)

1. Refresh seeded domains in small batches (e.g. 20 at a time, with delays) to respect API quotas.
2. Mark jobs stuck in `pending`/`seo_done` for > 5 min as `failed` (else they block the domain forever).
3. Delete `rate_limits` rows older than 1 day.

### 1.7 Flow D — Measuring our own app (RUM)

1. `web-vitals` library reports LCP, INP, CLS, TTFB.
2. Sent with `navigator.sendBeacon` to `/api/rum`.
3. Stored in `rum_events` → p75 shown on `/stats`.

### 1.8 Pages (routes)

| Route | Rendering | Why |
|---|---|---|
| `/` | Static + client search box | Fast, simple |
| `/audit/[domain]` | ISR, revalidate 86400 + on-demand; client island for live progress | SEO page + live result page |
| `/compare/[a]-vs-[b]` | ISR | Shareable, searchable |
| `/benchmarks/[category]` | ISR | Leaderboards, internal links |
| `/stats` | ISR (short revalidate) | Own real-user vitals (for recruiters) |
| `/api/badge/[domain]` | Route handler, CDN-cached SVG | Embeddable badge |
| `/api/rum` | Route handler | Collect own web vitals |
| `/api/events` | Route handler | Collect funnel events |
| `/api/revalidate` | Route handler + secret | On-demand ISR |
| `/sitemap.xml`, `/robots.txt` | `app/sitemap.ts`, `app/robots.ts` | Crawling |

### 1.9 Folder structure

```
TagVulture/
  plan.md                       ← this file
  AGENTS.md
  docs/
    supabase-notes.md
    decisions/                  ← Decision Log (ADR files, optional)
    learning.md                 ← learning notes: checklists, topics, experiments, interview revision
    debugging.md                ← debugging playbook: where you see it → steps → fix → verify
  src/
    app/
      page.tsx  layout.tsx  globals.css
      audit/[domain]/page.tsx
      compare/[pair]/page.tsx
      benchmarks/[category]/page.tsx
      stats/page.tsx
      api/badge/[domain]/route.ts
      api/rum/route.ts
      api/events/route.ts
      api/revalidate/route.ts
      sitemap.ts  robots.ts  opengraph-image.tsx
    components/
      audit/ (ScoreHeader, AuditProgress, VitalsGauge, SeoXray, SocialPreview,
              FixList, TrendChart, CompareBox, BadgeModal, Skeletons, ErrorState)
      ui/
    lib/
      url/ (url.ts → re-exports _shared, url.test.ts)
      supabase/ (database.types.ts, server.ts, client.ts)
      scoring.ts  fixes.ts  track.ts
  supabase/
    config.jsonc
    migrations/
      20261215122511_init.sql
    functions/
      _shared/   (url.ts, constants.ts, http.ts)  ← used by Deno AND Next.js
      audit-url/ (index.ts, ip.ts, run-audit.ts, ssrf.ts, parse.ts, crux.ts, psi.ts)
```

Rule: code shared by the browser and the Edge Function lives in `supabase/functions/_shared/` and must not use Deno- or Node-only APIs.

---

## 2. Complete User Journey

### 2.1 Who uses TagVulture

| User | How they arrive | Main goal | "Win" moment |
|---|---|---|---|
| Frontend developer | Google, LinkedIn post, a badge on someone's README | Check own site before/after launch | Copies a fix, re-audits, score goes up |
| SEO specialist / marketer | Google search "razorpay seo score" | Audit a client site fast, for free | Sends the report link to the client |
| Founder / indie hacker | LinkedIn post, benchmarks page | Compare own site vs competitors | Shares a compare page or adds a badge |
| Recruiter / hiring manager | Resume, LinkedIn, GitHub | Check if your skills are real | Sees live site + real numbers + clean README |
| Googlebot | sitemap.xml, internal links | Crawl and index pages | Pages rank for "[brand] website speed" |

### 2.2 Main journey — a developer audits their own site

| # | Stage | User does | User sees | System does | Event |
|---|---|---|---|---|---|
| 1 | Discover | Finds TagVulture on Google / LinkedIn / badge | Clear search title or link card | ISR page from CDN, good OG image | `page_view` |
| 2 | Land | Opens homepage | Search box, example chips, recently audited, benchmark links | Static page, near-zero JS | — |
| 3 | Enter URL | Types `mysite.com`, Enter | Inline error if wrong; "Starting…" | URL cleaned, function called | `audit_started` |
| 4 | Redirect | — | Goes to `/audit/mysite.com` | Job id in `sessionStorage` (page stays static) | — |
| 5 | Progress | Waits | Step list + fixed-height skeletons | Background job; Realtime pushes status | — |
| 6 | First result (~1s) | Reads | SEO X-ray + social preview | `status = seo_done` | `seo_shown` |
| 7 | Full result (10–30s) | Reads score | Score header, vitals gauges (Real users / Lab), trend | `status = done`, cache + history saved, page revalidated | `audit_completed` |
| 8 | Understand | Clicks a failing metric | Plain explanation + severity | — | `metric_expanded` |
| 9 | Fix | Clicks "Copy fix" | Code snippet, "Copied ✓" | Fixes from `lib/fixes.ts`, sorted by impact | `fix_copied` |
| 10 | Compare | Enters competitor | `/compare/a-vs-b` | Runs or reuses second audit | `compare_started` |
| 11 | Share | Share / Get badge | Link or badge snippet | `/api/badge/[domain]` (CDN cached) | `share_clicked`, `badge_copied` |
| 12 | Return | Fixes code, comes back | "Last checked 3 days ago · Re-run" → "+14 since last audit" | New history row | `return_visit`, `rerun` |

### 2.3 Other journeys

**B — SEO marketer from Google:** searches "swiggy seo score" → `/audit/swiggy.com` (instant) → clicks leaderboard link → audits a client's site → sends report link.

**C — Founder from LinkedIn:** post "X of 20 fintech sites fail INP" → `/benchmarks/indian-fintech` → audits own site → compares with #1 → shares compare page → adds badge (backlink).

**D — Recruiter:** resume → GitHub README (pitch, live link, diagram, 3 numbers) → live site works and is fast → `/stats` real-user p75 → Decision Log.

**E — Googlebot:** `robots.txt` → `sitemap.xml` → homepage → hubs → audit/compare pages → reads server HTML (title, meta, canonical, JSON-LD) → returns when `lastModified` changes.

### 2.4 Journey diagram

```mermaid
flowchart TD
  A[Google / LinkedIn / Badge] --> B{Lands on}
  B -->|homepage| C[Enter URL]
  B -->|/audit/brand.com| R[Read report]
  R --> C
  C --> V{Valid URL?}
  V -->|no| E1[Inline error] --> C
  V -->|yes| K{Cached < 24h?}
  K -->|yes| RES[Full result instantly]
  K -->|no| P[Progress steps]
  P --> S1[SEO result ~1s]
  S1 --> RES2[Full result 10-30s]
  RES --> F[Copy fix]
  RES2 --> F
  RES2 --> CMP[Compare with competitor]
  RES2 --> SH[Share link / badge]
  F --> RET[Fix code, come back later]
  RET --> RR[Re-run audit, see improvement]
```

### 2.5 Screens

1. **Homepage** — headline, search box, example chips, recently audited, 2–3 benchmark cards, "how it works". Mostly Server Components.
2. **Audit page `/audit/[domain]`** — score header (score, last checked, Re-run) · progress steps (live job only) · Core Web Vitals (mobile/desktop, source label) · SEO X-ray · social preview · fixes with Copy · trend chart · compare box · share + badge · FAQ (+ FAQPage JSON-LD) · related sites + hub links.
3. **Compare page** — two columns, winner per metric, summary line.
4. **Benchmarks page** — ranked table, mobile/desktop filter, "Audit your site".
5. **Badge modal** — preview, Markdown + HTML snippets.
6. **Stats page** — own real-user p75.
7. **Error / empty states** — see 2.6.

### 2.6 Edge cases and error states

| Situation | User sees | System does |
|---|---|---|
| Wrong URL format | "Please enter a valid website, like example.com" | Checked in browser + function |
| localhost / private IP | "We can only audit public websites" | SSRF guard |
| Rate limit hit | "You've run 10 audits this hour. Try again later." Public pages still work | `hit_rate_limit` → 429 |
| Recent cached result | Instant result + "Checked 2h ago · Re-run" | Cache hit, no API calls |
| Same domain already running | Joins same progress view | Unique index → existing job id |
| Site blocks us / times out | "This site blocked our check." Vitals from CrUX if available | Partial result, `seo_data.error` |
| No real-user data | "Not enough real-user data yet — showing lab test" | `has_field_data = false` |
| PageSpeed fails / quota | SEO shown + "Speed test failed. Retry" | `allSettled`, partial data |
| Too many redirects / not HTML | "This URL doesn't return a web page" | Redirect limit, content-type check |
| Supabase / network down | Friendly error + retry; public pages still load | CDN keeps serving ISR pages |

### 2.7 Funnel metrics (from Week 4)

| Step | Event | Target (first month) |
|---|---|---|
| Visit | `page_view` | — |
| Started audit | `audit_started` | 30%+ of homepage visits |
| Completed | `audit_completed` | 90%+ of started |
| Took action | `fix_copied` / `compare_started` | 25%+ of completed |
| Shared | `share_clicked` / `badge_copied` | 5%+ of completed |
| Came back | `return_visit` (7 days) | 10%+ |

---

## 3. 4-Week Roadmap (Build + Learn)

Time plan: ~1.5–2 hrs on weekdays, ~4–5 hrs on weekend days.

### Week 1 — Backend foundation + quick deploy

**Build**
- [x] Repo: Next.js (App Router + TS + Tailwind + `src/`), pnpm, pushed to GitHub
- [x] URL parser `parseAuditUrl` + Vitest tests
- [x] Google API key (restricted to PSI + CrUX), saved as Supabase secret
- [x] Supabase CLI + link
- [x] Migration: all tables + RLS + rate-limit function + Realtime
- [x] Generate database types
- [x] `audit-url` Part 1 — CORS, validation, cache, rate limit, job + dedupe, `202` reply (deployed + tested 22 Dec)
- [x] `audit-url` Part 2 — SSRF DNS check, fetch HTML (timeout, size, redirects, content-type, 4xx/5xx), parse head + H1–H3, robots.txt, sitemap.xml (soft-404 safe), `isPrivateIp` tests (done 23 Dec)
- [x] `audit-url` Part 3 — PSI mobile/desktop in parallel (field + lab, `fieldScope`), score, save `audits` + `audit_history`, cache works (done 28 Dec). CrUX History API moved to Week 3 (trend charts).
- [x] Basic homepage search box → validate, invoke, poll job, show raw result (done 29 Dec)
- [x] Deploy to Vercel → https://tag-vulture.vercel.app (30 Dec)

**Learn — System Design**
- [ ] Cache-aside pattern + TTL
- [ ] Async job pattern (return job id, work in background)
- [ ] Rate limiting (fixed window vs sliding window vs token bucket)
- [ ] Race conditions + atomic upsert
- [ ] Idempotency / request dedupe (partial unique index)
- [ ] Row Level Security
- [ ] CORS
- [ ] SSRF — what it is and how to block it

**Learn — Performance**
- [ ] TTFB — what affects it
- [ ] Parallel vs sequential calls (`Promise.all` vs `allSettled`)
- [ ] Lab data vs field data (Lighthouse vs CrUX), p75

**Learn — SEO**
- [ ] What Googlebot reads: title, meta description, canonical, robots meta
- [ ] robots.txt vs sitemap.xml vs noindex
- [ ] JSON-LD basics

**Tips**
- Draw the flow on paper before writing code.
- Test the SSRF guard with `localhost`, `127.0.0.1`, `169.254.169.254`, `2130706433`.
- Open 3 real sites in DevTools → Network → look at TTFB.

**Practice questions**
- "Design a service that audits any URL."
- "How would you stop one user from using all your API quota?"
- "Why return a job id instead of waiting for the result?"
- "What is RLS and why does Supabase need it?"
- "What is a race condition? How did you avoid one?"

### Week 2 — Progressive UI + Next.js fixes

**Build (in this order — logic first, then UI)**
- [x] 1. Shared data contract: `supabase/functions/_shared/audit-types.ts` (`SeoData`, `VitalsData`) used by the function **and** the app
- [x] 2. `src/lib/audit/seo-rules.ts` — pure function `runSeoChecks(seo)` → pass/warn/fail list + Vitest tests (boundary values)
- [ ] 3. `/audit/[domain]` page shell: server reads `audits`; "not audited yet" state; homepage redirects here after submit (job id in `sessionStorage`)
- [ ] 4. `AuditProgress` island on the audit page (polling now; Realtime decided together with the `audit_jobs` lock-down)
- [ ] 5. Score header with "Last checked X ago" + Re-run
- [ ] 6. Vitals gauges with 3 states: field / lab-only / no real-user data (+ `fieldScope` label)
- [ ] 7. SEO X-ray (renders `runSeoChecks`) + social preview: Google + WhatsApp
- [ ] 8. Fix generator: top 10 issues with copy-paste code (Next.js-specific when `framework.nextjs`)
- [ ] 9. Homepage: example chips, recently audited
- [ ] 10. All error states from 2.6 + fixed-height skeletons → CLS 0.00
- [ ] 11. Re-run Lighthouse: still 99–100 after the new UI

**Learn — System Design**
- [ ] Polling vs long-polling vs SSE vs WebSockets
- [ ] Job status as a state machine
- [ ] Graceful partial failure

**Learn — Performance**
- [ ] CLS — causes and fixes
- [ ] INP — long tasks, main thread, `useTransition`, code splitting
- [ ] Bundle analysis (`@next/bundle-analyzer`)

**Learn — SEO**
- [ ] Open Graph + Twitter card tags
- [ ] Social crawlers don't run JS → tags must be in server HTML
- [ ] Heading structure

**Tips**
- DevTools → Performance → record a click → find long tasks.
- DevTools → Rendering → "Layout Shift Regions".
- Write each fix in `lib/fixes.ts` as data (id, check, message, code).
- Walk through journey 2.2 yourself after building.

**Practice questions**
- "When would you pick SSE over WebSockets?"
- "How do you fix a bad INP on a React page?"
- "What causes CLS and how do you prevent it?"

### Week 3 — Programmatic SEO + speed engineering

**Build**
- [ ] Seed 100–200 domains into `sites` (not current employer)
- [ ] `/audit/[domain]` with ISR + `generateStaticParams` + `dynamicParams`
- [ ] On-demand revalidation via DB webhook → `/api/revalidate`
- [ ] Trend chart (CrUX History API / `audit_history`)
- [ ] `/compare/[a]-vs-[b]` and `/benchmarks/[category]`
- [ ] Internal links on every audit page
- [ ] `generateMetadata`, JSON-LD (SoftwareApplication, FAQPage, BreadcrumbList)
- [ ] `sitemap.ts` (with `lastModified`), `robots.ts`, `next/og`
- [ ] Google Search Console: verify + submit sitemap
- [ ] Own app → keep 99–100 mobile Lighthouse **after** adding the Week 2 UI (baseline 100 on 30 Dec)
- [x] Cut unused JS: lazy-load `@supabase/supabase-js` on submit/focus → 110 → 55 KiB (done early, 30 Dec)
- [ ] Find what the remaining ~55 KiB unused JS is (bundle analyzer / source maps) and the 1 long task on mobile
- [ ] Check legacy JS (~14 KiB polyfills) and render-blocking CSS (~150ms on mobile)

**Learn — System Design**
- [ ] SSG vs ISR vs SSR vs CSR
- [ ] CDN caching, `Cache-Control`, `s-maxage`, stale-while-revalidate
- [ ] Time-based vs on-demand revalidation
- [ ] Thundering herd / cache stampede

**Learn — Performance**
- [ ] React Server Components
- [ ] LCP fixes: `priority`, `fetchpriority`, preload, image sizes
- [ ] `next/font`

**Learn — SEO**
- [ ] Programmatic SEO + thin content risk
- [ ] Internal linking and hub pages
- [ ] Canonical URLs
- [ ] Crawl budget, Search Console indexing

**Tips**
- `curl -I` your ISR page → check `x-vercel-cache` (HIT / STALE / MISS).
- Google Rich Results Test for structured data.

**Practice questions**
- "How would you serve 1 lakh SEO pages cheaply?"
- "What happens when an ISR page expires and 1,000 users hit it at once?"
- "How do you improve LCP for a hero image?"

### Week 4 — Growth, quality, launch

**Build**
- [ ] SVG badge `/api/badge/[domain]` + Badge modal
- [ ] Share button + compare box
- [ ] Funnel events: `lib/track.ts` → `/api/events` → `events`
- [ ] RUM: `web-vitals` → `/api/rum` → `/stats`
- [ ] Supabase Cron: nightly refresh, stuck-job cleanup, old `rate_limits` cleanup
- [ ] GitHub Actions: Lighthouse CI + Playwright tests for journey 2.2
- [ ] Restrict CORS to the real domain
- [ ] Lock down `audit_jobs` reads: remove public SELECT, add RPC `get_audit_job(id)` (least privilege, topic 2.32)
- [ ] Request indexing for key pages
- [ ] README case study: diagram, journey, decisions, numbers
- [ ] LinkedIn launch post with data

**Learn — System Design**
- [ ] Batch jobs, quotas, retries with exponential backoff
- [ ] Observability: logs, metrics, error tracking
- [ ] CI quality gates

**Learn — Performance**
- [ ] RUM vs synthetic monitoring
- [ ] Performance budgets
- [ ] p75 / p95 — why percentiles

**Learn — SEO**
- [ ] Backlinks and badges
- [ ] Search Console reports
- [ ] Titles that get clicks

**Practice questions**
- "How do you know your site is fast for real users?"
- "How would you schedule 10,000 audits a night with a 25k/day API limit?"
- "How did you measure if your product was successful?"

---

## 4. Learning Tracker

| Area | Topic | Where in project | Status |
|---|---|---|---|
| System Design | Cache-aside + TTL | `audits`, 24h cache | 🟡 |
| System Design | Async jobs | `audit_jobs` + `waitUntil` | 🟡 |
| System Design | Rate limiting | `hit_rate_limit` | 🟡 |
| System Design | Race conditions / atomic upsert | `hit_rate_limit` | 🟡 |
| System Design | Idempotency / dedupe | partial unique index | 🟡 |
| System Design | Row Level Security | migration RLS policies | 🟡 |
| System Design | CORS | `_shared/http.ts` | 🟡 |
| System Design | SSRF / security | `url.ts`, `ssrf.ts` | 🟡 |
| System Design | Realtime vs polling | job progress UI | ⬜ |
| System Design | Graceful failure | error states 2.6 | ⬜ |
| System Design | Rendering strategies | `/audit`, `/compare`, `/` | ⬜ |
| System Design | CDN + revalidation | ISR + webhook | ⬜ |
| System Design | Batch + quotas + backoff | nightly cron | ⬜ |
| System Design | Observability + CI gates | logs, Lighthouse CI | ⬜ |
| Performance | Lab vs field, p75 | vitals gauges | ⬜ |
| Performance | TTFB | edge function + CDN | ⬜ |
| Performance | LCP | hero image, fonts | ⬜ |
| Performance | CLS | skeletons | ⬜ |
| Performance | INP | long tasks | ⬜ |
| Performance | RSC + bundle size | analyzer | ⬜ |
| Performance | RUM + budgets | `/api/rum`, CI | ⬜ |
| SEO | Head tags + canonical | SEO X-ray | ⬜ |
| SEO | robots / sitemap / noindex | `sitemap.ts`, `robots.ts` | ⬜ |
| SEO | Structured data | JSON-LD | ⬜ |
| SEO | Social tags | social preview | ⬜ |
| SEO | Programmatic SEO + thin content | `/audit` pages | ⬜ |
| SEO | Internal linking | benchmark hubs | ⬜ |
| SEO | Search Console | indexing, reports | ⬜ |
| SEO | Backlinks | badge | ⬜ |
| Product | User journey + funnel | Part 2, `events` | ⬜ |

**Learning rules**
1. Learn a topic **while** you build the part that uses it.
2. After each topic: write 5 lines in your own words in `docs/learning.md` ("In my own words" line under each topic). Checklists, experiments and interview revision live there too.
3. Explain it out loud in 2 minutes. If you can't, it stays 🟡.
4. Every weekend: answer that week's practice questions without notes.

---

## 5. Decision Log

| # | Decision | Options considered | Why this one | Trade-off |
|---|---|---|---|---|
| 1 | Async job + Realtime | wait for full result / polling / Realtime | PSI takes 10–30s; show SEO in 1s | More moving parts |
| 2 | ISR for audit pages | SSR / SSG / ISR | Fast from CDN, fresh daily, cheap | Up to 24h old (fixed with on-demand) |
| 3 | 24h cache in Postgres | no cache / Redis / Postgres | Already have Postgres, saves API quota | Slower than in-memory |
| 4 | Live result on public `/audit/[domain]` | separate result page / same page | One URL to share; lands on SEO page | Job id in `sessionStorage` to keep page static |
| 5 | Cache check before rate limit | rate limit first / cache first | Cached answers are free; browsing never hits the limit | Cache lookups are unlimited (cheap anyway) |
| 6 | pnpm | npm / pnpm | Faster, strict dependencies, less disk | Must approve build scripts (`pnpm approve-builds`) |
| 7 | Shared code in `supabase/functions/_shared/` | duplicate code / shared folder | One URL parser for browser + server | Shared code can't use Deno/Node-only APIs |
| 8 | Dedupe with partial unique index | check-then-insert in code / DB index | Database guarantees it, no race | Stuck jobs need cleanup cron |
| 9 | Hash IP with secret salt | store IP / plain hash / salted hash | Privacy; can't be reversed | Salt must stay secret |
| 10 | TTFB source | own fetch timing / PSI lab / CrUX field | CrUX = real users; PSI lab as fallback | Own `ttfbMs` + `redirectMs` kept as diagnostic only (one sample, one location) |
| 11 | Store raw facts in `seo_data`, judge them later | save pass/fail in DB / save raw facts + rules in code | Rules (e.g. title length) can change without re-auditing every site | Rules run on every page view (cheap) |
| 12 | Overall score (V1) = mobile PageSpeed score | mobile / average / mobile+SEO mix | Google ranks mobile-first; mobile is the harder test; simple to explain | SEO not in score yet (Week 2 rules) |
| 13 | Cache only if the mobile speed test worked | always cache / cache only good results | A failed test (quota, timeout) shouldn't be served to everyone for 24h | Failed audits are re-run next time (costs a call) |
| 14 | | | | |

---

## 6. Numbers Log (for README + resume)

| Week | Metric | Value |
|---|---|---|
| 1 | Cached lookup time | End-to-end from laptop (curl): **~0.33s warm**, ~0.8–1.8s cold start. Includes network + TLS + function start; DB part not measured yet |
| 1 | Edge function cold / warm time | Cold ~1.8s, warm ~0.33s (cached path, end-to-end) |
| 1 | Time to first SEO result | |
| 1 | Own app Lighthouse — baseline (30 Dec, homepage only) | Mobile: Perf 100 · A11y 100 · BP 100 · SEO 100 · FCP 0.9s · LCP 0.9s · TBT 0ms · CLS 0 · SI 1.2s. Desktop: 100 all · FCP/LCP 0.2s · SI 0.5s. Warnings: unused JS ~110 KiB, legacy JS ~14 KiB, render-blocking (~150ms mobile), network dependency tree |
| 1 | After lazy-loading supabase-js + removing unused fonts (30 Dec) | **Unused JS 110 → 55 KiB (−50%)**. Mobile: FCP/LCP 0.9s, SI 0.9s, TBT 20ms (1 long task), CLS 0. Desktop: FCP/LCP 0.2s, SI 0.3s, TBT 0–10ms (varies between runs of the same deploy) |
| 3 | Own app mobile Lighthouse (after Week 2 UI + Week 3 pages) | |
| 3 | Pages submitted / indexed | |
| 4 | Own app real-user LCP / INP / CLS (p75) | |
| 4 | Users / audits after launch | |
| 4 | Funnel: visit → audit → action → share | |

---

## 7. Commands Cheat Sheet

| What | Command |
|---|---|
| Run app | `pnpm dev` |
| Run tests | `pnpm test` |
| New migration | `pnpm supabase migration new <name>` |
| Preview DB push | `pnpm supabase db push --remote --dry-run` |
| Push DB | `pnpm supabase db push --remote` |
| Migration status | `pnpm supabase migration list --remote` |
| Regenerate types | `pnpm supabase gen types typescript --remote > src/lib/supabase/database.types.ts` |
| Deploy function | `pnpm supabase functions deploy audit-url` |
| Set secret | `pnpm supabase secrets set NAME=value` |
| List secrets | `pnpm supabase secrets list` |

**Remember:** this CLI version targets the **local** Docker database by default. Always add `--remote` for database commands.

---

## Later (after 4 weeks)

- [ ] Own domain
- [ ] Before ads: move off Vercel Hobby (non-commercial only)
- [ ] CLS-safe `<AdSlot />`, affiliates
- [ ] Pro tier: weekly monitoring + email alerts (Razorpay)

## Risks to remember

- Supabase free projects pause when inactive → cron keeps it awake
- Many sites have no CrUX data → handle "no real-user data"
- Thin content on programmatic pages → unique data per page
- Stuck jobs block a domain → cleanup cron
- If behind: stretch Week 2, never skip Week 3
