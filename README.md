# Queueless 2.0

Community-powered guide to real business wait times and local activity in the **New Orleans metro**.

## Current progress

- Explore screen (search, category chips, interactive map when configured, recent reports, discover places), Favorites, Report, Profile, Settings.
- Theme (System/Light/Dark) and accent (Blue/Emerald/Orange/Purple/Pink/Teal), applied instantly and saved in `localStorage`.
- Map appearance: **Queueless Map** follows the theme/accent; **Satellite** shows aerial imagery with labels. The setting is saved with the user's preferences. Map pins use the current genuine discovery results and do not imply a reported wait.
- Wait-status colors are fixed tokens, independent of the accent.
- All UI data goes through `src/lib/data/places-service.ts` (`PlacesDataService`). Business discovery can use Google Places (New) through a server-only adapter; the API key stays on the server. Missing configuration shows an honest setup state. Reports and favorites remain unconnected — **no fake businesses, reports, pins or activity**.
- Discovery supports business-name/address search and category filters within the existing provisional South Shore rectangle, excluding Covington. Google-sourced business details include Google Maps and third-party attribution; a discovered business still has **Wait unknown** without a genuine, valid community report.
- Rules in `src/lib/wait.ts`: no report = "unknown" (never 0 min); reports expire after 90 minutes.

For Google Cloud/Lovable setup, cost limits, caching restrictions, and the remaining launch requirements, see [Google Places discovery](docs/google-places.md). The integration remains usable without credentials; real Google API responses have not been verified in this development environment.

The map needs its own restricted browser key, separate from the private Places key. See [Interactive Google Maps setup](docs/google-maps.md) for configuration, map-load billing, and verification limits. Missing map configuration shows an honest setup state.

## Run / test

Use Bun **1.4.4** and Node.js **24.22.1**, matching CI. Node runs the existing tool CLIs; Bun installs dependencies using `bun.lock`.

```bash
bun install --frozen-lockfile
bun run dev
bun run test
bun x --no-install tsc --noEmit
bun run build
```

## Automated pull request checks

[Pull request checks](.github/workflows/checks.yml) runs when a pull request targeting `main` is opened, reopened, or updated, including draft PRs. New pushes cancel older runs for the same PR.

- **Tests, types, and build** installs dependencies with the frozen lockfile and runs the tests, TypeScript checking, and production build. A failure fails the job. After a successful install, TypeScript and the build still run if another check fails.
- **Style baseline (informational)** runs ESLint and Prettier separately on a clean checkout. Their failures remain visible in step logs and the run summary but do not fail the job while the existing baseline is unresolved. Setup or dependency installation failures still fail the job.

To inspect results, open the PR's **Checks** tab or select **Actions → Pull request checks**. Open either job for its logs; the workflow run's summary lists each check's actual result. Use **Re-run failed jobs** for failures or **Re-run all jobs** to repeat informational style checks.

Run the same read-only style checks locally with:

```bash
bun run lint
bun x --no-install prettier --check .
```

The project still has existing formatting errors and React refresh warnings. ESLint and Prettier report the current baseline without blocking these checks or weakening either tool's configuration. Once the baseline is resolved, remove `continue-on-error` from the two style steps in a separate reviewed PR.

The workflow uses a read-only `contents: read` GitHub token, does not persist checkout credentials, and needs no additional secrets or application dependencies. Actions are pinned to commit SHAs; update those pins and the Bun/Node versions deliberately and verify the same commands before changing them. It does not deploy or merge changes. Making **Tests, types, and build** mandatory for merging requires a separate repository ruleset or branch-protection setting; this PR does not change those settings.

## TODO

- **Metro boundary validation**: replace the bounding box in `src/lib/region.ts` with a metro polygon; reject Northshore (e.g. Covington) results.
- **Public launch**: add public Terms of Use and Privacy Policy that include the required Google terms/privacy links; review provider policies and deployment-wide cost/access controls.
- **Supabase / Auth / RLS**: tables for wait reports & favorites, RLS per user, optional sign-in.
- **Reporting**: submission flow, 90-minute expiry enforced server-side, abuse protection.
- **GitHub / Codex handoff**: connect GitHub, keep `AGENTS.md` rules current.
