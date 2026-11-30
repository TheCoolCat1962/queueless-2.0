# Google Places discovery

Queueless can discover real businesses through Google Places Text Search (New). The browser calls `PlacesDataService`; a server-only adapter validates the request, calls Google, and returns the fields the interface needs. Components do not call Google directly.

This feature reads business details. It does not create community reports, sign users in, save favorites, publish the application, or add a live map. Businesses without a valid community report display **Wait unknown**. Discovery results are not evidence of a wait, a visit, current activity, or popularity.

Without a configured key, discovery returns `not_connected` and the interface shows setup guidance. No Google key is configured in this development environment, so successful responses from the live Google API have not been verified here. Automated provider tests use isolated mocked responses; they are not application data or a product fallback.

## Configure Google Cloud

1. Create or select a Google Cloud project and enable billing.
2. Enable **Places API (New)** for that project.
3. Create a dedicated server API key. Restrict its allowed APIs to Places API (New).
4. If your deployment has a stable, trusted outbound IP address, apply an IP application restriction for that address. Browser HTTP-referrer restrictions are intended for browser keys and do not secure this server-to-server integration. Check your actual hosting egress before adding IP restrictions; do not assume a Cloudflare deployment has a dedicated static address.
5. Set conservative Google Cloud request quotas and budget alerts before using the key. These are separate controls: alerts notify you; they do not stop spending. The application limits below are not a global budget cap.

Do not put a real key in a commit, issue, pull request, screenshot, or chat message. Keep separate keys for future browser map features and server discovery. See Google's [API security guidance](https://developers.google.com/maps/api-security-best-practices) and [quota guidance](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing#usage_limits).

## Configure the runtime secret

In the connected Lovable project, open **More → Settings → Secrets** and add:

```text
GOOGLE_PLACES_API_KEY
```

