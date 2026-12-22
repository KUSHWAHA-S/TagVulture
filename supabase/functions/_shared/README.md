# _shared

Code used by BOTH the Supabase Edge Functions and the Next.js app.
Write it once here. Never copy it.

| File | What it does |
| --- | --- |
| `url.ts` | `parseAuditUrl`: checks and cleans the URL a user types (SSRF rules) |
| `constants.ts` | Limits and blocked hosts used by `url.ts` |

## How the app uses it

`src/lib/url/url.ts` and `src/lib/url/constants.ts` are one-line re-exports of the files here.
They exist so the app and tests can import from `src/lib/url`.
Do not put logic in them. Change the code in this folder only.

## Rules

- Keep this folder free of Next.js and browser-only code. It must run in Deno (Edge Functions) and Node (app, tests).
- Relative imports inside this folder need the file extension (`./constants.ts`), because Deno requires it.
- Tests live in `src/lib/url/url.test.ts` and run with `pnpm test`.
