import { afterEach, describe, expect, it, vi } from "vitest";
import { createGooglePlacesSearch } from "@/lib/data/google-places.server";
import { hasSearchIntent, normalizeSearch } from "@/lib/data/places-query";
import { REGION } from "@/lib/region";
import type { PlacesDiagnostic } from "@/lib/data/places-diagnostics.server";

// Synthetic provider fixtures exist only in tests; no request reaches Google.
const TEST_KEY = "synthetic-test-credential";
const query = { query: "bistro", category: "all" } as const;
const startTime = Date.parse("2026-01-01T12:00:00Z");

function syntheticPlace(overrides: Record<string, unknown> = {}) {
  return {
    id: "synthetic-place-1",
    displayName: { text: "Synthetic Test Bistro" },
    formattedAddress: "Synthetic address used only by automated tests",
    location: { latitude: 29.9511, longitude: -90.0715 },
    primaryType: "restaurant",
    types: ["restaurant", "food", "establishment"],
    businessStatus: "OPERATIONAL",
    ...overrides,
  };
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function setup(body: unknown = { places: [syntheticPlace()] }) {
  let currentTime = startTime;
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => response(body));
  const diagnostics = vi.fn<(diagnostic: PlacesDiagnostic) => void>();
  const search = createGooglePlacesSearch({
    apiKey: () => TEST_KEY,
    fetcher,
    now: () => currentTime,
    diagnostics,
  });
  return {
    search,
    fetcher,
    diagnostics,
    advance: (milliseconds: number) => (currentTime += milliseconds),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("business search input", () => {
  it("normalizes whitespace and distinguishes an idle search from a category search", () => {
    expect(normalizeSearch({ query: "  French   Quarter\nfood ", category: "food" })).toEqual({
      query: "French Quarter food",
      category: "food",
    });
    expect(hasSearchIntent({ query: "", category: "all" })).toBe(false);
    expect(hasSearchIntent({ query: "", category: "food" })).toBe(true);
    expect(hasSearchIntent({ query: "ab", category: "food" })).toBe(false);
  });

  it.each([
    null,
    [],
    {},
    { query: 1, category: "all" },
    { query: "bistro", category: "other" },
    { query: "ab", category: "food" },
    { query: "x".repeat(121), category: "all" },
  ])("rejects invalid input %j before any provider request", async (input) => {
    const { search, fetcher, diagnostics } = setup();
    expect(normalizeSearch(input)).toBeNull();
    expect(await search(input)).toMatchObject({ status: "error" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "request_validation", stage: "validation", upstreamStatus: null }],
    ]);
  });

  it("accepts both query-length boundaries", () => {
    expect(normalizeSearch({ query: "abc", category: "all" })?.query).toBe("abc");
    expect(normalizeSearch({ query: "x".repeat(120), category: "all" })?.query).toHaveLength(120);
  });
});

