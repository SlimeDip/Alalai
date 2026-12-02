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
| Account data | Cloud Firestore and Firebase Storage |
| Account identity mapping | SQLite |
| Authentication | Firebase Authentication |
| AI assessment | Google Gemini |

## Run it locally

### Requirements

- Node.js 22.22.0 (pinned in `.node-version`) and npm
- A modern browser
- A Gemini API key for AI-assisted assessments
- A Firebase project with Email/Password, Google, and Anonymous sign-in enabled,
  Cloud Firestore, and Firebase Storage

### Install dependencies

From the project root:

```bash
npm run install:all
```

### Configure Firebase

Register a web app in Firebase. Enable **Authentication → Sign-in method →
Email/Password**, **Google**, and **Anonymous**. Create the default Cloud
Firestore database and enable the default Storage bucket in the Firebase
console. Put the web app settings, backend settings, and Gemini key in the
repository-root `.env`: copy
[`.env.example`](.env.example) to `.env` and replace its placeholders.

```env
PORT=5000
FIREBASE_PROJECT_ID=your-project-id
FIREBASE_STORAGE_BUCKET=your-project-id.firebasestorage.app
GOOGLE_APPLICATION_CREDENTIALS=C:\path\to\firebase-service-account.json
GEMINI_API_KEY=your-gemini-api-key

VITE_FIREBASE_API_KEY=your-firebase-web-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project-id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project-id
VITE_FIREBASE_APP_ID=your-firebase-web-app-id
```

Vite reads the `VITE_FIREBASE_*` values from the same root `.env`; the backend
uses `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, and the Firebase Admin
service-account file.
`GOOGLE_APPLICATION_CREDENTIALS` accepts an absolute path or a path relative
to the repository root. Store the service-account file outside the repository,
keep it private, and never commit `.env` files. The Firebase web config is
public client configuration; it is not a substitute for backend token
verification.

Firebase manages passwords and sign-in sessions. The API still verifies each
Firebase ID token and enforces account ownership for private records. Legacy
accounts are linked to Firebase on first sign-in only after Firebase confirms
the email address; signing up with an existing email sends a verification
message before the account can be linked.

Guest sessions use Firebase Anonymous Authentication. Recovery cases, profiles,
applications, aid ledger entries, and assessment drafts are saved to Cloud
Firestore under the verified Firebase UID. Assessment photos and draft photos
are stored privately in Firebase Storage and served through authenticated API
routes. Signing in with a Google or email account transfers the guest's saved
records after verifying both sessions.

The backend service account needs the **Cloud Datastore User**
(`roles/datastore.user`) role on the Firebase project to read and write Cloud
Firestore, plus permission to write Firebase Storage objects. Browser clients
do not access either database directly;
keep the Admin credential private. Since the backend uses the Admin SDK,
Firestore and Storage Security Rules can deny direct client access:

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

```text
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}
```

SQLite is retained only for Firebase-to-application account identity mapping
and private document metadata. Existing SQLite recovery cases, applications,
and aid entries are not automatically copied; new account data is stored in
Firebase.

### Configure Gemini

Set `GEMINI_API_KEY` in the root `.env` to enable AI-assisted assessments. Get
the key from [Google AI Studio](https://aistudio.google.com/). Never commit
`.env` files or API keys. Without a Gemini key, AI assessment is unavailable;
the manual checklist remains usable.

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
3. Add the Gemini API key, Firebase project ID, Storage bucket name, and the
   complete Firebase Admin service-account JSON as `FIREBASE_SERVICE_ACCOUNT`
   when Render prompts for those values. Add the Firebase web app settings for
   the static site's `VITE_FIREBASE_*` variables.
4. Add the deployed frontend hostname to Firebase Authentication's authorized
   domains.
5. Wait for the deploy, then open the service's `onrender.com` URL.

The Blueprint uses a paid Starter web service and a 1 GB persistent disk mounted
at `/var/data` for SQLite account identity mapping and private document metadata.
User recovery data and photos are stored in Firebase. Render's free web services
use ephemeral storage, so keep the configured persistent disk if local identity
and document metadata must survive deploys and restarts.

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
The API serves authentication, assessment, subsidy, application, aid-ledger,
and assessment-draft routes. When deploying behind another reverse proxy, set
`TRUST_PROXY` to the appropriate hop count.
