import type { Business } from "@/lib/types";
import { formatWait } from "@/lib/wait";
import { CATEGORIES } from "./CategoryChips";

export function BusinessResults({ businesses }: { businesses: Business[] }) {
  return (
    <div className="min-w-0 space-y-3">
      <ul aria-label="Business results" className="min-w-0 space-y-3">
        {businesses.map((business) => (
          <li key={business.id} className="min-w-0 rounded-2xl border border-border bg-card p-4">
            <h3 className="break-words font-semibold">{business.name}</h3>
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
