import "@tanstack/react-start/server-only";
import type { MapConfiguration, ServiceResult } from "./places-service";

/** This is an intentionally public, referrer-restricted Maps key, never the Places secret. */
export function readGoogleMapsConfiguration(
  browserKey: () => string | undefined = () => process.env["GOOGLE_MAPS_BROWSER_API_KEY"],
): ServiceResult<MapConfiguration> {
  try {
    const browserApiKey = browserKey()?.trim();
    if (!browserApiKey) {
      return { status: "not_connected", reason: "Interactive maps are not connected yet." };
    }
    // Reject accidental secret reuse before anything can cross the browser boundary.
    if (browserApiKey === process.env["GOOGLE_PLACES_API_KEY"]?.trim()) {
      return { status: "error", message: "The map is temporarily unavailable. Try again shortly." };
    }
    return { status: "ok", data: { browserApiKey } };
  } catch {
    return { status: "error", message: "The map is temporarily unavailable. Try again shortly." };
  }
}
