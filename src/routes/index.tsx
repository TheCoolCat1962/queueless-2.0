import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Clock, MapPin } from "lucide-react";
import { useState } from "react";
import { AppShell } from "@/components/app/AppShell";
import { Logo } from "@/components/app/Logo";
import { EmptyState, SkeletonRows } from "@/components/app/EmptyState";
import { CategoryChips } from "@/components/explore/CategoryChips";
import { MapPanel } from "@/components/explore/MapPanel";
import { SearchBar } from "@/components/explore/SearchBar";
import { BusinessDiscovery } from "@/components/explore/BusinessDiscovery";
import { dataService } from "@/lib/data/places-service";
import { REGION } from "@/lib/region";
import type { CategoryId } from "@/lib/types";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Explore wait times in New Orleans — Queueless" },
      {
        name: "description",
        content: "Community-powered wait times and local activity across the New Orleans area.",
      },
      { property: "og:title", content: "Explore wait times in New Orleans — Queueless" },
      {
        property: "og:description",
        content: "Community-powered wait times and local activity across the New Orleans area.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Explore,
});

function Explore() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryId>("all");
  const reports = useQuery({
    queryKey: ["reports"],
    queryFn: () => dataService.getRecentReports(),
  });

  return (
    <AppShell>
      <div className="xl:grid xl:h-dvh xl:grid-cols-[minmax(360px,440px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-5 px-4 pt-5 md:px-6 md:pb-8 xl:overflow-y-auto">
          <header>
            <div className="md:hidden">
              <Logo />
            </div>
            <div className="mt-4 flex items-end justify-between gap-3 md:mt-2">
              <h1 className="font-display text-3xl font-semibold tracking-tight">Explore</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
                <MapPin className="size-3.5 text-primary" aria-hidden /> {REGION.label}
              </span>
            </div>
          </header>
          <SearchBar value={query} onChange={setQuery} />
          <CategoryChips value={category} onChange={setCategory} />

          <MapPanel className="h-[38dvh] xl:hidden" />

          <section aria-labelledby="recent-h" className="space-y-3">
            <h2 id="recent-h" className="text-lg font-semibold">
              Recent wait reports
            </h2>
            {reports.isPending ? (
              <SkeletonRows count={2} />
            ) : reports.isError || reports.data.status === "error" ? (
              <EmptyState icon={AlertTriangle} tone="error" title="Couldn't load reports">
                Please try again shortly.
              </EmptyState>
            ) : (
              <EmptyState icon={Clock} title="No recent reports yet">
                Wait reports from the community will show here. Without a report, a wait is shown as
                unknown — never as 0 minutes.
              </EmptyState>
            )}
          </section>

          <BusinessDiscovery query={query} category={category} />
        </div>
        <div className="hidden xl:block xl:p-4">
          <MapPanel className="h-full" />
        </div>
      </div>
    </AppShell>
  );
}
