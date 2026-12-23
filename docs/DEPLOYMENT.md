# Deployment guide (Phase 11)

TrackMate runs as **one Render web service** (Express serves the API and the built client, decision Q1) with **MongoDB Atlas**, **Google Gemini** (paid tier) and an **SMTP email provider**. The blueprint is [`render.yaml`](../render.yaml); nothing deploys automatically (`autoDeploy: false`).

> Status: everything up to the first real deploy is prepared and tested locally in production mode. The accounts below must be created by the owner first (see "Before the first deploy").

## 1. Accounts to create (owner)

| Service | What for | Plan / notes |
|---|---|---|
| **Render** | hosts the app | **Starter** web service (does not sleep; the free plan spins down after idle and the first request then waits for a cold start). Region **Singapore** (closest to Sydney). |
| **MongoDB Atlas** | database | A **separate project** for production (not the development cluster). Cluster in **AWS ap-southeast-1 (Singapore)**, the same region as Render. M0 (free) works to start; M10+ adds backups. |
| **Google AI Studio / Cloud** | Gemini API | A **paid-tier** key (billing enabled): on the free tier Google may use prompts to improve its products (decision Q6, blocker B2). |
| **Email provider** (blocker B1) | password-reset email | Any provider with SMTP: e.g. Resend, Postmark, Brevo, Amazon SES. Needs a domain you control for SPF/DKIM (sender verification). |
| Domain (optional) | a custom URL | Otherwise `https://<service>.onrender.com`. |

## 2. Production settings

| Variable | Value | Secret |
|---|---|---|
| `NODE_ENV` | `production` | |
| `APP_ORIGIN` | the public URL, e.g. `https://trackmate.onrender.com` (no trailing slash). CSRF checks compare against it; reset and invite links use it. | |
| `MONGODB_URI` | Atlas connection string for a **least-privilege** user (readWrite on the app database only) | ✔ |
| `TRUST_PROXY` | `1` (Render is one proxy hop) | |
| `AI_PROVIDER` | `gemini` | |
| `GEMINI_API_KEY` | paid-tier key | ✔ |
| `GEMINI_MODEL`, `GEMINI_MODEL_LIGHT` | `gemini-3.5-flash-lite` (Flash once benchmarked, B3) | |
| `AI_QUOTA_GENERATIONS`, `AI_QUOTA_REQUESTS` | `10`, `60` per user per 24 h | |
| `MAIL_TRANSPORT` | `smtp` (or `disabled` until email is set up: "Forgot password" then says it isn't available; `console` is refused in production) | |
| `SMTP_HOST`, `SMTP_PORT` | from the provider; `587` (STARTTLS) or `465` (TLS) | host ✔ |
| `SMTP_USER`, `SMTP_PASS` | SMTP credentials / API key | ✔ |
| `MAIL_FROM` | e.g. `TrackMate <no-reply@your-domain>` (a verified sender) | ✔ |
| `LOG_LEVEL` | `info` | |
| `MONGOMS_DISABLE_POSTINSTALL` | `1` (builds skip a test-only MongoDB download) | |

The server validates all of this at boot and refuses to start with a clear message if something required is missing. It never prints secret values. Secrets live only in Render's dashboard (`sync: false` in the blueprint), never in git or in the client bundle.

**What production enforces by itself:** `__Host-` session cookie with `Secure; HttpOnly; SameSite=Lax`; HTTPS (Render terminates TLS) with HSTS; CSP and other headers (helmet); CSRF origin check; rate limits per real client IP; gzip/brotli compression; immutable caching for hashed assets; request logs with tokens masked; JSON logs to stdout (Render's log stream).

## 3. Before the first deploy

1. **Atlas:** create the production project and cluster (ap-southeast-1), a database user with `readWrite` on the `trackmate` database only, and network access for Render's **outbound IP addresses** (listed on the service's Connect tab; avoid `0.0.0.0/0`).
2. **Gemini:** create a key in a billing-enabled project; set a monthly budget alert.
3. **Email:** verify the sending domain (SPF + DKIM records), create SMTP credentials.
4. **Render:** New → Blueprint → this repository → it reads `render.yaml`; enter the secret values when asked. Set `APP_ORIGIN` to the service URL Render shows (or the custom domain once connected).

## 4. First deploy and smoke test

1. Start the deploy from the Render dashboard (Manual Deploy). The build runs `npm ci --include=dev && npm run build`; the start command is `npm start` (`node server/dist/server.js`).
2. Render waits for `GET /api/health/ready` to return 200 (database reachable, replica set confirmed) before switching traffic.
3. Check `https://<app>/api/health/ready` → `"status":"ready"`, `"ai":{"provider":"gemini","configured":true}`.
4. Run the §20 acceptance flow against production (registers two throwaway accounts):
   ```
   E2E_BASE_URL=https://<app> npx playwright test --project=desktop --project=mobile
   ```
   The simulated-outage and sent-mail tests are skipped against external URLs; check password reset by hand once (Forgot password → the email arrives → the link works once).
5. Delete the smoke-test accounts afterwards (or keep one as a monitor account).

## 5. Operating

* **Logs:** Render dashboard → Logs (JSON, one line per request, `requestId` matches the `requestId` users see in error messages).
* **Rollback:** Render → Events → pick the previous deploy → Rollback. Database changes in this codebase are additive, so a rollback doesn't need a data migration.
* **Error monitoring:** decision pending (see PROJECT_STATUS): Render logs and health checks only, or an error tracker such as Sentry (needs an account; adds a dependency).
* **Costs to expect:** Render Starter web service; Atlas M0 free or M10 paid; Gemini pay-as-you-go within the per-user daily limits; email provider free tier for low volumes.

## 6. Verified locally (production mode)

The compiled server (`NODE_ENV=production`, in-memory replica set, fake AI, `MAIL_TRANSPORT=disabled`, `TRUST_PROXY=0`) served the built client with the production headers and cookie, compressed responses (brotli), and passed the §20 flow on desktop and phone (`E2E_BASE_URL=http://localhost:5050`).
