# SmartDesign

For product designers and PMs: every **flow** of your app (sign up, KYC, checkout…) as one page,
with each step's **screen**, its **funnel numbers** from your analytics tool, the **research** about
it, and the team's **ideas**, so you can see where people leave, why, and whether a fix worked.
Several people work in it at once, like in Figma: live presence, comments with @mentions, an
activity feed, and per-product roles.

```
Tableau view / CSV ──▶ funnel numbers per step, day and platform ─┐
Screens (upload, Figma link) ─────────────────────────────────────┼─▶ Flow page ─▶ Step page
Research notes (matched to a step, a person confirms) ────────────┤     live presence, comments,
Ideas (idea → designing → shipped, before/after measured) ────────┘     @mentions, activity
```

## Version 1: what is in it

| Area | What it does |
|---|---|
| **Accounts and access** | Email and password. An organization has products (e.g. the Android app, the iOS app, the website, or one product with three platforms). Each product has its own members with a role: **viewer** (sees everything, comments), **editor** (also changes flows, screens, numbers, research, ideas), **admin** (also people, Tableau, settings). Organization owners and admins are admins of every product. Invites are links an admin copies and sends. |
| **Flows** | A flow is a funnel: ordered steps. The home page shows every flow with a filmstrip of its screens, its conversion, the change from the previous period, and the step where most people leave. |
| **Funnel numbers** | From **Tableau**: connect once with a personal access token (Settings), pick the view that holds the funnel, map its columns, and later press “Sync from Tableau”. Or from a **CSV** exported from Tableau or anything else. Long format (date, platform, step, users; Tableau’s “Measure Names / Measure Values” is recognised) or one column per step. Comma, tab or semicolon separated. |
| **Paths** | A flow can branch: by persona (salaried, self-employed, student), new or repeat user, KYC route. A path is the version of the flow one kind of user goes through: a chosen set of its steps. Pick a path at the top of the flow page; “Edit paths” adds or changes them. A path can take its numbers from a **segment** (e.g. `Student`) when the imported data has a segment column. |
| **Flow page** | Journey with each step’s screen, users and the share who leave; comparison by platform (Android / iOS / web) with the outliers marked; daily conversion with markers on the days ideas shipped; where the numbers come from. |
| **Step page** | The screen per platform (upload, or link the Figma frame), with other screens of the same step such as error states and sheets (“Add state”, optionally only on one path), the step’s numbers, the research notes about it, ideas with a before/after result once shipped, and a discussion. |
| **Research** | Add or import notes (CSV with a `text` column). SmartDesign suggests the step from the words in the note; a person confirms. |
| **Live collaboration** | Everyone on the product sees changes as they happen (server-sent events), who else is looking at the same flow or step, comment threads with replies, resolve and @mentions, notifications, and an activity feed. |
| **Demo** | The first setup can add a “Demo lending app” with 60 days of sample numbers, screens, research and a shipped idea. |

Not in version 1, on purpose: our own SDK (the click-tracking SDK from v0.1 is still in `packages/sdk`
and its API under `/api/v1`, for later), other analytics tools (Mixpanel, Amplitude…), email
sending, single sign-on, billing.

## Run it on your computer

You need **Node.js 20 or newer** (https://nodejs.org). Nothing else: the database runs inside
Node (PGlite) and keeps its data in `apps/api/data/`.

```bash
npm install
npm start
```

It opens http://localhost:5173. The first visit asks you to create the owner account; tick “demo
product” to get sample data. Data stays between runs. To start again from nothing, stop it and
delete `apps/api/data/`.

Forgot your password? Stop `npm start`, then `npm run reset-password` lists the logins and
`npm run reset-password -- you@company.com` sets a new password.

## Import a journeys hub

If your team keeps its journeys in a “persona based app journeys” page (an `index.html` with a
`screens/` folder and `window.__hub.journeys()`), SmartDesign can read it and create every flow
with its steps, screens, error states and persona paths:

```bash
npm run import:journeys -- --source ~/Downloads/Persona_Based_App_Journeys.zip --email you@company.com --product "Our app"
```

- Keep `npm start` running in another terminal. It asks for your SmartDesign password (or set `SD_PASSWORD`).
- `--source` can be the zip or the unzipped folder. The file stays on your computer; only the flows and screens go into your SmartDesign.
- Flows that already exist are skipped; add `--replace` to delete and import them again.
- `--url` points at another SmartDesign (default http://localhost:8787).
- The first run downloads a headless Chromium (about 150 MB) to read the page.

Then add numbers to each flow from Tableau. To see one persona's numbers, import data with a
segment column (e.g. employment type) and pick the segment in “Edit paths”.

## Put it online for a team

It is one Docker container that serves the dashboard and the API. Keep `/data` on a persistent disk.

- **Render**: New → Blueprint → this repository (uses `render.yaml`; needs a paid instance for the disk).
- **Any Docker host**: `docker build -t smartdesign . && docker run -p 8787:8787 -v smartdesign-data:/data smartdesign`
- **Own Postgres instead of the built-in database**: set `DATABASE_URL`.

Serve it over HTTPS (Render does this). The login cookie is marked `Secure` in the container
(`COOKIE_SECURE=1`); set `COOKIE_SECURE=0` only for a plain-HTTP test on your own network.

## Connect Tableau

1. In Tableau: your avatar → My Account Settings → Personal Access Tokens → create one. Use an account that can see the funnel views.
2. In SmartDesign: Settings → Tableau → server URL (e.g. `https://prod-apsoutheast-a.online.tableau.com`), site (the name after `/site/` in Tableau URLs, empty for Default), token name and secret → **Test and connect**.
3. On a flow: **Add numbers** → Tableau view → pick the view → check the columns → **Import**. Next time: **Sync from Tableau**.

The view should have one row per step, day and platform (or one column per step). The token is
read-only in use: SmartDesign only signs in, lists views and downloads view data.

## Project layout

```
apps/api         Fastify API. v2 = flows, auth, Tableau, collaboration (src/v2.ts); v1 = SDK ingestion (src/server.ts)
apps/dashboard   React dashboard (Vite)
packages/sdk     Web SDK from v0.1 (not used by version 1)
```

Checks: `npm run typecheck`, `npm test`.
