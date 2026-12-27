# TagVulture — Learning Notes

My notes on System Design, Performance and SEO, learned while building TagVulture.

**How to use this file**
- Every topic has: the main idea, an example, where it lives in the code, and an interview question.
- Fill in **"In my own words"** (max 5 lines) after you understand a topic. If you can't write it, it's still 🟡 in `plan.md`.
- Add new topics at the bottom as we build. Keep it short — this is for revision before interviews.

**Contents**
1. Thinking checklists (use every time)
2. Topic notes
3. Experiments to try
4. Interview quick-revision

---

## 1. Thinking checklists

### 1.1 The senior loop

> **Build the simplest thing that works → try it on real inputs → ask "what can go wrong?" → fix only real problems → repeat.**

- Start from the **requirement** (what the user/product needs), not from code.
- **Test your doubts** with small experiments (`curl`, browser console, a tiny script). See the problem; don't just trust a rule.
- Fix **real** risks, not imaginary ones. Every check adds complexity.
- **Write down why** (Decision Log in `plan.md`). In interviews, "why" matters more than "what".

### 1.2 "What can go wrong?" — for anything from outside

Whenever your code touches something from outside (user input, a network, a file, another API), go through this list:

| Question | What it protects against | In TagVulture |
|---|---|---|
| **Time:** what if it's slow or never answers? | Hanging, bad user experience | 8s fetch timeout |
| **Size:** what if it's huge? | Memory and CPU crash | 2MB HTML limit |
| **Type:** what if it's not what I expect? | Wrong data, wasted work | `content-type` check |
| **Trust:** what if someone sends it to attack me? | Security holes | SSRF checks |
| **Failure:** what does the user see when it breaks? | Confusing errors, leaked info | `AuditError` |
| **Repeat:** what if it happens twice, or at the same time? | Duplicate work, race conditions | Job dedupe (unique index) |
| **Cost:** what if it happens 10,000 times? | Quota, money | Rate limit + cache |
| **Order:** is anything waiting for no reason? | Slowness | Overlap network + parsing |

### 1.3 Two checks, two jobs (URL check vs response checks)

A URL is only an address — it doesn't tell you what's inside. Each check catches things the others can't see.

| Check | When it runs | What it looks at | Catches |
|---|---|---|---|
| `parseAuditUrl` | **Before** the request | The URL text | Typos, `ftp:`, `localhost`, raw IPs |
| `content-type` check | **After** the server replies | Response headers | PDFs, images, videos |
| `readLimited` (2MB) | **While** downloading | Bytes received | Huge pages, servers that lie about their type |

---

## 2. Topic notes

### 2.1 How code reads a website's HTML
**Main idea:** A website is a server that sends back text when asked. Steps: **DNS** (name → IP) → **connect** → **request** `GET /path` → **reply** = status + headers + body (HTML). A browser draws it; our code just reads it.
**Example:** `curl -i https://example.com` shows `HTTP/2 200`, `content-type: text/html`, then the HTML.
**In code:** `supabase/functions/audit-url/fetch-page.ts`
**Interview Q:** *How does a URL become a page?* → DNS, connect, GET, status/headers/body.
**In my own words:**

### 2.2 CORS — why we fetch on the server
**Main idea:** Browsers block a page from reading responses from **another domain** unless that domain allows it. Servers have no such rule. Before a real cross-domain call, the browser sends an `OPTIONS` "may I?" request.
**Example:** `fetch("https://example.com")` from google.com's console fails with a CORS error. Our Edge Function can fetch any site.
**In code:** `supabase/functions/_shared/http.ts` (`corsHeaders`), `OPTIONS` handling in `index.ts`
**Interview Q:** *What is CORS and what is a preflight?*
**In my own words:**

### 2.3 Database tables — one job each
**Main idea:** A table is like one Excel sheet. Each table remembers one kind of thing, and they change in different ways.

| Table | Job | Like… |
|---|---|---|
| `rate_limits` | Count audits per user per hour | Gate counter |
| `audits` | Latest result per site (cache, gets replaced) | Battery icon |
| `audit_jobs` | Progress of a running audit | Bank token number |
| `audit_history` | Every result ever (only adds rows) | Battery usage graph |
| `sites` | Popular sites for leaderboards | Playlist |
| `rum_events` | Own app's real-user speed (Week 4) | Fitness tracker |
| `events` | What users do — funnel (Week 4) | Footfall counter |

**In code:** `supabase/migrations/20261215122511_init.sql`
**Interview Q:** *Why not one big table?* → different jobs, different change patterns, faster queries.
**In my own words:**

