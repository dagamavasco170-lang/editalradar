import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PayloadTooLargeError,
  readBoundedJsonBody,
} from "./request-body.ts";

describe("readBoundedJsonBody", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects declared oversized bodies before reading", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      headers: { "content-length": "101" },
      body: "{}",
    });

    await expect(readBoundedJsonBody(request, 100)).rejects.toBeInstanceOf(
      PayloadTooLargeError,
    );
  });

  it("limits actual bytes for streamed bodies without Content-Length", async () => {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            JSON.stringify({ data: "x".repeat(200) }),
          ),
        );
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("https://example.test", {
      method: "POST",
      body,
      duplex: "half",
    });

    await expect(readBoundedJsonBody(request, 100)).rejects.toBeInstanceOf(
      PayloadTooLargeError,
    );
    expect(cancelled).toBe(true);
  });

  it("counts UTF-8 bytes rather than JavaScript characters", async () => {
    const requestTooSmall = new Request("https://example.test", {
      method: "POST",
      body: JSON.stringify("é"),
    });
    const requestExact = new Request("https://example.test", {
      method: "POST",
      body: JSON.stringify("é"),
    });

    await expect(readBoundedJsonBody(requestTooSmall, 3)).rejects.toBeInstanceOf(
      PayloadTooLargeError,
    );
    await expect(readBoundedJsonBody(requestExact, 4)).resolves.toBe("é");
  });

  it("parses valid JSON within the byte limit", async () => {
    const payload = { query: "videoaulas", subject: "Português" };
    const raw = JSON.stringify(payload);
    const request = new Request("https://example.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: raw,
    });

    await expect(
      readBoundedJsonBody(request, new TextEncoder().encode(raw).byteLength),
    ).resolves.toEqual(payload);
  });

  it("rejects malformed JSON", async () => {
    const request = new Request("https://example.test", {
      method: "POST",
      body: "{",
    });

    await expect(readBoundedJsonBody(request, 10)).rejects.toThrow(
      SyntaxError,
    );
  });
});
