# Interactive Google Maps

Explore can display an interactive Google map alongside the current discovery results. The map uses the genuine businesses already returned through `PlacesDataService`; panning, zooming, selecting a pin, and changing appearance do not perform additional Places searches. No businesses, activity, popularity, or wait reports are generated for the map. A business without a valid community report has **Wait unknown**.

The map uses the existing provisional South Shore launch area. It does not expand service coverage, include Covington, or replace the future approved metro boundary work. See [Google Places discovery](google-places.md) for the exact current rectangle and provider-data restrictions.

## Use a separate browser key

Two credentials serve different purposes:

| Runtime name                  | Purpose                                    | Visibility and restrictions                                                            |
| ----------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `GOOGLE_PLACES_API_KEY`       | Server-side business discovery             | Private server credential; permits Places API (New). Never sent to the browser.        |
| `GOOGLE_MAPS_BROWSER_API_KEY` | Loading Maps JavaScript API in the browser | Intentionally browser-public; restrict to this app's websites and Maps JavaScript API. |

The browser must send its Maps key to Google to load the SDK. A visitor can inspect that browser credential. Keeping its configuration in Lovable Secrets does **not** make it private after the app returns it; protection comes from the correct API/site restrictions, quotas, and separation from server credentials.

Never copy the private Places key into the browser-key setting. The configuration handler refuses a browser key that equals the configured private Places key. It never falls back to the Places key when the browser setting is absent. See Google's [API security guidance](https://developers.google.com/maps/api-security-best-practices).

## Configure Google and allowed websites

For a standard Cloud key:

1. Select the intended Google Cloud project and enable **Maps JavaScript API**. Standard production use requires billing; the Demo Key exception below is for prototypes.
2. Create a **separate** browser API key. Do not change or expose the existing server key to make the map work.
3. Set **Application restrictions → Websites**. Add only the actual hosts that serve your app: its Lovable preview URL, published URL, and any custom domain. Include the scheme and allow the paths your app uses, for example `https://your-actual-project-host.example/*`. Replace the example with the real host; it is not a working Queueless address.
4. If local map verification is needed, add the actual local origin separately, such as `http://localhost:4173/*`. `localhost` and `127.0.0.1` are different hosts. Allow only the development origins you use.
5. Set **API restrictions → Restrict key → Maps JavaScript API**. This integration does not use browser Places, autocomplete, geocoding, routes, or Street View services, so do not add them to this key's permissions.
6. Review Google Cloud usage, quotas, and budget alerts. An alert is a notification, not a spending cap.

Use the preview's actual content host, which may differ from the Lovable editor URL. Avoid a wildcard that authorizes every project on a shared Lovable domain. Changing Google key restrictions can take time to propagate; a referrer error is not a reason to expose the server credential or permanently remove restrictions.

## Configure Lovable runtime settings

In the same connected Lovable project, open **More → Secrets** and add the name:

```text
GOOGLE_MAPS_BROWSER_API_KEY
```

Put the actual separate browser credential in the secure value field, not its display name, project ID, or key ID. No credential value belongs in a commit, issue, pull request, screenshot, or chat message. This code change does not automatically create, inspect, or alter your hosted secret settings.

The browser asks `PlacesDataService.getMapConfiguration` for one public configuration response. Its server function reads only the explicit browser-key setting at runtime and returns that intentionally public key with `Cache-Control: private, no-store`. It does not return arbitrary environment variables or the private Places credential. This public configuration endpoint is an application design choice; Lovable does not automatically expose a value merely because it has the word `BROWSER` in its name.

No `VITE_` variable, committed key, build-time replacement, Google SDK npm package, or build-time credential is required. Leave CI without real credentials. For local development, supply this runtime name through the process environment or an ignored `.env.local` file and restart the development server.