### 2.4 Row Level Security (RLS)
**Main idea:** Postgres rules that decide, **row by row**, who can read or change data. Once RLS is on, **nothing is allowed unless a policy allows it**. Needed because Supabase lets the browser talk to the database with a public key.
**Example:** anyone can READ `audits`; nobody but the server (service role key) can WRITE. `rate_limits` has no policies → fully private.
**In code:** RLS section of the init migration
**Interview Q:** *Why can't you just hide the Supabase key?* → the anon/publishable key is public by design; protection must live in the database.
**In my own words:**

### 2.5 Rate limiting (fixed window)
**Main idea:** Allow each user a fixed number of actions in a fixed time (10 audits / hour). Protects quota, server, fairness.
**Example:** ATM daily limit. 11th audit in the hour → `429 Too Many Requests`. New hour → counter resets.
**In code:** `hit_rate_limit()` in the migration, called from `index.ts`
**Interview Q:** *Fixed window vs sliding window vs token bucket?* (learn the other two later)
**In my own words:**

### 2.6 Race condition + atomic upsert
**Main idea:** A race condition is when the result depends on which of two parallel actions runs first. Fix: do read + update in **one atomic step**.
**Example:** two requests both read count 9, both save 10 → one request never counted. `insert … on conflict do update set count = count + 1 returning count` does it in one step.
**In code:** `hit_rate_limit()`
**Interview Q:** *What is a race condition? Give a real example.*
**In my own words:**

### 2.7 Dedupe with a partial unique index (idempotency)
**Main idea:** Let the **database** guarantee "only one running job per domain". "Check, then insert" in code leaves a tiny gap where two requests both pass.
**Example:** two users audit a new site at the same second → second insert fails with `23505` → code returns the existing job id → both watch the same progress.
**In code:** `audit_jobs_one_active_per_domain` index + `23505` handling in `index.ts`
**Trade-off:** a crashed job can block a domain → needs a cleanup cron (Week 4).
**In my own words:**

### 2.8 Cache-aside + TTL
**Main idea:** Check the cache first; on a miss, do the work and save the result. **TTL** (time to live) = how long a result counts as fresh (24h).
**Example:** `zerodha.com` audited 3h ago → reply `cached` instantly, no Google call.
**Decision:** cache check comes **before** the rate limit — cached answers are free, so browsing never hits the limit.
**In code:** cache check in `index.ts`
**In my own words:**

### 2.9 Async job pattern + HTTP 202
**Main idea:** For slow work, reply fast with a **job id**, do the work in the background, let the client watch progress. `202 Accepted` = "got it, not finished yet".
**Example:** bank token number — you don't stand at the desk for 30 minutes.
**In code:** `EdgeRuntime.waitUntil(runAudit(...))` + `return json(..., 202)` in `index.ts`
**Interview Q:** *Why not wait for the full result?* → 10–30s blank screen, lost result on disconnect.
**In my own words:**

