import type { Business } from "@/lib/types";
import { formatWait } from "@/lib/wait";
import { CATEGORIES } from "./CategoryChips";

export function BusinessResults({
  businesses,
  selectedId,
  onSelect,
}: {
  businesses: Business[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-3">
      <ul aria-label="Business results" className="min-w-0 space-y-3">
        {businesses.map((business) => (
          <li
            key={business.id}
            id={`business-${business.id}`}
            className={`min-w-0 rounded-2xl border bg-card p-4 ${selectedId === business.id ? "border-primary ring-1 ring-primary" : "border-border"}`}
          >
            <h3>
              <button
                type="button"
                aria-pressed={selectedId === business.id}
                onClick={() => onSelect(business.id)}
                className="min-h-10 break-words text-left font-semibold underline-offset-4 hover:underline focus-visible:rounded focus-visible:outline-2 focus-visible:outline-ring"
              >
                {business.name}
              </button>
            </h3>
            <p className="mt-1 break-words text-sm text-muted-foreground">{business.address}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {CATEGORIES.find((category) => category.id === business.category)?.label}
            </p>
            {business.googleMapsUri && (
              <a
                href={business.googleMapsUri}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-sm text-primary underline underline-offset-4"
              >
                View on Google Maps
              </a>
            )}
            {business.attributions?.map((attribution, index) => (
              <p
                key={`${attribution.provider}-${index}`}
                className="mt-1 break-words text-xs text-muted-foreground"
              >
                {attribution.providerUri ? (
                  <a
                    href={attribution.providerUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4"
                  >
                    {attribution.provider}
                  </a>
                ) : (
                  attribution.provider
                )}
              </p>
            ))}
            <p className="mt-3 border-t border-border pt-2 text-sm font-medium text-status-unknown">
              {formatWait({ kind: "unknown" })}
            </p>
          </li>
        ))}
      </ul>
      <div className="px-2.5 pb-[5px] pt-2.5">
        <img
          src="/attribution/google-maps-light.svg"
          alt="Google Maps"
          className="h-4 w-auto dark:hidden"
        />
        <img
          src="/attribution/google-maps-dark.svg"
          alt="Google Maps"
          className="hidden h-4 w-auto dark:block"
        />
      </div>
    </div>
  );
}