describe("Google Places discovery", () => {
  it("keeps idle searches free of provider requests and reports missing configuration honestly", async () => {
    const { search, fetcher, diagnostics } = setup();
    expect(await search({ query: "", category: "all" })).toEqual({ status: "ok", data: [] });
    expect(diagnostics).not.toHaveBeenCalled();
    const unconfigured = createGooglePlacesSearch({
      apiKey: () => undefined,
      fetcher,
      diagnostics,
    });
    expect(await unconfigured(query)).toMatchObject({ status: "not_connected" });
    expect(await unconfigured({ query: "", category: "all" })).toMatchObject({
      status: "not_connected",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reads the server key at request time rather than capturing it during module initialization", async () => {
    vi.stubEnv("GOOGLE_PLACES_API_KEY", undefined);
    const { fetcher, diagnostics } = setup();
    const search = createGooglePlacesSearch({ fetcher, diagnostics });
    expect(await search(query)).toMatchObject({ status: "not_connected" });
    vi.stubEnv("GOOGLE_PLACES_API_KEY", TEST_KEY);
    expect(await search(query)).toMatchObject({ status: "ok" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("uses one bounded POST with only the named fields and sends credentials only in headers", async () => {
    const { search, fetcher } = setup();
    await search(query);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(init?.method).toBe("POST");
    expect(init?.cache).toBe("no-store");
    expect(init?.redirect).toBe("manual");
    const headers = new Headers(init?.headers);
    expect(headers.get("X-Goog-Api-Key")).toBe(TEST_KEY);
    expect(headers.get("X-Goog-FieldMask")?.split(",").sort()).toEqual(
      [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.location",
        "places.types",
        "places.primaryType",
        "places.businessStatus",
        "places.attributions",
        "places.googleMapsUri",
      ].sort(),
    );
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      textQuery: "bistro in New Orleans area",
      pageSize: 10,
      includePureServiceAreaBusinesses: false,
      locationRestriction: {
        rectangle: {
          low: { latitude: REGION.bounds.south, longitude: REGION.bounds.west },
          high: { latitude: REGION.bounds.north, longitude: REGION.bounds.east },
        },
      },
    });
    expect(String(url) + String(init?.body)).not.toContain(TEST_KEY);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("maps complete operational businesses and preserves safe provider attribution", async () => {
    const { search } = setup({
      places: [
        syntheticPlace({
          googleMapsUri: "https://maps.google.com/?cid=synthetic",
          attributions: [
            { provider: "Synthetic provider", providerUri: "https://example.test/source" },
          ],
        }),
      ],
    });
    expect(await search(query)).toEqual({
      status: "ok",
      data: [
        {
          id: "google:synthetic-place-1",
          externalId: "synthetic-place-1",
          name: "Synthetic Test Bistro",
          category: "food",
          address: "Synthetic address used only by automated tests",
          location: { lat: 29.9511, lng: -90.0715 },
          googleMapsUri: "https://maps.google.com/?cid=synthetic",
          attributions: [
            { provider: "Synthetic provider", providerUri: "https://example.test/source" },
          ],
        },
      ],
    });
  });

  it.each([
    ["cafe", "food"],
    ["book_store", "shopping"],
    ["dentist", "services"],
    ["museum", "attractions"],
  ])("maps the recognized primary type %s to %s", async (primaryType, category) => {
    const { search } = setup({ places: [syntheticPlace({ primaryType })] });
    const result = await search(query);
    expect(result).toMatchObject({ status: "ok", data: [{ category }] });
  });

  it("falls back to recognized types but never assigns an unknown establishment to services", async () => {
    const { search } = setup({
      places: [
        syntheticPlace({ primaryType: "unknown_type", types: ["point_of_interest", "museum"] }),
        syntheticPlace({ id: "unknown", primaryType: "unknown_type", types: ["establishment"] }),
      ],
    });
    expect(await search(query)).toMatchObject({
      status: "ok",
      data: [{ category: "attractions" }],
    });
  });

  it("supports category-only search and filters mapped categories independently of the provider", async () => {
    const { search, fetcher } = setup({
      places: [
        syntheticPlace(),
        syntheticPlace({ id: "synthetic-shop", primaryType: "book_store" }),
      ],
    });
    expect(await search({ query: "", category: "shopping" })).toMatchObject({
      status: "ok",
      data: [{ id: "google:synthetic-shop", category: "shopping" }],
    });
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body)).textQuery).toContain(
      "shops and stores",
    );
  });

  it("rejects missing, incomplete, closed, invalid-coordinate, and duplicate places", async () => {
    const { search } = setup({
      places: [
        null,
        syntheticPlace({ id: "" }),
        syntheticPlace({ displayName: { text: " " } }),
        syntheticPlace({ formattedAddress: "" }),
        syntheticPlace({ location: undefined }),
        syntheticPlace({ location: { latitude: "29.95", longitude: -90.07 } }),
        syntheticPlace({ location: { latitude: Infinity, longitude: -90.07 } }),
        syntheticPlace({ businessStatus: "CLOSED_PERMANENTLY" }),
        syntheticPlace({ businessStatus: "CLOSED_TEMPORARILY" }),
        syntheticPlace({ businessStatus: undefined }),
        syntheticPlace(),
        syntheticPlace(),
      ],
    });
    expect(await search(query)).toMatchObject({
      status: "ok",
      data: [{ id: "google:synthetic-place-1" }],
    });
  });

  it("independently rejects Covington and every side outside the current bounds", async () => {
    const { north, south, east, west } = REGION.bounds;
    const { search } = setup({
      places: [
        syntheticPlace({ id: "covington", location: { latitude: 30.4755, longitude: -90.1009 } }),
        ...[
          { latitude: north + 0.001, longitude: -90.07 },
          { latitude: south - 0.001, longitude: -90.07 },
          { latitude: 29.95, longitude: west - 0.001 },
          { latitude: 29.95, longitude: east + 0.001 },
        ].map((location, id) => syntheticPlace({ id: `outside-${id}`, location })),
        syntheticPlace({ id: "boundary", location: { latitude: north, longitude: east } }),
      ],
    });
    expect(await search(query)).toMatchObject({ status: "ok", data: [{ id: "google:boundary" }] });
  });

  it("limits results to ten and does not follow pagination tokens", async () => {
    const { search, fetcher } = setup({
      places: Array.from({ length: 12 }, (_, id) => syntheticPlace({ id: `synthetic-${id}` })),
      nextPageToken: "must-not-be-followed",
    });
    const result = await search(query);
    expect(result.status === "ok" && result.data).toHaveLength(10);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("keeps attribution text while dropping unsafe or credential-bearing output links", async () => {
    const { search } = setup({
      places: [
        syntheticPlace({
          googleMapsUri: "javascript:alert(1)",
          attributions: [
            { provider: "Synthetic A", providerUri: "javascript:alert(1)" },
            { provider: "Synthetic B", providerUri: "https://username:password@example.test/" },
          ],
        }),
      ],
    });
    const result = await search(query);
    expect(result.status === "ok" && result.data[0]).toMatchObject({
      attributions: [{ provider: "Synthetic A" }, { provider: "Synthetic B" }],
    });
    expect(JSON.stringify(result)).not.toContain("javascript:");
    expect(JSON.stringify(result)).not.toContain("password");
  });

  it.each([{}, { places: [] }])("accepts a genuine empty provider response %j", async (body) => {
    const { search } = setup(body);
    expect(await search(query)).toEqual({ status: "ok", data: [] });
  });

  it.each([null, [], { places: null }, { places: {} }, { error: { message: TEST_KEY } }])(
    "sanitizes malformed response %j",
    async (body) => {
      const { search, diagnostics } = setup(body);
      expect(await search(query)).toMatchObject({ status: "error" });
      expect(diagnostics.mock.calls).toEqual([
        [{ category: "invalid_response", stage: "response", upstreamStatus: 200 }],
      ]);
    },
  );

  it.each([401, 403, 429, 500])(
    "sanitizes provider HTTP %i and applies a 30-second cooldown",
    async (status) => {
      const { search, fetcher, advance } = setup();
      fetcher.mockResolvedValueOnce(
        new Response(`${TEST_KEY}: private upstream diagnostic`, { status }),
      );
      const result = await search(query);
      expect(result).toMatchObject({ status: "error" });
      expect(JSON.stringify(result)).not.toContain(TEST_KEY);
      expect(JSON.stringify(result)).not.toContain("private upstream diagnostic");
      advance(29_999);
      expect(await search(query)).toMatchObject({ status: "error" });
      expect(fetcher).toHaveBeenCalledTimes(1);
      advance(1);
      expect(await search(query)).toMatchObject({ status: "ok" });
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );

  it("sanitizes network and JSON parsing errors without retrying", async () => {
    const { search, fetcher, advance, diagnostics } = setup();
    fetcher.mockRejectedValueOnce(new Error(`${TEST_KEY}: network failure`));
    expect(JSON.stringify(await search(query))).not.toContain(TEST_KEY);
    expect(fetcher).toHaveBeenCalledTimes(1);
    advance(30_000);
    fetcher.mockResolvedValueOnce(new Response("not valid JSON"));
    expect(await search(query)).toMatchObject({ status: "error" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await search(query)).toMatchObject({ status: "error" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "network_or_runtime", stage: "fetch", upstreamStatus: null }],
      [{ category: "invalid_response", stage: "response", upstreamStatus: 200 }],
      [{ category: "local_rate_limit", stage: "limit", upstreamStatus: null }],
    ]);
  });

  it.each(["fetch", "body"])(
    "times out during %s after eight seconds even if the provider ignores abort",
    async (phase) => {
      vi.useFakeTimers();
      const { search, fetcher, diagnostics } = setup();
      let signal: AbortSignal | null | undefined;
      fetcher.mockImplementation(async (_url, init) => {
        signal = init?.signal;
        if (phase === "fetch") return new Promise<Response>(() => {});
        const pendingBody = response({});
        vi.spyOn(pendingBody, "json").mockImplementation(() => new Promise(() => {}));
        return pendingBody;
      });
      const pending = search(query);
      await vi.advanceTimersByTimeAsync(7_999);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toMatchObject({ status: "error" });
      expect(signal?.aborted).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(diagnostics.mock.calls).toEqual([
        [
          {
            category: "timeout",
            stage: phase === "fetch" ? "fetch" : "response",
            upstreamStatus: phase === "fetch" ? null : 200,
          },
        ],
      ]);
    },
  );

  it("shares only in-flight normalized requests and makes a fresh request after completion", async () => {
    const { search, fetcher } = setup();
    let release!: (value: Response) => void;
    fetcher.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const first = search({ query: "  BISTRO  ", category: "all" });
    const second = search(query);
    expect(first).toBe(second);
    expect(fetcher).toHaveBeenCalledTimes(1);
    release(response({}));
    await first;
    expect(await search(query)).toMatchObject({ status: "ok" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("caps concurrent outbound requests at three while allowing their duplicates", async () => {
    const { search, fetcher, diagnostics } = setup();
    const releases: ((value: Response) => void)[] = [];
    fetcher.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(resolve);
        }),
    );
    const pending = ["one", "two", "three"].map((text) => search({ query: text, category: "all" }));
    expect(search({ query: "one", category: "all" })).toBe(pending[0]);
    expect(await search({ query: "four", category: "all" })).toMatchObject({ status: "error" });
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "local_rate_limit", stage: "limit", upstreamStatus: null }],
    ]);
    releases.forEach((release) => release(response({})));
    await Promise.all(pending);
    fetcher.mockImplementation(async () => response({}));
    expect(await search({ query: "four", category: "all" })).toMatchObject({ status: "ok" });
  });

  it("caps all distinct searches together at twenty outbound attempts per rolling minute", async () => {
    const { search, fetcher, advance, diagnostics } = setup({});
    for (let index = 0; index < 20; index++) {
      expect(await search({ query: `search-${index}`, category: "all" })).toEqual({
        status: "ok",
        data: [],
      });
    }
    expect(await search(query)).toMatchObject({ status: "error" });
    expect(fetcher).toHaveBeenCalledTimes(20);
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "local_rate_limit", stage: "limit", upstreamStatus: null }],
    ]);
    advance(60_000);
    expect(await search(query)).toEqual({ status: "ok", data: [] });
    expect(fetcher).toHaveBeenCalledTimes(21);
  });

  it("caps outbound attempts at one thousand per rolling day without caching completed results", async () => {
    const { search, fetcher, advance, diagnostics } = setup({});
    for (let index = 0; index < 1_000; index++) {
      expect(await search(query)).toEqual({ status: "ok", data: [] });
      advance(3_100);
    }
    expect(await search(query)).toMatchObject({ status: "error" });
    expect(fetcher).toHaveBeenCalledTimes(1_000);
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "local_rate_limit", stage: "limit", upstreamStatus: null }],
    ]);
    advance(86_400_000);
    expect(await search(query)).toEqual({ status: "ok", data: [] });
    expect(fetcher).toHaveBeenCalledTimes(1_001);
  });
});

