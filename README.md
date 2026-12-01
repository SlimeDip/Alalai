# Alalai

### A clearer next step after the storm.

Alalai is a disaster-assistance workspace for Filipino residents. It brings
damage assessment, relief-program discovery, and application preparation
together in one guided flow.

## From report to next step

### Tell your story
Describe the damage in English or Filipino, or use the guided checklist.

### Understand the situation
Review an AI-assisted assessment or a manual assessment, including severity,
estimated costs in PHP, and practical safety guidance.

### Explore possible aid
Browse programs, compare requirements, and follow links to official sources.

### Prepare an application
Use assessment details to fill out an editable intake form. Save it to an
account or print it for your next conversation with local responders.

## What Alalai brings together

- **AI and manual assessment:** Gemini-powered damage analysis is available when
  configured; the guided checklist works without an AI key.
- **Aid catalog:** Program details and source links are maintained in
  `backend/data/subsidies.json`.
- **Resident accounts and guest access:** Sign in to manage saved records, or
  explore the workflow as a guest.
- **Application workspace:** Review, edit, save, and print an intake form.
- **Aid ledger:** Keep a record of assistance received, including cash and
  in-kind support.
- **Bilingual, responsive UI:** English and Filipino translations, mobile-ready
  layouts, and print styles.

Alalai is not a government agency. Assessments are advisory; they do not
establish official eligibility, guarantee benefits, or submit applications.
Always verify current program details with the linked official source.

## The toolkit

| Layer | Technology |
| --- | --- |
| Web app | React, Vite |
| API | Node.js, Express |
| Persistence | SQLite |
| AI assessment | Google Gemini |

## Run it locally

### Requirements

- Node.js 22.22.0 (pinned in `.node-version`) and npm
- A modern browser
- A Gemini API key for AI-assisted assessments

### Install dependencies

From the project root:

```bash
npm run install:all
```

### Configure Gemini

Create `backend/.env`:

```env
PORT=5000
GEMINI_API_KEY=your_gemini_api_key
```

Get an API key from [Google AI Studio](https://aistudio.google.com/). Never
commit `.env` files or API keys. Without a Gemini key, AI assessment is
unavailable; the manual checklist remains usable.

### Start the app

Run each command in its own terminal from the project root:

```bash
npm run backend
```

```bash
npm run frontend
```

Open **[http://localhost:3000](http://localhost:3000)**. Vite proxies `/api`
requests to the backend at `http://localhost:5000`. Check
[`http://localhost:5000/api/health`](http://localhost:5000/api/health) for
backend status.

| Command | What it does |
| --- | --- |
| `npm start` | Start the backend |
| `npm run backend` | Start the backend with file watching |
| `npm run frontend` | Start the Vite development server |
| `npm run build:frontend` | Build the frontend into `frontend/dist` |
| `npm --prefix backend test` | Run backend tests |

## Deploy on Render

The root [`render.yaml`](render.yaml) is a Render Blueprint for a single Node
web service. It builds the React app, serves the built frontend and API from
the same origin, and checks `/api/health`.

1. Push the repository to GitHub.
2. In Render, choose **New → Blueprint**, connect the repository, and apply the
   `render.yaml` configuration.
3. Add your Gemini API key when Render prompts for `GEMINI_API_KEY`.
4. Wait for the deploy, then open the service's `onrender.com` URL.

The Blueprint uses a paid Starter web service and a 1 GB persistent disk mounted
at `/var/data`. SQLite is configured at `/var/data/disaster_relief.db` so records
survive deploys and restarts. Render's free web services use ephemeral storage;
without a persistent disk, local SQLite data can be lost. Keep a separate backup
of important production data.

## Keep the catalog trustworthy

The backend synchronizes seed-managed catalog entries from
[`backend/data/subsidies.json`](backend/data/subsidies.json). Before editing the
catalog, follow [`backend/data/README.md`](backend/data/README.md): verify each
program against an official source, record its source URL and verification
date, and never describe an estimate as a guaranteed benefit.

## Under the hood

```text
frontend/  React interface, components, styles, and client utilities
backend/   Express API, SQLite schema, routes, and services
```

In development, Vite serves the frontend and proxies `/api` to Express. In
production, Express serves `frontend/dist` and the API from the same origin.
The API currently serves authentication, assessment, subsidy, application,
and aid-ledger routes. When deploying behind another reverse proxy, set
`TRUST_PROXY` to the appropriate hop count.
