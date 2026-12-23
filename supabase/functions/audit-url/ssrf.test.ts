import { describe, it, expect } from "vitest";
import { isPrivateIp } from "./ssrf.ts";

describe("isPrivateIp", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1",
    "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1",
    "::1", "::", "fd00::1", "fe80::1", "::ffff:127.0.0.1",
    "999.1.1.1", "abc",
  ])("blocks %s", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "104.18.20.1", "172.15.0.1", "172.32.0.1", "192.169.1.1", "2606:4700::1111"])(
    "allows %s",
    (ip) => {
      expect(isPrivateIp(ip)).toBe(false);
    },
  );
});