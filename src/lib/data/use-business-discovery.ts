import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { isWithinRegion } from "@/lib/region";
import type { Business, CategoryId } from "@/lib/types";
import { dataService } from "./places-service";
import { hasSearchIntent, normalizeSearch, type BusinessSearch } from "./places-query";

const NO_BUSINESSES: Business[] = [];

/** One active search supplies both the list and map; neither view fetches its own results. */
export function useBusinessDiscovery(query: string, category: CategoryId) {
  const [search, setSearch] = useState<BusinessSearch>({ query, category });
  useEffect(() => {
    const timer = setTimeout(() => setSearch({ query, category }), 400);
    return () => clearTimeout(timer);
  }, [query, category]);

  const normalized = useMemo(() => normalizeSearch(search), [search]);
  const debouncing = query !== search.query || category !== search.category;
  const places = useQuery({
    queryKey: ["places", normalized?.query ?? search.query, search.category],
    queryFn: ({ signal }) => dataService.searchBusinesses(normalized ?? search, { signal }),
    enabled: normalized !== null,
    // Keep only the active view's results: no persistent/inactive Places-content cache.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const businesses = useMemo(() => {
    if (
      !normalized ||
      !hasSearchIntent(normalized) ||
      debouncing ||
      places.isPending ||
      places.isError ||
      places.data?.status !== "ok"
    ) {
      return NO_BUSINESSES;
    }
    return places.data.data.filter(
      (business) =>
        Number.isFinite(business.location?.lat) &&
        Number.isFinite(business.location?.lng) &&
        isWithinRegion(business.location.lat, business.location.lng),
    );
  }, [normalized, debouncing, places.isPending, places.isError, places.data]);

  return { normalized, debouncing, places, businesses };
}

export type BusinessDiscoveryState = ReturnType<typeof useBusinessDiscovery>;
