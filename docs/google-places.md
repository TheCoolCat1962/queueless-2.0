# Google Places discovery

Queueless can discover real businesses through Google Places Text Search (New). The browser calls `PlacesDataService`; a server-only adapter validates the request, calls Google, and returns the fields the interface needs. Components do not call Google directly.

This feature reads business details. It does not create community reports, sign users in, save favorites, publish the application, or add a live map. Businesses without a valid community report display **Wait unknown**. Discovery results are not evidence of a wait, a visit, current activity, or popularity.

Without a configured key, discovery returns `not_connected` and the interface shows setup guidance. No Google key is configured in this development environment, so successful responses from the live Google API have not been verified here. Automated provider tests use isolated mocked responses; they are not application data or a product fallback.

## Configure Google Cloud

For a no-cost prototype, Google's **Maps Demo Key supports Places API (New), including the server-side Text Search endpoint used here, without enabling billing**. It excludes photos, reviews, EV charging options, and fuel options; this application requests none of those fields. The word "Demo" is not evidence that a key is incompatible. Demo keys have daily limits and are intended for prototyping, not production. See the official [Maps Demo Key guide](https://developers.google.com/maps/demo-key) and [Places API setup](https://developers.google.com/maps/documentation/places/web-service/get-api-key).

Google's general Demo Key documentation says its limits can change and usage pauses when a daily limit is reached. The [AI Studio documentation](https://developers.google.com/maps/ai/ai-studio#troubleshooting_and_quotas) specifies 100 calls per day per API for keys issued through that flow; do not assume that number applies to every Demo Key. Check the limits shown for your actual key/project. Repeated searches or retries can consume the remaining allowance.

For a standard Google Cloud key or production deployment:

1. Create or select a Google Cloud project and enable billing.
2. Enable **Places API (New)** (`places.googleapis.com`) for that same project. Selecting an API in a key's restrictions does not enable the API itself; these are separate settings.
3. Create a dedicated server API key or configure an existing one. Its API restrictions must permit Places API (New).
4. If your deployment has a stable, trusted outbound IP address, apply an IP application restriction for that address. Browser HTTP-referrer restrictions are incompatible with this server-to-server REST call. Check your actual hosting egress before adding IP restrictions; do not assume a Cloudflare deployment has a dedicated static address.
5. Set conservative Google Cloud request quotas and budget alerts before using the key. These are separate controls: alerts notify you; they do not stop spending. The application limits below are not a global budget cap.

Do not put a real key in a commit, issue, pull request, screenshot, or chat message. Keep separate keys for future browser map features and server discovery. See Google's [API security guidance](https://developers.google.com/maps/api-security-best-practices) and [quota guidance](https://developers.google.com/maps/documentation/places/web-service/usage-and-billing#usage_limits).

## Configure the runtime secret

In the connected Lovable project, open **More → Settings → Secrets** and add:

```text
GOOGLE_PLACES_API_KEY
```

Enter the full credential string from Google's **Show key** action in Lovable's secret value field. A label such as "Google Maps Demo Key", a key ID, or a project ID is not the credential value. Keep the name exactly `GOOGLE_PLACES_API_KEY` in the same Lovable project that serves this app.

