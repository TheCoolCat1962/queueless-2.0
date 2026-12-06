import "@tanstack/react-start/server-only";
import { z } from "zod";
import { isWithinRegion, REGION } from "../region";
import type { Business, CategoryId } from "../types";
import type { ServiceResult } from "./places-service";
import { hasSearchIntent, normalizeSearch } from "./places-query";
import type { BusinessSearch } from "./places-query";
import {
  classifyGoogleFailure,
  reportPlacesDiagnostic,
  safeGoogleErrorInfo,
  type PlacesDiagnostic,
} from "./places-diagnostics.server";

interface SearchOptions {
  apiKey?: () => string | undefined;
  fetcher?: typeof fetch;
  now?: () => number;
  diagnostics?: (diagnostic: PlacesDiagnostic) => void;
}

type SearchResult = ServiceResult<Business[]>;
type BusinessCategory = Exclude<CategoryId, "all">;

const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "types",
  "primaryType",
  "businessStatus",
  "attributions",
  "googleMapsUri",
]
  .map((field) => `places.${field}`)
  .join(",");
const MAX_RESULTS = 10;
const MAX_CONCURRENT = 3;
const MAX_PER_MINUTE = 20;
const MAX_PER_DAY = 1_000;
const DAY_MS = 86_400_000;
const TIMEOUT_MS = 8_000;
const COOLDOWN_MS = 30_000;

const categoryTypes: Record<BusinessCategory, ReadonlySet<string>> = {
  food: new Set(
    `restaurant cafe coffee_shop bar bakery meal_takeaway meal_delivery food food_court
    fast_food_restaurant ice_cream_shop pizza_restaurant sandwich_shop brunch_restaurant
    breakfast_restaurant american_restaurant barbecue_restaurant brazilian_restaurant
    chinese_restaurant french_restaurant greek_restaurant hamburger_restaurant indian_restaurant
    indonesian_restaurant italian_restaurant japanese_restaurant korean_restaurant
    mediterranean_restaurant mexican_restaurant middle_eastern_restaurant ramen_restaurant
    seafood_restaurant spanish_restaurant steak_house sushi_restaurant thai_restaurant
    turkish_restaurant vegan_restaurant vegetarian_restaurant vietnamese_restaurant
    afghani_restaurant african_restaurant asian_restaurant bagel_shop bistro buffet_restaurant
    cafeteria candy_store cat_cafe chocolate_shop confectionery deli dessert_restaurant
    dessert_shop diner donut_shop gastropub juice_shop lebanese_restaurant pub sports_bar tea_house`
      .split(/\s+/)
      .filter(Boolean),
  ),
  shopping: new Set(
    `store shopping_mall supermarket grocery_store convenience_store clothing_store book_store
    department_store electronics_store furniture_store hardware_store home_goods_store jewelry_store
    liquor_store pet_store shoe_store sporting_goods_store wholesaler market discount_store gift_shop
    florist bicycle_store cell_phone_store auto_parts_store pharmacy`
      .split(/\s+/)
      .filter(Boolean),
  ),
  services: new Set(
    `bank atm beauty_salon hair_care hair_salon barber_shop nail_salon spa laundry car_repair
    car_wash car_rental car_dealer electrician plumber locksmith dentist doctor hospital medical_lab
    veterinary_care post_office insurance_agency lawyer accounting real_estate_agency travel_agency
    storage gas_station fitness_center gym parking`
      .split(/\s+/)
      .filter(Boolean),
  ),
  attractions: new Set(
    `tourist_attraction museum art_gallery aquarium zoo amusement_park amusement_center
    historical_landmark visitor_center observation_deck cultural_center botanical_garden national_park
    park stadium performing_arts_theater movie_theater bowling_alley casino concert_hall event_venue
    night_club`
      .split(/\s+/)
      .filter(Boolean),
  ),
};

const categoryQueries: Record<BusinessCategory, string> = {
  food: "restaurants and cafes",
  shopping: "shops and stores",
  services: "local services",
  attractions: "attractions",
};

