import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setResponseHeader } from "@tanstack/react-start/server";
import { searchGooglePlaces } from "@/lib/data/google-places.server";
import { searchBusinesses } from "@/lib/data/places-search-fn";

// Exercise the handler without the framework's generated RPC transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: () => ({ handler: (handler: unknown) => handler }),
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("@/lib/data/google-places.server", () => ({ searchGooglePlaces: vi.fn() }));

const provider = vi.mocked(searchGooglePlaces);
const query = { query: "cafe du monde", category: "all" as const };

beforeEach(() => {
  provider.mockReset();
  vi.mocked(setResponseHeader).mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("business search server-function boundary", () => {
  it("preserves no-store responses and passes only validated business results to the transport", async () => {
    provider.mockResolvedValue({ status: "ok", data: [] });

    expect(await searchBusinesses({ data: query })).toEqual({ status: "ok", data: [] });
    expect(setResponseHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
    expect(provider).toHaveBeenCalledWith(query);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("preserves the provider's honest missing-configuration state", async () => {
    provider.mockResolvedValue({
      status: "not_connected",
      reason: "Business search is not connected yet.",
    });

    expect(await searchBusinesses({ data: query })).toMatchObject({ status: "not_connected" });
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("classifies unexpected server-function failures without logging raw exceptions", async () => {
    const secret = "synthetic-secret-never-to-be-logged";
    provider.mockRejectedValue(new Error(`${secret}: Authorization, headers, private query data`));

    const result = await searchBusinesses({ data: query });
    expect(result).toEqual({
      status: "error",
      message: "Business search is temporarily unavailable. Try again shortly.",
    });
    expect(console.warn).toHaveBeenCalledExactlyOnceWith("[Queueless Places]", {
      category: "server_function",
      stage: "server_function",
      upstreamStatus: null,
    });
    expect(JSON.stringify([result, vi.mocked(console.warn).mock.calls])).not.toContain(secret);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(query.query);
  });

  it("also safely classifies a runtime response-header failure before calling Google", async () => {
    vi.mocked(setResponseHeader).mockImplementationOnce(() => {
      throw new Error("synthetic-private-runtime-detail");
    });

    expect(await searchBusinesses({ data: query })).toMatchObject({ status: "error" });
    expect(provider).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("[Queueless Places]", {
      category: "server_function",
      stage: "server_function",
      upstreamStatus: null,
    });
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain(
      "synthetic-private-runtime-detail",
    );
  });

  it("does not let a logging sink failure change the safe error response", async () => {
    provider.mockRejectedValue(new Error("synthetic-private-runtime-detail"));
    vi.mocked(console.warn).mockImplementation(() => {
      throw new Error("Logging unavailable");
    });

    await expect(searchBusinesses({ data: query })).resolves.toMatchObject({ status: "error" });
    expect(provider).toHaveBeenCalledTimes(1);
  });
});
