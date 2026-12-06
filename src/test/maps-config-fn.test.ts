import { beforeEach, describe, expect, it, vi } from "vitest";
import { setResponseHeader } from "@tanstack/react-start/server";
import { readGoogleMapsConfiguration } from "@/lib/data/maps-config.server";
import { getMapConfiguration } from "@/lib/data/maps-config-fn";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ handler: (handler: unknown) => handler }),
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("@/lib/data/maps-config.server", () => ({ readGoogleMapsConfiguration: vi.fn() }));

beforeEach(() => {
  vi.mocked(readGoogleMapsConfiguration).mockReset();
  vi.mocked(setResponseHeader).mockReset();
});

describe("Maps configuration server-function boundary", () => {
  it("returns only public configuration with no-store headers", async () => {
    const configuration = { status: "ok" as const, data: { browserApiKey: "test-browser-key" } };
    vi.mocked(readGoogleMapsConfiguration).mockReturnValue(configuration);

    expect(await getMapConfiguration()).toEqual(configuration);
    expect(setResponseHeader).toHaveBeenCalledExactlyOnceWith("Cache-Control", "private, no-store");
  });

  it("preserves the missing-configuration state", async () => {
    const missing = {
      status: "not_connected" as const,
      reason: "Interactive maps are not connected yet.",
    };
    vi.mocked(readGoogleMapsConfiguration).mockReturnValue(missing);

    expect(await getMapConfiguration()).toEqual(missing);
  });

  it("sanitizes unexpected runtime failures", async () => {
    vi.mocked(readGoogleMapsConfiguration).mockImplementation(() => {
      throw new Error("synthetic-private-runtime-detail");
    });

    expect(await getMapConfiguration()).toEqual({
      status: "error",
      message: "The map is temporarily unavailable. Try again shortly.",
    });
  });

  it("does not read configuration when no-store headers cannot be set", async () => {
    vi.mocked(setResponseHeader).mockImplementationOnce(() => {
      throw new Error("synthetic-private-runtime-detail");
    });

    expect(await getMapConfiguration()).toMatchObject({ status: "error" });
    expect(readGoogleMapsConfiguration).not.toHaveBeenCalled();
  });
});
