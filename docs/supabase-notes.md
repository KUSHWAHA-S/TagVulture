# Supabase notes

Things to remember when working with the TagVulture database.

## 1. Regenerating types

The file `src/lib/supabase/database.types.ts` is generated from the real database. Do not edit it by hand.

Run this command:

```bash
pnpm supabase gen types typescript --remote > src/lib/supabase/database.types.ts
```

- Use `--remote`. The old `--linked` flag still works but is deprecated and will be removed in Supabase CLI v4.
- Run it again after every schema change (every new migration), so the types always match the database.
- Check the `Target:` line in the output. It tells you which project the types come from.

## 2. Using the types

Pass the `Database` type to the Supabase client. Then every query is type-checked: wrong table names, wrong columns and wrong value types become errors in the editor.

```ts
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

const supabase = createClient<Database>(url, key);

// Typed: `data` knows the shape of the audits table
const { data } = await supabase.from("audits").select("domain, score");
```

## 3. Rate-limit table growth (to do later)

The `rate_limits` table gets one row per user (IP hash) per time window. Nothing deletes old rows, so the table grows forever.

This is fine while traffic is small. Later, add a scheduled cleanup, for example a daily `pg_cron` job:

```sql
delete from public.rate_limits
where window_start < now() - interval '1 day';
```

Add it as a new migration, then regenerate the types (see section 1).
