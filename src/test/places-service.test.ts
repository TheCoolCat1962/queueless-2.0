import { beforeEach, describe, expect, it, vi } from "vitest";
import { dataService } from "@/lib/data/places-service";
import { searchBusinesses } from "@/lib/data/places-search-fn";
import { getMapConfiguration } from "@/lib/data/maps-config-fn";

vi.mock("@/lib/data/places-search-fn", () => ({ searchBusinesses: vi.fn() }));
vi.mock("@/lib/data/maps-config-fn", () => ({ getMapConfiguration: vi.fn() }));

const rpc = vi.mocked(searchBusinesses);

beforeEach(() => {
  rpc.mockReset();
  vi.mocked(getMapConfiguration).mockReset();
});

describe("PlacesDataService server adapter", () => {
  it("forwards the query and cancellation signal through the server function", async () => {
    const controller = new AbortController();
    rpc.mockResolvedValue({ status: "ok", data: [] });
    const query = { query: "test address", category: "all" as const };

    expect(await dataService.searchBusinesses(query, { signal: controller.signal })).toEqual({
      status: "ok",
      data: [],
    });
    expect(rpc).toHaveBeenCalledWith({ data: query, signal: controller.signal });
    expect(dataService.connected).toBe(true);
  });

  it("preserves the missing-configuration response", async () => {
    rpc.mockResolvedValue({ status: "not_connected", reason: "Discovery is not configured." });

    expect(await dataService.searchBusinesses({ query: "test", category: "all" })).toEqual({
      status: "not_connected",
      reason: "Discovery is not configured.",
    });
    expect(dataService.connected).toBe(false);
  });

  it("sanitizes transport errors", async () => {
    rpc.mockRejectedValue(new Error("private upstream detail"));

    const result = await dataService.searchBusinesses({ query: "test", category: "all" });
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("private upstream detail");
  });

  it("allows cancelled requests to be discarded instead of becoming user errors", async () => {
    const controller = new AbortController();
    const error = new DOMException("Aborted", "AbortError");
    controller.abort();
    rpc.mockRejectedValue(error);

    await expect(
      dataService.searchBusinesses(
        { query: "test", category: "all" },
        { signal: controller.signal },
      ),
    ).rejects.toBe(error);
  });

  it("keeps reports and favorites honestly unconnected", async () => {
    expect((await dataService.getRecentReports()).status).toBe("not_connected");
    expect((await dataService.getFavorites()).status).toBe("not_connected");
  });

  it("retrieves the separate public Maps configuration through its server function", async () => {
    const configuration = { status: "ok" as const, data: { browserApiKey: "test-browser-key" } };
    vi.mocked(getMapConfiguration).mockResolvedValue(configuration);

    expect(await dataService.getMapConfiguration()).toEqual(configuration);
    expect(getMapConfiguration).toHaveBeenCalledExactlyOnceWith();
  });

  it("preserves the honest missing Maps configuration state", async () => {
    vi.mocked(getMapConfiguration).mockResolvedValue({
      status: "not_connected",
      reason: "Interactive maps are not connected yet.",
    });

    expect(await dataService.getMapConfiguration()).toEqual({
      status: "not_connected",
      reason: "Interactive maps are not connected yet.",
    });
  });

  it("sanitizes Maps configuration transport failures", async () => {
    vi.mocked(getMapConfiguration).mockRejectedValue(new Error("synthetic-private-runtime-detail"));

    expect(await dataService.getMapConfiguration()).toEqual({
      status: "error",
      message: "The map is temporarily unavailable. Try again shortly.",
    });
  });
});