### 2.10 Status codes we use
| Code | Meaning |
|---|---|
| 200 | OK (also the `OPTIONS` reply, cached result) |
| 202 | Accepted, still working |
| 400 | Bad input (client's fault) |
| 405 | Wrong method |
| 429 | Too many requests |
| 500 | Our fault (server/database) |

**In my own words:**

### 2.11 Hashing IPs with a salt (privacy)
**Main idea:** Count requests per user without storing personal data. A hash is one-way. A **secret salt** stops attackers from hashing all ~4 billion IPv4 addresses to reverse it.
**In code:** `supabase/functions/audit-url/ip.ts`, secret `IP_HASH_SALT`
**In my own words:**

### 2.12 SSRF — Server-Side Request Forgery
**Main idea:** An attacker makes **your server** request places it shouldn't (internal services, cloud metadata `169.254.169.254`). Any "fetch a user's URL" feature is a target.
**Our layers:**
1. URL text check (no localhost, raw IPs, `.local`)
2. **DNS check** — resolve real IPs, block private ranges (catches `localtest.me` → `127.0.0.1`)
3. **Manual redirects** — check every hop, max 5
4. Time, size, type limits
**Known gap:** **DNS rebinding** (time-of-check vs time-of-use) — `fetch` resolves DNS again; full fix = connect to the checked IP, which this runtime doesn't allow. Risk is lower in Supabase's isolated network.
**In code:** `_shared/url.ts`, `audit-url/ssrf.ts`, `audit-url/fetch-page.ts`
**Interview Q:** *How did you protect your URL fetcher? Is it perfect?*
**In my own words:**

### 2.13 Defense in depth
**Main idea:** Several independent checks, so **one lie or one bypass isn't enough** to hurt you.
**Example:** server says `text/html` but sends a 2GB video → type check fooled, but the 2MB size limit still stops it. Frontend URL check skipped with curl → server runs it again.
**In my own words:**

### 2.14 Overlapping network waiting with CPU work
**Main idea:** Calling an `async` function **starts the work immediately**; `await` only waits. Start the network request first, do CPU work, then `await`. JavaScript has one thread, but **network waiting doesn't need it** — the runtime/OS waits.
**Example:** put water on the stove, cut vegetables while it boils → 4 min instead of 7.
```ts
const siteFilesPromise = checkSiteFiles(origin); // start, don't wait
const tags = parseSeo(html, url);                // CPU work meanwhile
const siteFiles = await siteFilesPromise;        // wait for what's left
```
**Rules:** start and `await` on **separate lines**; `Promise.all` for several async tasks; doesn't help if both tasks are CPU work; every started promise must be awaited or handle its own errors.
**In code:** `run-audit.ts`
**In my own words:**

### 2.15 Expected errors vs bugs
**Main idea:** Expected problems (site down, not HTML) → friendly message to the user. Real bugs → log for you, general message to the user. Never leak stack traces or database errors.
**In code:** `AuditError` in `audit-url/errors.ts`, `catch` in `run-audit.ts`
**In my own words:**

### 2.16 HTML parser vs regex
**Main idea:** Real HTML is messy (attribute order, quotes, case, new lines). Regex breaks; a parser reads HTML like a browser.
**Example:** `/<title>(.*?)<\/title>/` fails on `<TITLE>` or `<title data-rh="true">`.
**In code:** `linkedom` in `audit-url/parse.ts`
**In my own words:**

### 2.17 Requirement first, then code
**Main idea:** Decide what to collect from the product need. SEO X-ray → what **Google** reads (title, description, canonical, robots, headings, JSON-LD). Social preview → what **WhatsApp/LinkedIn** read (`og:*`, `twitter:*`). Next.js fixes → detect `__NEXT_DATA__` / `/_next/`.
**In my own words:**

### 2.18 Which number to trust: field vs lab vs our own measurement
**Main idea:** The same metric (like TTFB) can come from 3 sources. Always **pick one main source and label where each number comes from**.

| Source | What it is | Good | Weak |
|---|---|---|---|
| **CrUX (field)** | Real Chrome users, p75, last 28 days | The truth users feel | Only for sites with enough traffic |
| **PageSpeed (lab)** | One test from Google's lab | Works for any site, has diagnostics | One location, slow (10–30s) |
| **Our fetch timing** | Our one request from Supabase's server | Free, instant (~1s), every site, shows redirect cost | One sample, one location, noisy |

**Decision:** TTFB shown to users = CrUX → else PSI lab. Our own `ttfbMs` + `redirectMs` = quick diagnostic only ("redirects add X ms"), never in the score.
**TTFB definition:** time from starting navigation to the first byte — it **includes redirects**, DNS, connection and TLS. So visitor-style TTFB = `redirectMs + ttfbMs`.
**In code:** `fetch-page.ts` (`ttfbMs`, `redirectMs`), CrUX/PSI in Part 3
**Interview Q:** *Lab data says fast, users say slow — why?* → one test location/device vs real users on real networks and phones.
**In my own words:**

### 2.19 Store raw facts, judge them later
**Main idea:** Save **what you found** (title text, counts, URLs) — not **your verdict** ("title too long ❌"). Judge with rules in code when showing the page.
**Example:** `seo_data.title` = the real title (64 chars). If we later change "max 60" to "max 65", every saved audit is judged by the new rule instantly — no re-audit needed.
**In code:** raw facts in `parse.ts`; rules later in `src/lib/seo-rules.ts` (Week 2)
**Interview Q:** *Why not store pass/fail in the database?* → rules change; facts don't.
**In my own words:**

### 2.20 Review your own code with the checklist
**Main idea:** After code "works", run the "What can go wrong?" table (1.2) over **every place it touches the outside**. Bugs hide in the paths you didn't test.
**Example (Part 2 review):**
- **Failure:** a DNS timeout threw a raw `AbortError` → user saw "Something went wrong" instead of "couldn't look up this domain".
- **Type:** `/sitemap.xml` returned `200` with an **HTML "page not found"** (a **soft 404**) → we said "sitemap found". Status 200 doesn't prove the content is right.
- **Trust/Failure:** a `403` bot-block page was parsed as if it were the real site.
**Boundary-value tests:** test the edges of every range — `172.15.x` (allowed), `172.16.x` (blocked), `172.31.x` (blocked), `172.32.x` (allowed). Off-by-one bugs live at the edges.
**In code:** `ssrf.ts`, `fetch-page.ts`, `site-files.ts`, `ssrf.test.ts`
**Interview Q:** *How do you review your own code?* → walk every outside touch-point through time/size/type/trust/failure; test the edges.
**In my own words:**

### 2.21 JavaScript traps we hit in Part 3
**Main idea:** Small language details cause real bugs. Learn these four.

| Trap | Wrong | Right | Why |
|---|---|---|---|
| **Block scope** | `try { const res = … }` then use `res` after the `try` | `let res;` **before** the `try`, assign inside | `const`/`let` only live inside their `{ }` |
| **`||` vs `??`** | `value || null` | `value ?? null` | `||` also replaces **0** → a perfect CLS of `0` became "no data". `??` only replaces `null`/`undefined` |
| **Missing property** | `m.INP.percentile || null` | `m.INP?.percentile ?? null` | `||` can't save you if `m.INP` itself is missing — `?.` can |
| **Floating point** | `0.29 * 100` → `28.999999999999996` | `Math.round(0.29 * 100)` → `29` | Computers store decimals in binary, so tiny errors appear |

**Testing lesson:** Zerodha's CLS is `0`, so `* 100` and `/ 100` gave the same answer and hid the bug. Test with data that makes bugs **visible**.
**In my own words:**

### 2.22 Don't hide failures as "no data"
**Main idea:** If an API fails, say **"it failed"** — don't return empty/null values that look like "this site has no data". The user (and you) must be able to tell the difference.
**Example:** quota used up → returning `score: null` looks the same as a site Google couldn't score. Throw a clear `AuditError` instead, and let the caller decide.
**In code:** `psi.ts` throws `PSI_TIMEOUT` / `PSI_QUOTA` / `PSI_FAILED`; `run-audit.ts` catches each with `Promise.allSettled`
**In my own words:**

### 2.23 Promise.allSettled vs Promise.all
**Main idea:** `Promise.all` fails **as soon as one** promise fails. `Promise.allSettled` waits for **all** and tells you which succeeded and which failed.
**Example:** mobile test works, desktop test times out → with `allSettled` we still save mobile results and show "desktop failed".
**Use:** `Promise.all` when you need **every** result (DNS A + AAAA); `allSettled` when **partial results are still useful** (mobile + desktop).
**In code:** `run-audit.ts` Part 3
**In my own words:**

### 2.24 Time budget
**Main idea:** Every step's timeout must **add up** to less than the hard limit (Edge Function: 150s wall clock on the free plan). Don't pick timeouts one by one.
**Example:** page fetch (up to ~66s in the worst redirect case) + robots/sitemap (~16s) + PageSpeed (60s, mobile and desktop in parallel) ≈ 142s < 150s. An 80s PageSpeed timeout would break the budget.
**In my own words:**

---

## 3. Experiments to try

| Experiment | What you learn |
|---|---|
| `curl -i https://example.com` | Status, headers, HTML body |
| `curl -I http://zerodha.com` | Redirects (`301` + `location`) |
| `curl -I https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf` | `content-type` decides the type, not the URL |
| `curl -s "https://cloudflare-dns.com/dns-query?name=localtest.me&type=A" -H "accept: application/dns-json"` | A public-looking domain can point to `127.0.0.1` |
| `fetch("https://example.com")` in another site's browser console | CORS blocks it in the browser |
| The `wait` / `busy` timing script (topic 2.14) | Overlap saves time (~400ms → ~300ms) |

---

## 4. Interview quick-revision

- **Why return a job id instead of waiting?** Slow work (10–30s) → reply fast with `202`, work in background, show progress, result safe in DB.
- **How do you stop one user using all your quota?** Rate limit per hashed IP, atomic counter in the DB, `429`.
- **What is RLS?** Row-by-row access rules in Postgres; needed because the browser talks to the DB with a public key.
- **What is a race condition?** Result depends on timing of parallel actions; fix with one atomic statement or a unique index.
- **How do you prevent duplicate jobs?** Partial unique index on active jobs; catch `23505`, return the existing job.
- **What is CORS?** Browser rule for cross-domain reads; server must answer the `OPTIONS` preflight with allow headers.
- **How did you protect against SSRF? Is it perfect?** 4 layers; known gap = DNS rebinding.
- **Why check again on the server if the browser checks?** Anyone can skip the browser (curl). Browser check = UX; server check = protection.
- **Why limit size if you check content-type?** Defense in depth — servers can lie.
- **How does overlapping async work help?** Start network first, do CPU work, then await; total ≈ slower task, not the sum.