This repository change does not create, read, or modify your hosted secret settings automatically. Follow [Lovable's secrets documentation](https://docs.lovable.dev/features/secrets) for the current UI and deployment behavior: TanStack preview receives secret changes immediately, while an existing published application receives them after publishing again. A GitHub merge alone does not confirm that a published runtime received a newly saved secret. No key value, prefix, or length needs to be shared to troubleshoot configuration.

The server reads the runtime variable inside the request handler. It is not needed during a build or in CI. The existing Nitro/Cloudflare configuration supports runtime server environment variables; no Cloudflare SDK or extra application dependency is required. See [TanStack environment variables](https://tanstack.com/start/latest/docs/framework/react/guide/environment-variables) and [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

For local development, supply `GOOGLE_PLACES_API_KEY` in the local process environment or an ignored `.env.local` file, then restart the development server. The existing `*.local` ignore rule covers `.env.local`. Never use a `VITE_` prefix for this key: those variables can be included in browser assets. Do not replace or broadly ignore Lovable's tracked public `.env` configuration.

## Troubleshoot a failed search

After the diagnostics change is merged and the intended preview/deployment is running it, reproduce the failure once with an ordinary business search. Inspect that runtime's server console/logs and filter for the stable prefix **`[Queueless Places]`**. Give a provider failure's 30-second cooldown time to expire before testing a corrected configuration; repeatedly selecting Try again during the cooldown does not prove the correction failed.

Diagnostic records contain only these fields:

- `category`: a fixed failure classification.
- `stage`: `configuration`, `validation`, `limit`, `fetch`, `response`, or `server_function`.
- `upstreamStatus`: the observed Google HTTP status, or `null` when no upstream response status was captured.
- Optional `googleStatus` and `googleReason`: allowlisted canonical status and `ErrorInfo.reason` values, when recognized.

These diagnostics exclude the key, request headers, search text, raw exceptions, response bodies/messages, Google metadata, and project identifiers. Share only the sanitized classification fields if help is needed. Do not paste a secret or an unrestricted console/network dump.

An upstream status of `null` does **not** mean Google rejected the key. It can indicate missing configuration, a local request limit, a runtime/fetch exception, a timeout before a response, or a server-function failure. A Google 4xx status is evidence of an upstream rejection; its safe reason helps distinguish the next action. The browser's server-function request can itself have HTTP 200 while its serialized result reports an error, so its HTTP status is not the same as `upstreamStatus`.

If no diagnostic appears for the attempted search, verify that the server-function request reaches the intended runtime. Preview access checks, CSRF protection, routing, or a stale client/server revision can reject a request before this handler executes. An HTTP 401 or 403 from the preview or RPC endpoint is not, by itself, a Google authentication failure.

| Diagnostic category             | What to check next                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `configuration_missing`         | Confirm the exact secret name in the correct Lovable project and the preview/published deployment behavior above.                                                   |
| `runtime_configuration`         | The server could not read configuration normally. Check runtime secret availability and the deployed server environment.                                            |
| `request_validation`            | Use 3–120 characters, or empty text with a supported category. Do not change credentials for invalid input.                                                         |
| `local_rate_limit`              | Wait for the instance's minute/day/concurrency limit or provider cooldown. This is not a new rejection by Google.                                                   |
| `authentication`                | Verify that the secret contains the actual current credential, rather than its display name or ID.                                                                  |
| `api_restriction`               | For a standard Cloud key, verify Places API (New) is allowed and server application restrictions match the actual hosting egress.                                   |
| `api_disabled`                  | For a standard Cloud project, enable `places.googleapis.com` in the same project and allow a few minutes for propagation.                                           |
| `billing`                       | Check billing only when the upstream classification indicates it. A supported Demo Key does not require billing merely to test this search.                         |
| `quota`                         | Check the issuing flow's daily Demo allowance or the Cloud project's quotas. Wait for reset or deliberately change the plan/limits; a retry does not restore quota. |
| `invalid_request`               | Review the adapter request, required field mask, and current API contract. HTTP 400 alone does not establish a bad API key.                                         |
| `permission_denied`             | Inspect the recognized safe Google status/reason and project/API access. HTTP 403 alone does not identify which restriction failed.                                 |
| `redirect`                      | The adapter rejected a 3xx response without following it. Check the endpoint/runtime path; do not switch to following redirects carrying the key.                   |
| `upstream`                      | Google returned another unsuccessful status. Check service availability and retry manually after the cooldown.                                                      |
| `invalid_response`              | An upstream response could not be decoded or did not match the expected envelope. Check adapter tests and runtime compatibility without logging the raw body.       |
| `network_or_runtime`, `timeout` | Check runtime fetch support, outbound connectivity, and the eight-second timeout. Do not assume these categories prove a credential problem.                        |
| `server_function`               | Check the deployed server-function route/transport and matching client/server revision. The failure may occur before the provider adapter runs.                     |

The initial adapter used `redirect: "error"`. Cloudflare documents that Workers with a compatibility date before **2026-12-22**, without `fetch_redirect_error`, reject that option before sending a request. That is a confirmed compatibility defect for the repository's generated Workers target. The adapter instead uses `redirect: "manual"` and rejects 3xx responses itself, preserving the rule that credentials never follow a redirect. No Lovable-managed compatibility setting is changed. See [Cloudflare redirect handling](https://developers.cloudflare.com/workers/runtime-apis/request/) and its [compatibility flag reference](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch).

That target defect is not proof of the cause of a particular Lovable preview failure: a preview may use a different runtime, including Node.js. The safe diagnostic record and the actual deployed revision are needed to identify the observed failure. No live Google response or secret has been inspected to establish a remote root cause here.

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

Each search uses a single Text Search (New) request with a fixed field mask for identifiers, display names, addresses, coordinates, types, business status, Google Maps links, and required data-provider attribution. It does not request ratings, reviews, popularity, phone numbers, opening hours, photos, or website details. For standard Cloud keys, the required display fields put these searches in the **Text Search Pro** billing tier; requesting fewer result rows does not make a billed request free. Demo Keys use the separate prototyping limits described above.

For standard billed keys, the [current global pricing list](https://developers.google.com/maps/billing-and-pricing/pricing#places-pricing) lists a 5,000-request monthly free usage cap for Text Search Pro and $32 per 1,000 requests in its first paid volume tier. Check current pricing, your billing location, and your agreement before enabling paid use. Do not rely on the old $200 monthly credit, which ended in 2025.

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
