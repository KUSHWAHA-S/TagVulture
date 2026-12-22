export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0].trim() || "unknown";
}

export async function hashIp(ip: string): Promise<string> {
  const salt = Deno.env.get("IP_HASH_SALT") ?? "";
  const bytes = new TextEncoder().encode(salt + ip);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}


//x-forwarded-for: the function sits behind Supabase's gateway, so the gateway passes the user's real IP in this header. It can contain a list like user, proxy1, proxy2, and the first value is the user.
// || "unknown": if the header is missing, all those users share one counter. That's safe, because nobody gets unlimited audits.
// salt + ip: a secret string is added before hashing. Without the salt, someone could hash all ~4 billion IPv4 addresses and reverse your hashes. With a secret salt they can't.
// crypto.subtle.digest("SHA-256"): a built-in, standard one-way hash. You can't get the IP back from it.
// .map(b => b.toString(16).padStart(2, "0")): turns the raw bytes into a readable hex string like a8f3… to store in the table.