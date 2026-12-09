import { createServerFn } from "@tanstack/react-start";

/** Exposes only the separately configured browser-public key, not server credentials. */
export const getMapConfiguration = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const { readGoogleMapsConfiguration } = await import("./maps-config.server");
    return readGoogleMapsConfiguration();
  } catch {
    return {
      status: "error" as const,
      message: "The map is temporarily unavailable. Try again shortly.",
    };
  }
});
