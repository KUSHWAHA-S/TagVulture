# TagVulture — Debugging Playbook

How to find and fix problems, step by step. Every entry follows the same shape:

> **Where you see it → What it means → Steps to find the cause → Fix → Verify**

Add a new entry every time you debug something new. In interviews, "tell me about a bug you fixed" is answered straight from this file.

**Contents**
- 0. The debugging method (use every time)
- 1. Tools cheat sheet
- 2. Performance (PageSpeed / Lighthouse)
- 3. Edge Function & database
- 4. Frontend & deploy
- 5. Data & numbers

---

## 0. The debugging method

1. **Reproduce it.** Make the problem happen again on purpose. If you can't reproduce it, you can't prove you fixed it.
2. **Read the evidence first.** Error message, status code, `error` column, logs. Don't guess before reading.
3. **Make one guess (hypothesis).** "I think it's X because Y."
4. **Test the guess with the smallest experiment.** `curl`, DevTools, one `console.log`, one query.
5. **Fix one thing at a time.** Changing three things at once means you don't know which one worked.
6. **Verify** with the same steps that showed the problem.
7. **Write it down here.**

**Golden rule:** guess → measure → fix → measure again.

---

## 1. Tools cheat sheet

| Tool | Use it for |
|---|---|
| **DevTools → Network** | Which requests run, status codes, size, timing, headers |
| **DevTools → Coverage** (`Cmd+Shift+P` → "Show Coverage") | % of each JS/CSS file that is unused on load |
| **DevTools → Sources** (`Cmd+F` inside a file) | What's inside a minified file (search library names) |
| **DevTools → Performance** | Long tasks, what blocks the main thread (INP/TBT) |
| **DevTools → Rendering → Layout Shift Regions** | What moves on screen (CLS) |
| **PageSpeed Insights / Lighthouse** | Scores + which audits fail; expand each item for file lists |
| **Supabase → Table Editor** | Look at rows: `status`, `error`, `seo_data`, `vitals_data` |
| **Supabase → Edge Functions → Logs** | `console.error` output, crashes, cold starts |
| **`curl -i`** | Status + headers + body of any URL or API |
| **`curl -I`** | Headers only (redirects, `content-type`, cache headers) |
| **`time <command>`** | How long something takes; `0% cpu` = it was waiting |
| **`jq`** | Read big JSON responses (`jq '.a.b | keys' file.json`) |
| **`pnpm build`** | Catch type/build errors before Vercel does |

---

## 2. Performance (PageSpeed / Lighthouse)

### 2.1 "Reduce unused JavaScript"
**Where you see it:** PageSpeed → Diagnostics → *Reduce unused JavaScript — Est savings of X KiB*.
**What it means:** the browser downloads and parses JS that doesn't run during page load. Costs download time, CPU (parse/compile) and mobile data.
**Steps to find the cause:**
1. In PageSpeed, **expand the item** → list of files (`/_next/static/chunks/….js`) with size and savings. Note the biggest.
2. Open the site → **DevTools → Coverage** → reload. Sort by *Unused bytes*. Find the same big file.
3. Click it → opens in **Sources**. Red bars = code that never ran.
4. `Cmd+F` inside the file for library names (`supabase`, `realtime`, `postgrest`, `react-dom`…). Minified code keeps recognisable strings.
5. For a full map: run a **bundle analyzer** → which npm package is in which chunk, and how big.
6. Ask: *is this code needed on load, or only after a user action?*
**Too many files / don't know what to search for?** Don't search blindly — make the tools show you the library names:
- **Start from your own list:** `dependencies` in `package.json` = everything that *can* be in your JS. Only a few are big.
- **Only look at the top 1–2 files by unused bytes.** Small files aren't worth the time (80/20).
- **Bundle analyzer** (best): draws every chunk with the **npm package names and sizes** inside. Check your Next.js version's docs / `pnpm next --help` for the analyzer command (Turbopack), or `@next/bundle-analyzer` with a webpack build.
- **Source maps locally:** set `productionBrowserSourceMaps: true` in `next.config.ts` → `pnpm build && pnpm start` → now DevTools Coverage, Sources and the Lighthouse **Treemap** show real paths like `node_modules/@supabase/realtime-js/…`. Turn it off again (or keep it off in production).
- **Dev mode for names, production for sizes:** `pnpm dev` code isn't minified, so names are readable — but sizes are not realistic. Measure sizes on a production build.