For this TanStack app, Lovable secret changes reach preview immediately. The existing published app receives them after publishing again. Refresh the browser after changing the map key because an already loaded Google SDK retains its configuration for that page. See [Lovable Secrets](https://docs.lovable.dev/features/secrets). Publishing remains a separate action; adding this feature does not publish or merge it automatically.

Without the browser setting, the app shows map setup guidance. A loader, authorization, or network failure shows an honest unavailable state. Business discovery can still work through its separate server configuration.

## Appearance and markers

**Settings → Map appearance** offers:

- **Queueless Map**: a roadmap styled to follow System/Light/Dark and the six accent choices.
- **Satellite**: Google's `hybrid` map type, which combines aerial imagery with Google's normal roads and labels. App controls and business pins still follow the theme/accent; satellite imagery is not recolored.

Preferences are stored with the existing user theme/accent settings. Changing appearance updates the existing map instead of intentionally constructing another map. Wait-status colors remain fixed status tokens; a user's accent choice is not evidence of a short or long wait.

The implementation uses a raster `google.maps.Map` with embedded JSON styles and native `OverlayView` DOM-button pins. It does not require a Map ID or cloud styling setup. Advanced markers require a Map ID, while inline `styles` are unavailable with a Map ID or vector map; those approaches cannot simply be combined. The native overlay avoids introducing deprecated legacy markers or an additional React/Maps dependency. See Google's [embedded styling guide](https://developers.google.com/maps/documentation/javascript/json-styling-overview), [Map options reference](https://developers.google.com/maps/documentation/javascript/reference/map#MapOptions.styles), [advanced-marker setup](https://developers.google.com/maps/documentation/javascript/advanced-markers/start), and [custom overlays](https://developers.google.com/maps/documentation/javascript/customoverlays).

Only current discovery results produce Queueless business pins. The map does not import a second set of business results or synthesize reports. Existing Google branding/copyright notices remain visible, and provider attribution from discovery is preserved. Do not cover those notices with controls or recolor attribution to follow the app accent.

## Billing and request limits

Standard Maps JavaScript map loads use the **Dynamic Maps** SKU. Google's [global pricing list](https://developers.google.com/maps/billing-and-pricing/pricing#maps-pricing) currently lists 10,000 free loads per month and $7 per 1,000 loads in the first paid volume tier. Check current prices, billing location, and account terms before enabling paid use; the old $200 monthly credit ended in 2025.

The application loads the Google SDK once per page and uses a single map instance for the current Explore view. Pins reuse the active search results. Theme/accent updates, pin selection, and ordinary pan/zoom operations do not make a new Places call. They should not be implemented by repeatedly creating `new Map(...)` instances. Leaving Explore and returning, reloading the page, or opening another browser tab can create a new map and another billable load. A singleton script loader is not a guarantee of one billed load for a whole user session. See Google's [Dynamic Maps billing trigger](https://developers.google.com/maps/billing-and-pricing/sku-details/maps#sku_dynamic_maps) and [Maps JavaScript usage guidance](https://developers.google.com/maps/documentation/javascript/usage-and-billing).

The local 20/minute, 1,000/day, concurrency, and cooldown safeguards documented for Places apply to server discovery requests. They **do not cap Maps JavaScript usage**, whose requests go directly from the browser to Google. Configure the appropriate Google project quotas and monitor actual map loads. Budget alerts do not enforce a hard cost limit.

Google's **Maps Demo Key** supports map rendering, JSON styling, markers, and events without billing for prototyping. Its daily limits can change; when reached, use pauses until reset. It is not intended for production. A Demo Key is not inherently incompatible with this map, but it does not justify exposing the existing private Places credential or skipping the separate browser-key restrictions. Provision a separate browser-appropriate key using the controls offered for your key/project. See Google's [Maps JavaScript Demo Key guide](https://developers.google.com/maps/documentation/javascript/demo-key).

## Verify and troubleshoot

Automated tests can exercise configuration, SDK boundaries, appearance updates, and real-data pin handling without real Google credentials. Such tests use isolated mocks; mocked businesses are not included in application data or served as fallbacks.

Live Google imagery, domain authorization, and billing behavior cannot be confirmed merely by a passing build or mocked SDK test. Those checks require a correctly configured separate browser key and the actual preview/published origin. This development work does not claim that a real browser key has been configured or that paid map loads were verified.

When checking the deployed app:

1. Confirm the intended branch/build is actually running and the browser-key runtime setting exists in that same Lovable project. Do not retrieve or paste its value to prove this.
2. Open Explore on the allowed preview/published origin. Missing configuration should show setup guidance; it should never expose the private Places key.
3. If Google rejects loading, inspect the Maps JavaScript error code in the browser console. Common causes include Maps JavaScript API not enabled, an unlisted referrer, key restrictions, a Demo daily limit, or billing configuration for a standard key. Avoid sharing full script URLs or network dumps containing the browser credential.
4. Search for a real business through the existing discovery flow. Pins should correspond to those results, and businesses without community reports should retain **Wait unknown**. An empty search/result set is not permission to add demonstration pins.
5. Check Queueless Map and Satellite, light/dark/system, each accent, zoom/pan, pin keyboard access, and narrow/wide layouts. Confirm Google attribution stays readable.

Use Google's [Maps JavaScript error guide](https://developers.google.com/maps/documentation/javascript/error-messages) to interpret provider error codes. A map failure and a server-side Places failure are different paths with different credentials; consult [Places diagnostics](google-places.md#troubleshoot-a-failed-search) for the latter. No deployment settings, credentials, publishing, or repository merge are changed automatically by this guide.
