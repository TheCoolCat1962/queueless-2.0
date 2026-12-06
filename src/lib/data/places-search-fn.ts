import { createServerFn } from "@tanstack/react-start";

/** Only the serializable search result crosses the server-function boundary. */
export const searchBusinesses = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    try {
      const { setResponseHeader } = await import("@tanstack/react-start/server");
      setResponseHeader("Cache-Control", "private, no-store");
      const { searchGooglePlaces } = await import("./google-places.server");
      return await searchGooglePlaces(data);
    } catch {
      try {
        console.warn("[Queueless Places]", {
          category: "server_function",
          stage: "server_function",
          upstreamStatus: null,
        });
      } catch {
        // Logging failures must not escape the server-function boundary either.
      }
      return {
        status: "error" as const,
        message: "Business search is temporarily unavailable. Try again shortly.",
      };
    }
  });