**Fix:**
- Needed only after an action (click, scroll) → **lazy load** it: `const { x } = await import("…")` inside the handler, or `next/dynamic` for components.
- Not needed at all → remove the import / library.
- Needed on load → leave it (some framework code always stays).
**Verify:** run Coverage + PageSpeed again → the KiB number should drop. Write before/after in the Numbers Log.
**Seen in TagVulture:** 30 Dec — ~110 KiB unused on the homepage; guess = `@supabase/supabase-js` imported at the top of `AuditForm` but only used on submit. **Fixed same day:** dynamic `import()` on submit + preload on input focus + `try/catch` around the import (it's a network request now) → **110 → 55 KiB**.

### 2.2 "Render-blocking requests"
**Where you see it:** PageSpeed → Insights → *Render-blocking requests — Est savings of X ms*.
**What it means:** files in `<head>` (usually CSS) that must download **before the browser can paint anything**.
**Steps to find the cause:**
1. Expand the item → which URLs block (usually `/_next/static/css/….css`, sometimes fonts or third-party CSS).
2. **DevTools → Network**, filter **CSS** → check the file size and how long it takes on "Slow 4G" (Network throttling dropdown).
3. Check if the CSS contains styles for things not on this page (Coverage tab works for CSS too).
**Fix:**
- Keep CSS small (Tailwind already removes unused classes).
- Remove third-party CSS from `<head>` if not needed on first paint.
- Inline the small critical CSS (check what your Next.js version supports) — only if the saving is worth it.
- Often the right answer for one small CSS file is: **accept it** — 150ms on a simulated slow phone, score still 100.
**Verify:** PageSpeed again; FCP/LCP and the "Est savings" should go down.
**Seen in TagVulture:** 30 Dec — ~150ms on mobile, score still 100. Watch it as the UI grows.

### 2.3 "Legacy JavaScript"
**Where you see it:** PageSpeed → Insights → *Legacy JavaScript — Est savings of X KiB*.
**What it means:** code transformed or polyfilled for **old browsers** (e.g. old ways to write `Array.prototype.at`, classes, `async`), which modern browsers don't need.
**Steps to find the cause:**
1. Expand the item → which file and **which polyfills/transforms** it found.
2. Decide: is it **your code**, a **library**, or the **framework's** own polyfills?
3. Check if `package.json` has a `browserslist` that targets very old browsers.
**Fix:**
- Your code → make sure the build targets modern browsers (don't add old targets in `browserslist`).
- A library → look for a modern (ESM) build or a lighter alternative.
- Framework polyfills → usually can't be removed; accept it.
**Verify:** PageSpeed again; KiB number drops.
**Seen in TagVulture:** 30 Dec — ~14 KiB. Low priority.

### 2.4 "Network dependency tree"
**Where you see it:** PageSpeed → Insights → *Network dependency tree*.
**What it means:** a **chain** of requests where each file is only discovered after the previous one loaded (HTML → CSS → font → …). Long chains delay rendering.
**Steps to find the cause:**
1. Expand the item → see the chain and the longest path.
2. **DevTools → Network** → the *Initiator* column shows who requested each file.
**Fix:**
- Shorten the chain: don't load files that load other files on the critical path.
- **Preload** truly important resources (`<link rel="preload">`, `next/font` does this for fonts).
- Self-host fonts with `next/font` instead of a CSS link to Google Fonts.
**Verify:** the chain gets shorter in the report; LCP improves.
**Seen in TagVulture:** 30 Dec — flagged on mobile + desktop; check the chain in Week 3.

### 2.5 Resources downloaded but never used (fonts)
**Where you see it:** often hidden inside *Network dependency tree* / extra requests; DevTools → Network → filter **Font**.
**What it means:** files the page downloads (and Next.js may **preload**) but never displays.
**Steps to find the cause:**
1. DevTools → Network → filter **Font** → reload → which font files load?
2. DevTools → Elements → select `<body>` → **Computed → font-family** → which font is actually shown?
3. If they don't match, the downloaded font is wasted.
**Fix:** use the font (apply its class / CSS variable) **or** remove the `next/font` call. Don't keep both.
**Verify:** Network → Font shows only fonts you use.
**Seen in TagVulture:** 30 Dec — `layout.tsx` loaded Geist + Geist Mono, but `globals.css` set `body { font-family: Arial }` → both fonts wasted. Removed the font calls (kept Arial).

### 2.6 Same deploy, different numbers on each run
**Where you see it:** PageSpeed run twice → e.g. desktop TBT 10ms, then 0ms.
**What it means:** normal lab variability, not a code change.
**Steps:** run 3–5 times; look at the median; check if the change is bigger than the run-to-run spread.
**Fix:** nothing to fix for small values. Only act on changes that repeat.
**Seen in TagVulture:** 30 Dec — desktop TBT 10ms → 0ms on the same deploy; mobile TBT 20ms with "1 long task found".

### 2.7 Lab score is good but real users are slow (or the opposite)
**Where you see it:** PageSpeed "Discover what your real users are experiencing" vs the lab "Diagnose performance issues" disagree.
**What it means:** lab = one simulated device/network; field (CrUX) = real users over 28 days.
**Steps:** check `origin_fallback` (page vs whole site), check if field data exists at all, compare mobile vs desktop.
**Fix:** trust **field** for "how users feel", use **lab** to find *why*.
**Seen in TagVulture:** Zerodha lab LCP 4.8s vs field 1.3–1.9s; our own site has no field data yet (new site).

---

## 3. Edge Function & database

### 3.1 A job's `seo_data` (or `vitals_data`) is `null`
**Where you see it:** Table Editor → `audit_jobs` → empty column.
**Steps to find the cause:**
1. Sort by `created_at` desc — are you looking at the **newest** row?
2. Read the row's **`status`** and **`error`**.
3. Match the error: old message ("Audit steps not built yet…") = **old code still deployed**; `FETCH_FAILED` / `DNS_*` / `SITE_ERROR` = page fetch failed before SEO existed (null is correct); `INTERNAL` = a bug → read logs.
4. **Edge Functions → Logs** → find `runAudit crashed` / `updateJob failed`.
**Fix:** redeploy (`pnpm supabase functions deploy audit-url`), or fix the bug shown in the logs.
**Verify:** curl again, wait for background work (3–20s), check the new row.
**Seen in TagVulture:** 23 Dec — Part 2 code was not deployed yet.

### 3.2 Function replies `401 Unauthorized`
**What it means:** the gateway checks for a JWT, but the new publishable keys (`sb_publishable_…`) aren't JWTs.
**Fix:** `supabase/config.jsonc` → `functions.audit-url.verify_jwt = false`, redeploy. The function is public by design; protection = rate limit.

### 3.3 Function replies `500 "Server not configured"`
**What it means:** our own fail-fast check — `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing in the function's environment.
**Steps:** `pnpm supabase secrets list`; check which variable is missing.
**Fix:** use the variable the platform provides / set the secret; redeploy.

### 3.4 Function replies `429` while you're testing
**What it means:** you hit your own rate limit (10 audits / hour / IP).
**Fix (testing only):** Table Editor → `rate_limits` → delete your row, or wait for the next hour.

### 3.5 A job stays `pending` / `seo_done` forever, and the domain can't be audited again
**What it means:** the background work crashed or was killed (time limit) without marking the job `failed`; the **partial unique index** blocks new jobs for that domain.
**Steps:** check logs for wall-clock / CPU limit messages; check `updated_at` of the stuck row.
**Fix:** mark it `failed` in the Table Editor; long-term: the cleanup cron (Week 4) + time budget (all timeouts < 150s).

### 3.6 The cache never hits (`status: "cached"` never returned)
**Steps:** Table Editor → is there a row in `audits` for the domain? Is `updated_at` recent? Did the mobile speed test fail (we don't cache failures)?
**Common causes:** results only saved to `audit_jobs`; `updated_at` not set on update (`default now()` only works on INSERT); a different domain key (`www.` vs no `www.`).

### 3.7 CLI: `failed to connect to postgres … 127.0.0.1:54322 … ECONNREFUSED`
**What it means:** the CLI is talking to a **local** Docker database by default.
**Fix:** add `--remote` to database commands (`db push --remote`, `migration list --remote`, `gen types … --remote`).

### 3.8 "Docker is not running" warning on deploy
**What it means:** nothing — without Docker, functions are bundled on Supabase's servers. Safe to ignore.

---

## 4. Frontend & deploy

### 4.1 The function's real error message doesn't show in the UI
**What it means:** `supabase.functions.invoke` puts non-2xx replies in `error` with a generic message.
**Fix:** `if (error instanceof FunctionsHttpError) { const body = await error.context.json(); body.error }`.
**Verify:** trigger a 400 (`localhost`) and a 429 → the UI shows your function's own text.

### 4.2 Vercel build fails: "Missing NEXT_PUBLIC_SUPABASE_URL …"
**What it means:** `NEXT_PUBLIC_` variables are **baked in at build time**; they weren't set before the build.
**Fix:** Vercel → Project → Settings → Environment Variables → add them → Deployments → **Redeploy**.

### 4.3 `pnpm dev` works but `pnpm build` / Vercel fails
**What it means:** dev only compiles pages you open; build checks everything.
**Fix:** always run `pnpm build` locally before pushing; read the first error only, fix, rebuild.

### 4.4 Browser `fetch` to another site fails with a CORS error
**What it means:** browsers block reading responses from other domains unless they allow it.
**Fix:** do it on the server (Edge Function / route handler). For your own function: answer `OPTIONS` + send `Access-Control-Allow-*` headers.

### 4.5 Polling keeps running after the job ended / user left
**Fix:** `setTimeout` chain + `cancelled` flag + `clearTimeout` in the `useEffect` cleanup; stop on `done` / `failed` / deadline.

### 4.6 Page title shows "Create Next App"
**What it means:** the default metadata in `layout.tsx` was never replaced; pages without their own title fall back to it.
**Fix:** `title: { default, template }` in `layout.tsx`. **Verify:** check the tab title on `/` and on a 404 page.

---

## 5. Data & numbers

### 5.1 A number looks 100× too big or too small
**Steps:** look at the **raw API response** (`curl … -o scratch/x.json`, then `jq`) and the API docs; check units and types.
**Seen in TagVulture:** PageSpeed field CLS is **CLS × 100**; CrUX API CLS is a **string**. Bug was hidden because Zerodha's CLS was `0` — test with data that makes bugs visible.

### 5.2 A perfect value shows as "no data"
**Cause:** `value || null` turns `0` into `null`. **Fix:** `value ?? null`.

### 5.3 `0.29 * 100 = 28.999999999999996`
**Cause:** floating-point. **Fix:** `Math.round()`; never compare floats with `===`.

### 5.4 The same measurement gives very different times
**Steps:** run it 3+ times; check cold vs warm (first run slower); check *what* the number includes (network, TLS, function start).
**Seen in TagVulture:** cached request: cold ~1.8s, warm ~0.33s (end-to-end from laptop).

### 5.5 `X is not defined` right after a `try { }` block
**Cause:** `const`/`let` are block-scoped. **Fix:** declare with `let` before the `try`, assign inside.
