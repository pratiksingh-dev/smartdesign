# Journey Mapper

One place where designers see a screen together with its funnel numbers, user behaviour,
user research, market research and the next design. Then they can measure whether the change worked.

```
Your site + SDK ──events──▶ API ──▶ Postgres
                             │
                             ├─ screens (from URLs) + automatic screenshots
                             ├─ funnels, exits, scroll depth, clicks, rage clicks
                             ├─ research notes, matched to screens (a person confirms)
                             ├─ Figma links and hypotheses per screen
                             ▼
                        Dashboard (screen workspace)
```

## What works today (v0.1, web only)

| Area | Status |
|---|---|
| **Web SDK** (`packages/sdk`, 6 KB) | One script tag. Screen views (including single-page-app navigation), clicks with position, rage clicks, scroll depth, time on screen, JS errors, custom events. Batches over `sendBeacon`. Never records input values; `data-jm-mask` hides element text. |
| **Database** | Postgres. Built in (PGlite) for local use with nothing to install; any Postgres server via `DATABASE_URL`. |
| **Ingestion API** | `POST /api/v1/ingest`, validated against the shared event schema, drops duplicate events, scoped to a project key that can only write. |
| **Screens** | URL → screen key (`/product/8812` → `/product/:id`), readable names, automatic mobile and desktop screenshots via headless Chromium. |
| **Analytics** | Exit rate per screen and device, funnels (ordered visits), scroll reach, click heatmap points, top clicked and rage-clicked elements. |
| **Research** | Add notes or import a CSV. Each note is matched to a screen from the words on it (screen name and button labels). Matches stay "suggested" until a person confirms. |
| **Designs and iteration** | Link Figma frames to a screen and view them next to the live screen. Hypotheses go from idea → design → shipped, and once shipped the exit rate is compared for 14 days before and after. |
| **Dashboard** | Screens list, screen workspace (screenshot + heatmap/scroll overlay, funnel, behaviour, research, designs, next iteration), funnels builder, research inbox, install page. |
| **Change log** | Every relink, rename, funnel, design and hypothesis change is written to `change_log`. |

## Run it locally

You only need **Node.js 20 or newer** (https://nodejs.org). No database or Docker to install:
the API runs Postgres inside Node (PGlite) and keeps its data in `apps/api/data/`.

```bash
npm install
npm start
```

`npm start` builds the SDK, starts the API, the demo shop and the dashboard, downloads the
screenshot browser the first time (~150 MB), loads 200 demo shopper sessions plus sample research,
and opens http://localhost:5173. Press Ctrl+C to stop; your data is kept for next time.

| Address | What |
|---|---|
| http://localhost:5173 | Dashboard |
| http://localhost:4000 | Demo shop with the SDK installed. Click around and your visits appear in the dashboard. |
| http://localhost:8787 | API |

The demo shop's Payment page has deliberate problems (a coupon button that does nothing, the Pay
button far down on mobile, UPI hidden), so the dashboard has something real to find.

Other commands:

```bash
npm run demo-data -- 100      # add 100 more demo sessions (no browser needed)
npm run simulate -- 50        # 50 sessions driven by a real headless browser
npm test                      # unit tests
```

To start over with empty data, stop it and delete `apps/api/data/`.

**Using your own Postgres instead** (for production or bigger data): set `DATABASE_URL` in `.env`
(copy `.env.example`), for example after `docker compose up -d`.

## Install on a real site

Install page in the dashboard, or:

```html
<script src="https://YOUR_API/sdk/jm.js" data-project-key="pk_..." data-endpoint="https://YOUR_API" defer></script>
```

```js
JourneyMapper.screen('checkout_payment');               // name a screen explicitly (SPAs)
JourneyMapper.track('coupon_applied', { valid: false });  // custom event
```

For screenshots, the API must be able to open the site's pages. Pages behind a login aren't captured yet.

## Layout

```
packages/event-schema   shared event contract (SDK and API)
packages/sdk            web SDK, built to dist/jm.js
apps/api                Fastify + Postgres: ingestion, analytics, research, screenshots
apps/dashboard          React + Vite
apps/demo-shop          fake shop for local testing
scripts/                npm start, demo data, browser simulator, sample research
```

Tests: `npm test` (screen keys, funnels, research matching, CSV parsing).

## Not built yet (next steps)

1. **Login and permissions.** The dashboard API has no authentication yet: run it locally only.
2. **Session replay** (rrweb) and links from a heatmap spot to the sessions behind it.
3. **AI summaries and better research matching** (Claude API) on top of the rule-based matching.
4. **Screenshots for logged-in pages**: capture DOM snapshots from the SDK instead of revisiting URLs.
5. **Goal screens** set by the user (now guessed from words like "confirm").
6. **Imports** from GA4 / Mixpanel / Amplitude, Figma API thumbnails, Jira export.
7. **Scale**: partition `events` by month, then consider ClickHouse; move screenshots to S3/R2.
8. **Mobile SDKs** (Android first) using the same event schema.
