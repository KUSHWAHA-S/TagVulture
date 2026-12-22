import {
  BLOCKED_HOSTS,
  BLOCKED_SUFFIXES,
  IPV4_PATTERN,
  MAX_URL_LENGTH,
} from "./constants.ts";

export type ParsedUrl =
  | { ok: true; url: string; domain: string }
  | { ok: false; error: string };


export function parseAuditUrl(input: string): ParsedUrl {
  const raw = input.trim();
  if (!raw) {
    return { ok: false, error: "Please enter a website, like example.com" };
  }
  if (raw.length > MAX_URL_LENGTH) {
    return { ok: false, error: "This URL is too long" };
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw);
  const withScheme = hasScheme ? raw : `https://${raw}`;

  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { ok: false, error: "Please enter a valid website, like example.com" };
  }

  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, error: "Only http and https websites can be audited" };
  }
  if (u.username || u.password) {
    return { ok: false, error: "URLs with a username or password are not allowed" };
  }

  const host = u.hostname;
  const isPrivate =
    BLOCKED_HOSTS.includes(host) ||
    BLOCKED_SUFFIXES.some((s) => host.endsWith(s)) ||
    IPV4_PATTERN.test(host) ||
    host.startsWith("[");
  if (isPrivate) {
    return { ok: false, error: "We can only audit public websites" };
  }
  if (!host.includes(".")) {
    return { ok: false, error: "Please enter a full domain, like example.com" };
  }

  u.hash = "";
  const domain = host.replace(/^www\./, "");
  return { ok: true, url: u.toString(), domain };
}


// type ParsedUrl = ... | ... is a discriminated union. TypeScript makes you check ok before you read url or error, so you can't accidentally use a bad URL.
// MAX_LENGTH stops someone from sending a huge string to your function.
// IPV4 regex matches addresses like 127.0.0.1. You block raw IPs because a public website almost always has a domain name.
// BLOCKED_HOSTS / BLOCKED_SUFFIXES are names that point to your own machine or a private network.
// input.trim() removes spaces people paste by mistake.
// hasScheme regex checks whether the text starts with something like https://. If not, you add https://, because most sites use HTTPS today.
// new URL(...) inside try uses the browser's own URL parser and throws on bad input. It also does useful cleanup for free: it lowercases the host, and it turns tricky forms like http://2130706433 into 127.0.0.1. That means your IP check catches them.
// u.protocol check blocks ftp:, file: and similar schemes. You only audit web pages.
// u.username || u.password blocks a common trick for hiding the real host, such as google.com@evil.com.
// isPrivate puts all the "not a public website" checks together. host.startsWith("[") catches IPv6 addresses like [::1], which URL keeps inside square brackets.
// host.includes(".") rejects single words like hello.
// u.hash = "" drops #section, because the server never receives it, so it doesn't change the audit.
// domain = host.replace(/^www\./, "") gives one clean key per site, so www.razorpay.com and razorpay.com share the same page.
// u.toString() returns the cleaned full URL to audit.