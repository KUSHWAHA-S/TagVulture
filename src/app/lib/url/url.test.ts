import { describe, it, expect } from "vitest";
import { MAX_URL_LENGTH } from "./constants";
import { parseAuditUrl } from "./url";

describe("parseAuditUrl", () => {
  it("adds https and finds the domain", () => {
    expect(parseAuditUrl("Example.com")).toEqual({
      ok: true,
      url: "https://example.com/",
      domain: "example.com",
    });
  });

  it("removes www from the domain and drops the hash", () => {
    expect(parseAuditUrl("https://www.example.com/pricing#plans")).toEqual({
      ok: true,
      url: "https://www.example.com/pricing",
      domain: "example.com",
    });
  });

  it("rejects a URL longer than the max length", () => {
    const tooLong = `https://example.com/${"a".repeat(MAX_URL_LENGTH)}`;
    expect(parseAuditUrl(tooLong).ok).toBe(false);
  });

  it.each([
    "",
    "   ",
    "hello",
    "ftp://example.com",
    "http://localhost:3000",
    "http://127.0.0.1",
    "http://2130706433",
    "http://[::1]",
    "http://user:pass@example.com",
    "printer.local",
  ])("rejects %s", (input) => {
    expect(parseAuditUrl(input).ok).toBe(false);
  });
});

//learnings from this test file:
// toEqual checks the whole returned object, so you test both the cleaned URL and the domain.
// it.each runs the same test for every bad input in the list. This keeps the test short, and adding a new bad case takes one line.
// "http://2130706433" is the tricky number form of 127.0.0.1. This test proves the URL cleanup and your IP check work together.