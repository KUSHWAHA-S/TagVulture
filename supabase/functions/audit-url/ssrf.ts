import { AuditError } from "./errors.ts";

const DOH_URL = "https://cloudflare-dns.com/dns-query";

type DohAnswer = { type: number; data: string };

async function resolve(host: string, type: "A" | "AAAA"): Promise<string[]> {
  let body: { Answer?: DohAnswer[] };
  try {
    const res = await fetch(`${DOH_URL}?name=${encodeURIComponent(host)}&type=${type}`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) throw new Error(`DoH status ${res.status}`);
    body = await res.json();
  } catch {
    throw new AuditError("DNS_FAILED", "We couldn't look up this domain right now");
  }
  const wanted = type === "A" ? 1 : 28;
  return (body.Answer ?? []).filter((a) => a.type === wanted).map((a) => a.data);
}

export function isPrivateIp(ip: string): boolean {
  if (ip.includes(":")) return isPrivateIpv6(ip);

  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIpv6(ip: string): boolean {
  const v = ip.toLowerCase();
  if (v === "::" || v === "::1") return true;
  if (v.startsWith("fc") || v.startsWith("fd")) return true;
  if (/^fe[89ab]/.test(v)) return true;
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  return false;
}

export async function assertPublicHost(host: string): Promise<void> {
  const [v4, v6] = await Promise.all([resolve(host, "A"), resolve(host, "AAAA")]);
  const ips = [...v4, ...v6];
  if (ips.length === 0) {
    throw new AuditError("DNS_NOT_FOUND", "This domain doesn't seem to exist");
  }
  if (ips.some(isPrivateIp)) {
    throw new AuditError("PRIVATE_ADDRESS", "We can only audit public websites");
  }
}

// DNS over HTTPS (Cloudflare): asks "what are the IPs of zerodha.com?" with a normal fetch. I used this instead of Deno's built-in DNS function because I'm not sure the built-in one is available on Supabase. fetch works everywhere.
// type: 1 = A record (IPv4), type: 28 = AAAA record (IPv6). The filter skips other records in the answer, like CNAME aliases.
// isPrivateIp lists every private or special IP range:
// 10.x, 172.16–31.x and 192.168.x are home and office networks
// 127.x is the machine itself
// 169.254.x is the cloud metadata address, which attackers love
// 100.64–127.x is carrier networks
// 224+ is multicast and reserved addresses
// A bad-looking IP returns true (treated as private). When unsure, block. This is called "fail closed".
// IPv6 rules: ::1 is the machine itself, fc/fd are private networks, and fe8–feb are link-local. ::ffff:1.2.3.4 is an IPv4 address written in IPv6 form, so it's checked again as IPv4.
// ips.some(isPrivateIp): if any IP is private, block. An attacker could return one public and one private IP.
// Promise.all([A, AAAA]): both lookups run at the same time, which is faster.