const placeSchema = z.object({
  id: z.string().trim().min(1),
  displayName: z.object({ text: z.string().trim().min(1) }),
  formattedAddress: z.string().trim().min(1),
  location: z.object({
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
  }),
  businessStatus: z.literal("OPERATIONAL"),
  primaryType: z.string().optional(),
  types: z.array(z.string()).optional(),
  googleMapsUri: z.string().optional(),
  attributions: z
    .array(z.object({ provider: z.string().trim().min(1), providerUri: z.string().optional() }))
    .optional(),
});
const responseSchema = z.object({
  places: z.array(z.unknown()).optional(),
  error: z.never().optional(),
});

function categoryFor(
  primaryType: string | undefined,
  types: string[] = [],
): BusinessCategory | null {
  for (const type of [...(primaryType ? [primaryType] : []), ...types]) {
    for (const category of Object.keys(categoryTypes) as BusinessCategory[]) {
      if (categoryTypes[category].has(type)) return category;
    }
  }
  return null;
}

function httpsUri(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const uri = new URL(value);
    return uri.protocol === "https:" && !uri.username && !uri.password ? uri.href : undefined;
  } catch {
    return undefined;
  }
}

function mapPlaces(places: unknown[], requestedCategory: CategoryId): Business[] {
  const businesses: Business[] = [];
  const seen = new Set<string>();
  for (const value of places) {
    const parsed = placeSchema.safeParse(value);
    if (!parsed.success) continue;
    const place = parsed.data;
    const { latitude: lat, longitude: lng } = place.location;
    if (!isWithinRegion(lat, lng) || seen.has(place.id)) continue;
    const category = categoryFor(place.primaryType, place.types);
    if (!category || (requestedCategory !== "all" && category !== requestedCategory)) continue;
    const googleMapsUri = httpsUri(place.googleMapsUri);
    const attributions = (place.attributions ?? []).map(({ provider, providerUri }) => {
      const uri = httpsUri(providerUri);
      return { provider, ...(uri ? { providerUri: uri } : {}) };
    });
    businesses.push({
      id: `google:${place.id}`,
      externalId: place.id,
      name: place.displayName.text,
      category,
      address: place.formattedAddress,
      location: { lat, lng },
      ...(googleMapsUri ? { googleMapsUri } : {}),
      ...(attributions.length ? { attributions } : {}),
    });
    seen.add(place.id);
    if (businesses.length === MAX_RESULTS) break;
  }
  return businesses;
}

function unavailable(): SearchResult {
  return {
    status: "error",
    message: "Business search is temporarily unavailable. Please try again later.",
  };
}

class ProviderFailure extends Error {
  constructor(readonly diagnostic: PlacesDiagnostic) {
    super("Places request failed");
  }
}