describe("Google Places failure diagnostics", () => {
  it("works on an older Worker that rejects redirect:error before receiving an HTTP response", async () => {
    const { search, fetcher, diagnostics } = setup({});
    fetcher.mockImplementation(async (_url, init) => {
      if (init?.redirect === "error") {
        throw new TypeError("Synthetic older Worker: unsupported redirect mode");
      }
      return response({});
    });

    expect(await search(query)).toEqual({ status: "ok", data: [] });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
    expect(diagnostics).not.toHaveBeenCalled();
  });

  it.each([301, 302, 307, 308])(
    "does not follow HTTP %i or retain the redirect target, headers, or body",
    async (status) => {
      const { search, fetcher, diagnostics } = setup();
      const redirected = new Response(`${TEST_KEY}: private synthetic redirect body`, {
        status,
        headers: {
          Location: `https://untrusted.example.test/?key=${TEST_KEY}&query=private-synthetic-query`,
          "X-Synthetic-Private": TEST_KEY,
        },
      });
      const readJson = vi.spyOn(redirected, "json");
      const readText = vi.spyOn(redirected, "text");
      const cancelBody = vi.spyOn(redirected.body!, "cancel");
      fetcher.mockResolvedValueOnce(redirected);

      const result = await search(query);

      expect(result).toEqual({
        status: "error",
        message: "Business search is temporarily unavailable. Please try again later.",
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("manual");
      expect(readJson).not.toHaveBeenCalled();
      expect(readText).not.toHaveBeenCalled();
      expect(cancelBody).toHaveBeenCalledExactlyOnceWith();
      expect(redirected.bodyUsed).toBe(true);
      expect(diagnostics.mock.calls).toEqual([
        [{ category: "redirect", stage: "response", upstreamStatus: status }],
      ]);
      expect(JSON.stringify({ result, diagnostics: diagnostics.mock.calls })).not.toMatch(
        /synthetic-test-credential|untrusted\.example|private-synthetic-query|private synthetic redirect body/,
      );
    },
  );

  it.each(["rejects", "throws"] as const)(
    "preserves the redirect failure when body cancellation %s",
    async (failure) => {
      const { search, fetcher, diagnostics } = setup();
      const redirected = response({}, 302);
      const cancelBody = vi.spyOn(redirected.body!, "cancel");
      const cancellationError = new Error(`${TEST_KEY}: private cancellation failure`);
      if (failure === "rejects") {
        cancelBody.mockRejectedValueOnce(cancellationError);
      } else {
        cancelBody.mockImplementationOnce(() => {
          throw cancellationError;
        });
      }
      fetcher.mockResolvedValueOnce(redirected);

      const result = await search(query);

      expect(cancelBody).toHaveBeenCalledExactlyOnceWith();
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        status: "error",
        message: "Business search is temporarily unavailable. Please try again later.",
      });
      expect(diagnostics.mock.calls).toEqual([
        [{ category: "redirect", stage: "response", upstreamStatus: 302 }],
      ]);
      expect(JSON.stringify([result, diagnostics.mock.calls])).not.toMatch(
        /synthetic-test-credential|private cancellation failure/,
      );
    },
  );

  it.each([
    [400, "UNAUTHENTICATED", "API_KEY_INVALID", "authentication"],
    [403, "PERMISSION_DENIED", "SERVICE_DISABLED", "api_disabled"],
    [403, "PERMISSION_DENIED", "API_KEY_SERVICE_BLOCKED", "api_restriction"],
    [403, "PERMISSION_DENIED", "API_KEY_HTTP_REFERRER_BLOCKED", "api_restriction"],
    [403, "PERMISSION_DENIED", "API_KEY_IP_ADDRESS_BLOCKED", "api_restriction"],
    [403, "PERMISSION_DENIED", "BILLING_DISABLED", "billing"],
    [429, "RESOURCE_EXHAUSTED", undefined, "quota"],
    [400, "INVALID_ARGUMENT", undefined, "invalid_request"],
    [403, "PERMISSION_DENIED", undefined, "permission_denied"],
    [500, "INTERNAL", undefined, "upstream"],
    [503, "UNAVAILABLE", undefined, "upstream"],
  ] as const)(
    "classifies HTTP %i with status %s and reason %s as %s without exposing provider details",
    async (status, googleStatus, googleReason, category) => {
      const { search, fetcher, diagnostics } = setup();
      fetcher.mockResolvedValueOnce(
        response(
          {
            error: {
              status: googleStatus,
              message: `${TEST_KEY}: private-synthetic-query`,
              details: [
                {
                  "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                  reason: googleReason,
                  domain: "private-synthetic-domain",
                  metadata: { apiKey: TEST_KEY, query: "private-synthetic-query" },
                },
              ],
            },
          },
          status,
        ),
      );

      const result = await search(query);

      expect(result).toEqual({
        status: "error",
        message: "Business search is temporarily unavailable. Please try again later.",
      });
      expect(diagnostics.mock.calls).toEqual([
        [
          {
            category,
            stage: "response",
            upstreamStatus: status,
            googleStatus,
            ...(googleReason ? { googleReason } : {}),
          },
        ],
      ]);
      expect(JSON.stringify({ result, diagnostics: diagnostics.mock.calls })).not.toMatch(
        /synthetic-test-credential|private-synthetic-query|private-synthetic-domain|apiKey|metadata|message.*private/,
      );
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it("drops unknown provider status and reason values instead of logging arbitrary text", async () => {
    const { search, fetcher, diagnostics } = setup();
    fetcher.mockResolvedValueOnce(
      response(
        {
          error: {
            status: TEST_KEY,
            message: "private-synthetic-query",
            details: [
              {
                "@type": "type.googleapis.com/google.rpc.ErrorInfo",
                reason: "private-synthetic-reason",
                metadata: { credential: TEST_KEY },
              },
            ],
          },
        },
        403,
      ),
    );

    expect(await search(query)).toMatchObject({ status: "error" });
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "permission_denied", stage: "response", upstreamStatus: 403 }],
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("distinguishes a missing key from a runtime configuration failure without making a request", async () => {
    const { fetcher, diagnostics } = setup();
    const missing = createGooglePlacesSearch({ apiKey: () => undefined, fetcher, diagnostics });
    const broken = createGooglePlacesSearch({
      apiKey: () => {
        throw new Error(`${TEST_KEY}: private runtime configuration`);
      },
      fetcher,
      diagnostics,
    });

    expect(await missing(query)).toMatchObject({ status: "not_connected" });
    expect(await broken(query)).toEqual({
      status: "error",
      message: "Business search is temporarily unavailable. Please try again later.",
    });
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "configuration_missing", stage: "configuration", upstreamStatus: null }],
      [{ category: "runtime_configuration", stage: "configuration", upstreamStatus: null }],
    ]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not retain a fetch error's message, cause, credentials, or query", async () => {
    const { search, fetcher, diagnostics } = setup();
    fetcher.mockRejectedValueOnce(
      new Error(`${TEST_KEY}: private-synthetic-query`, {
        cause: { headers: { "X-Goog-Api-Key": TEST_KEY }, upstreamBody: "private body" },
      }),
    );

    const result = await search(query);

    expect(result).toEqual({
      status: "error",
      message: "Business search is temporarily unavailable. Please try again later.",
    });
    expect(diagnostics.mock.calls).toEqual([
      [{ category: "network_or_runtime", stage: "fetch", upstreamStatus: null }],
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("keeps diagnostics failures from rejecting searches or triggering paid retries", async () => {
    const { fetcher } = setup();
    const diagnostics = vi.fn(() => {
      throw new Error("Synthetic logging service unavailable");
    });
    const search = createGooglePlacesSearch({ apiKey: () => TEST_KEY, fetcher, diagnostics });
    fetcher.mockResolvedValueOnce(response({ error: { status: "INTERNAL" } }, 500));

    await expect(search(query)).resolves.toMatchObject({ status: "error" });
    await expect(search(query)).resolves.toMatchObject({ status: "error" });
    expect(diagnostics).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
