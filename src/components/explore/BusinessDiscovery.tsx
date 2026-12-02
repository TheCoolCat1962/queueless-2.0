import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Search, Store } from "lucide-react";
import { EmptyState, SkeletonRows } from "@/components/app/EmptyState";
import { dataService } from "@/lib/data/places-service";
import {
  hasSearchIntent,
  MAX_QUERY_LENGTH,
  MIN_QUERY_LENGTH,
  normalizeSearch,
  type BusinessSearch,
} from "@/lib/data/places-query";
import type { CategoryId } from "@/lib/types";
import { BusinessResults } from "./BusinessResults";

export function BusinessDiscovery({ query, category }: { query: string; category: CategoryId }) {
  const [search, setSearch] = useState<BusinessSearch>({ query, category });
  useEffect(() => {
    const timer = setTimeout(() => setSearch({ query, category }), 400);
    return () => clearTimeout(timer);
  }, [query, category]);

  const normalized = normalizeSearch(search);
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

  let content;
  if (!normalized) {
    content = (
      <EmptyState icon={Search} title="Search local businesses">
        Enter {MIN_QUERY_LENGTH}–{MAX_QUERY_LENGTH} characters for a business name or address, or
        clear the search and choose a category.
      </EmptyState>
    );
  } else if (debouncing || places.isPending) {
    content = <SkeletonRows />;
  } else if (places.isError || places.data.status === "error") {
    content = (
      <EmptyState icon={AlertTriangle} tone="error" title="Couldn't load businesses">
        <p>
          {places.data?.status === "error"
            ? places.data.message
            : "Business search is temporarily unavailable. Try again shortly."}
        </p>
        <button
          type="button"
          disabled={places.isFetching}
          onClick={() => void places.refetch()}
          className="mt-3 min-h-10 rounded-lg border border-border px-4 text-sm font-medium text-foreground disabled:opacity-50"
        >
          Try again
        </button>
      </EmptyState>
    );
  } else if (places.data.status === "not_connected") {
    content = (
      <EmptyState icon={Store} title="Business discovery isn't connected yet">
        {places.data.reason}
      </EmptyState>
    );
  } else if (!hasSearchIntent(normalized)) {
    content = (
      <EmptyState icon={Search} title="Find local businesses">
        Search by business name or address, or choose a category. Businesses with no community
        report show Wait unknown.
      </EmptyState>
    );
  } else if (places.data.data.length === 0) {
    content = (
      <EmptyState icon={Store} title="No businesses found">
        Try another name, address, or category within the provisional South Shore launch area.
      </EmptyState>
    );
  } else {
    content = <BusinessResults businesses={places.data.data} />;
  }

  return (
    <section aria-labelledby="discover-h" className="min-w-0 space-y-3">
      <h2 id="discover-h" className="text-lg font-semibold">
        Discover places
      </h2>
      <p className="text-sm text-muted-foreground">
        Search is limited to our provisional South Shore launch area.
      </p>
      {content}
    </section>
  );
}