/** Limits apply to this server instance. Only pending requests are shared; results are never cached. */
export function createGooglePlacesSearch(options: SearchOptions = {}) {
  const apiKey = options.apiKey ?? (() => process.env["GOOGLE_PLACES_API_KEY"]);
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const diagnostics = options.diagnostics ?? reportPlacesDiagnostic;
  const inFlight = new Map<string, Promise<SearchResult>>();
  let requestTimes: number[] = [];
  let cooldownUntil = 0;

  function report(diagnostic: PlacesDiagnostic) {
    try {
      diagnostics(diagnostic);
    } catch {
      // Diagnostics must never change search behavior or trigger another paid request.
    }
  }

  async function request(search: BusinessSearch, key: string): Promise<SearchResult> {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const progress: {
      upstreamStatus: number | null;
      stage: PlacesDiagnostic["stage"];
      timedOut: boolean;
    } = { upstreamStatus: null, stage: "fetch", timedOut: false };
    try {
      return await Promise.race([
        (async (): Promise<SearchResult> => {
          const categoryQuery = search.category === "all" ? "" : categoryQueries[search.category];
          const textQuery = [search.query, categoryQuery, `in ${REGION.label}`]
            .filter(Boolean)
            .join(" ");
          const response = await fetcher(ENDPOINT, {
            method: "POST",
            cache: "no-store",
            // Older Workers runtimes reject redirect: "error" before making a request.
            // Manual mode works across runtimes and never forwards the key on redirects.
            redirect: "manual",
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": key,
              "X-Goog-FieldMask": FIELD_MASK,
            },
            signal: controller.signal,
            body: JSON.stringify({
              textQuery,
              pageSize: MAX_RESULTS,
              includePureServiceAreaBusinesses: false,
              locationRestriction: {
                rectangle: {
                  low: { latitude: REGION.bounds.south, longitude: REGION.bounds.west },
                  high: { latitude: REGION.bounds.north, longitude: REGION.bounds.east },
                },
              },
            }),
          });
          progress.upstreamStatus = response.status;
          progress.stage = "response";
          if (!response.ok) {
            const isRedirect = response.status >= 300 && response.status < 400;
            if (isRedirect) {
              try {
                await response.body?.cancel();
              } catch {
                // Best-effort cleanup must not replace the original provider failure.
              }
            }
            const info = isRedirect
              ? {}
              : safeGoogleErrorInfo(await response.json().catch(() => null));
            throw new ProviderFailure({
              category: classifyGoogleFailure(response.status, info),
              stage: "response",
              upstreamStatus: progress.upstreamStatus,
              ...info,
            });
          }
          const body: unknown = await response.json();
          const parsed = responseSchema.safeParse(body);
          if (!parsed.success) throw new Error("Invalid provider response");
          return { status: "ok", data: mapPlaces(parsed.data.places ?? [], search.category) };
        })(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            progress.timedOut = true;
            controller.abort();
            reject(new Error("Provider timed out"));
          }, TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      cooldownUntil = now() + COOLDOWN_MS;
      report(
        error instanceof ProviderFailure
          ? error.diagnostic
          : {
              category: progress.timedOut
                ? "timeout"
                : progress.stage === "response"
                  ? "invalid_response"
                  : "network_or_runtime",
              stage: progress.stage,
              upstreamStatus: progress.upstreamStatus,
            },
      );
      return unavailable();
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  return function searchGooglePlaces(input: unknown): Promise<SearchResult> {
    const search = normalizeSearch(input);
    if (!search) {
      report({ category: "request_validation", stage: "validation", upstreamStatus: null });
      return Promise.resolve({
        status: "error",
        message: "Enter a search of 3 to 120 characters, or choose a category.",
      });
    }
    let key: string | undefined;
    try {
      key = apiKey()?.trim();
    } catch {
      report({ category: "runtime_configuration", stage: "configuration", upstreamStatus: null });
      return Promise.resolve(unavailable());
    }
    if (!key) {
      report({ category: "configuration_missing", stage: "configuration", upstreamStatus: null });
      return Promise.resolve({
        status: "not_connected",
        reason: "Business search is not connected yet.",
      });
    }
    if (!hasSearchIntent(search)) return Promise.resolve({ status: "ok", data: [] });
    const identity = `${search.category}:${search.query.toLowerCase()}`;
    const pending = inFlight.get(identity);
    if (pending) return pending;
    const currentTime = now();
    requestTimes = requestTimes.filter((time) => time > currentTime - DAY_MS);
    if (
      currentTime < cooldownUntil ||
      inFlight.size >= MAX_CONCURRENT ||
      requestTimes.length >= MAX_PER_DAY ||
      requestTimes.filter((time) => time > currentTime - 60_000).length >= MAX_PER_MINUTE
    ) {
      report({ category: "local_rate_limit", stage: "limit", upstreamStatus: null });
      return Promise.resolve({
        status: "error",
        message: "Business search is temporarily limited. Please try again later.",
      });
    }
    requestTimes.push(currentTime);
    const result = request(search, key).finally(() => inFlight.delete(identity));
    inFlight.set(identity, result);
    return result;
  };
}

export const searchGooglePlaces = createGooglePlacesSearch();
