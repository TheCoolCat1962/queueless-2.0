import { afterEach, describe, expect, it, vi } from "vitest";
import { readGoogleMapsConfiguration } from "@/lib/data/maps-config.server";

afterEach(() => vi.unstubAllEnvs());

describe("Maps browser key configuration", () => {
  it("returns only the separately configured browser key", () => {
    vi.stubEnv("GOOGLE_MAPS_BROWSER_API_KEY", "  synthetic-browser-key  ");
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "synthetic-private-places-key");

    const result = readGoogleMapsConfiguration();
    expect(result).toEqual({ status: "ok", data: { browserApiKey: "synthetic-browser-key" } });
    expect(JSON.stringify(result)).not.toContain("synthetic-private-places-key");
  });

  it.each([undefined, "", "   "])(
    "does not fall back to the Places secret when missing (%j)",
    (key) => {
      vi.stubEnv("GOOGLE_MAPS_BROWSER_API_KEY", key);
      vi.stubEnv("GOOGLE_PLACES_API_KEY", "synthetic-private-places-key");

      expect(readGoogleMapsConfiguration()).toEqual({
        status: "not_connected",
        reason: "Interactive maps are not connected yet.",
      });
    },
  );

  it("sanitizes runtime access failures", () => {
    expect(
      readGoogleMapsConfiguration(() => {
        throw new Error("synthetic-private-runtime-detail");
      }),
    ).toEqual({
      status: "error",
      message: "The map is temporarily unavailable. Try again shortly.",
    });
  });

  it("refuses to expose an accidentally reused server Places key", () => {
    vi.stubEnv("GOOGLE_MAPS_BROWSER_API_KEY", "  synthetic-private-places-key ");
    vi.stubEnv("GOOGLE_PLACES_API_KEY", "synthetic-private-places-key  ");

    const result = readGoogleMapsConfiguration();
    expect(result).toEqual({
      status: "error",
      message: "The map is temporarily unavailable. Try again shortly.",
    });
    expect(JSON.stringify(result)).not.toContain("synthetic-private-places-key");
  });
});