Enter the key's value in Lovable's secret field. This repository change does not create, read, or modify your hosted secret settings automatically. Follow [Lovable's secrets documentation](https://docs.lovable.dev/features/secrets) for the current UI and deployment behavior: TanStack preview receives secret changes immediately, while an existing published application receives them after publishing again.

The server reads the runtime variable inside the request handler. It is not needed during a build or in CI. The existing Nitro/Cloudflare configuration supports runtime server environment variables; no Cloudflare SDK or extra application dependency is required. See [TanStack environment variables](https://tanstack.com/start/latest/docs/framework/react/guide/environment-variables) and [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

For local development, supply `GOOGLE_PLACES_API_KEY` in the local process environment or an ignored `.env.local` file, then restart the development server. The existing `*.local` ignore rule covers `.env.local`. Never use a `VITE_` prefix for this key: those variables can be included in browser assets. Do not replace or broadly ignore Lovable's tracked public `.env` configuration.

## Search area and categories

The current service area is the unchanged provisional rectangle from `src/lib/region.ts`:

| Boundary | Coordinate |
| -------- | ---------: |
| South    |       29.8 |
| North    |       30.1 |
| West     |     -90.35 |
| East     |     -89.85 |

This covers a limited South Shore area and excludes Covington. It is **not a complete approved metro polygon** or a claim that every approved surrounding community is covered. This integration does not expand the launch area.

Requests use Google's rectangular `locationRestriction`, rather than a location bias that can return results outside the requested area. The server also rejects malformed or out-of-bounds provider records before returning them. Google documents categorical-query limitations on location restriction, so provider filtering alone is not treated as sufficient for name/address searches.

Google's provider types are mapped to Queueless categories. A category filter narrows discovery; it does not guarantee a complete directory of every matching local business. Unsupported place records are not turned into invented businesses. See [Text Search (New)](https://developers.google.com/maps/documentation/places/web-service/text-search) and [supported place types](https://developers.google.com/maps/documentation/places/web-service/place-types).

## Cost controls

Each search uses a single Text Search (New) request with a fixed field mask for identifiers, display names, addresses, coordinates, types, business status, Google Maps links, and required data-provider attribution. It does not request ratings, reviews, popularity, phone numbers, opening hours, photos, or website details. The required display fields put these searches in the **Text Search Pro** billing tier; requesting fewer result rows does not make a request free.

The [current global pricing list](https://developers.google.com/maps/billing-and-pricing/pricing#places-pricing) lists a 5,000-request monthly free usage cap for Text Search Pro and $32 per 1,000 requests in its first paid volume tier. Check current pricing, your billing location, and your agreement before enabling the key. Do not rely on the old $200 monthly credit, which ended in 2025.

The application includes these controls:

- Search text is trimmed and limited to 3–120 characters when present. Empty text with **All** selected makes no Google request; selecting a specific category can run a category-only search.
- Text input is debounced for 400 ms. Searches request at most 10 results with no automatic pagination.
- There are no automatic search retries or focus/reconnect refetches. Simultaneous identical in-flight requests can share one provider request.
- Each server instance allows at most 20 outbound requests per minute, 1,000 per day, and 3 concurrent requests. Requests time out after 8 seconds. Provider rate-limit, network, and unavailable/error responses trigger a 30-second cooldown; successful searches do not.

These counters and cooldowns are process/instance memory. They reset when an instance restarts and are not coordinated across multiple workers. They are useful local safeguards, **not durable deployment-wide quotas**. Set actual Google project quotas for global request limits, monitor usage, and consider deployment-wide rate/access controls before a public launch. This change adds no authentication flow.

## Caching and storage

Google restricts caching of Places content. This implementation does not keep a completed server-result cache or persist business names, addresses, or full provider responses in a database, browser storage, service-worker cache, or CDN. The active query keeps only the response needed to display the current results; inactive client queries use `gcTime: 0`. In-flight coalescing ends when the request settles and is not a retained response cache.

Place IDs are exempt identifiers that may be stored indefinitely, for example as future favorite/report references. Google's service-specific terms separately permit caching Places coordinates for up to 30 consecutive calendar days, followed by deletion; that is not permission to retain a whole business record for 30 days. This feature does not introduce a coordinate cache. Do not add persistent full-result caching to reduce costs without an applicable permission or licensing arrangement.

The intended cost savings come from bounded requests, field masks, debouncing, in-flight coalescing, and upstream quotas. See Google's [Places data-storage policies](https://developers.google.com/maps/documentation/places/web-service/policies#data_storage_caching_and_scraping) and [service-specific terms, section 15](https://cloud.google.com/maps-platform/terms/maps-service-terms#15.-places-api-legacy-and-new).

## Attribution and public launch

The discovery list displays Google Maps attribution and any third-party data-provider attribution returned for a result. Google details are visually separated from Queueless community wait information. Do not hide attribution, recolor the Google Maps logo to match the user's accent, or treat Google details as community-submitted reports.

The following official, unmodified SVGs are included for the app's light and dark backgrounds:

- `public/attribution/google-maps-light.svg`: Google's `GoogleMaps_Logo_DarkGray.svg`.
- `public/attribution/google-maps-dark.svg`: Google's `GoogleMaps_Logo_White.svg`.

Source: Google's [attribution asset download](https://developers.google.com/static/maps/documentation/images/Google_Maps_Attribution_Assets.zip), linked from its [Places attribution requirements](https://developers.google.com/maps/documentation/places/web-service/policies#google_maps_attribution_requirements). Preserve the artwork and aspect ratio. Google's guidance calls for a 16–19 px logo height, clear space of 10 px to the left/right/top and 5 px below, accessible contrast, and the accessible label **Google Maps**. A future live map showing Places data must use Google Maps under the applicable Places terms; the current map panel remains a setup placeholder.

Before a public launch, provide publicly accessible Terms of Use and a Privacy Policy with the required Google terms and privacy links, and review the current provider requirements. This PR does not publish the application or represent those launch requirements as completed. Refer to [Places policies](https://developers.google.com/maps/documentation/places/web-service/policies) when changing attribution, storage, boundaries, or map providers.
