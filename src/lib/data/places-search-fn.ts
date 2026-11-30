import { createServerFn } from "@tanstack/react-start";

/** Only the serializable search result crosses the server-function boundary. */
export const searchBusinesses = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { setResponseHeader } = await import("@tanstack/react-start/server");
    setResponseHeader("Cache-Control", "private, no-store");
    const { searchGooglePlaces } = await import("./google-places.server");
    return searchGooglePlaces(data);
  });
