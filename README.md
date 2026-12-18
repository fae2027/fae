# Arab Engineers Union – Conference Registration & QR Check-in

A complete system for one conference: import the attendee Excel file, give every attendee a secure QR pass, email bilingual invitations, print badges, and check people in at the door with phones.

| Part | Folder | Technology |
|---|---|---|
| API + admin dashboard (one web app) | `server/`, `web/` | Node.js 22, Express, React, Arabic/English with RTL |
| Mobile scanner app (iOS + Android) | `scanner/` | Expo / React Native |
| Central database | — | PostgreSQL (any cloud provider) |

All phones, laptops and the dashboard talk to the same server and database, so a check-in on one gate shows on every other gate and on the dashboard within seconds.

---

## What it does

**Attendee management (dashboard)**
- Import `.xlsx` or `.csv`. Arabic and English column headers are recognised automatically (الاسم، البريد الإلكتروني، الدولة، الجهة …).
- Preview the file, map any column to any system field, then review every row before it is saved.
- Validation: required fields (configurable), invalid emails, phone numbers that look wrong, unrecognised countries.
- Duplicates: the same email twice in the file (error), a person already in the system (skip or update), and the same name + country with a different email (warning).
- Correct data directly in the review table, press **Re-check**, then import. Rows with errors can't be imported until they're fixed or skipped.
- Country names are normalised (KSA, السعودية, Saudi → Saudi Arabia) and Arabic-Indic digits in phone numbers are converted.
- Add and edit attendees manually. Search by name (Arabic or English), email, code, phone, organisation or membership number. Filter by country, category, organisation, check-in status and invitation status.
- Export to Excel (with check-in time, gate and staff member), badges as a PDF (A6, bilingual), and a ZIP of QR images.

**QR passes and invitations**
- Each attendee gets a code (`FAE-1001` …) and a QR pass signed with a server secret (HMAC-SHA256), so passes can't be guessed or forged.
- Bilingual invitation email with the QR embedded, sent through any SMTP provider. Bulk sending runs in the background at a rate you control, and failures are recorded and can be retried.
- Editable subject and Arabic/English text with placeholders. Preview any invitation before sending.
- "Mark as invited" for passes you share another way, such as WhatsApp or print.

**Check-in**
- Mobile app for iOS and Android: full-screen camera, green/amber/red result with name, country and category, haptic feedback, torch, gate name, and a name search for people without their QR code.
- **Works through Wi-Fi drops:** if the connection is lost, scans are stored on the phone with their real time and synced automatically when the connection returns. A cached attendee list still shows the name offline.
- Duplicate detection across all devices. Four phones scanning the same pass at the same moment produce exactly one check-in; this is tested.
- A browser scanner page in the dashboard (`/checkin`) works on any laptop or phone with a camera, as a backup.
- Undo a check-in (staff and admins only).

**Monitoring and security**
- Live dashboard: registered, checked in, %, arrivals per hour, by country, by category, recent scans, duplicate and invalid scan counts. It refreshes every 5 seconds.
- Roles: **admin** (everything), **staff** (attendees, import, invitations, check-in) and **scanner** (check-in only, for door volunteers).
- Passwords hashed with bcrypt, signed session tokens, login rate limiting, security headers, and an activity log of every import, edit, deletion, export, invitation batch and manual check-in.
- Scanner accounts never receive attendee emails or phone numbers.

---

## 1. Deploy the server (once)

You need a PostgreSQL database and somewhere to run the app. Any of these work:

**Option A – Render (simplest, no server to manage)**
1. Put this folder in a private GitHub repository.
2. On render.com, create a **PostgreSQL** database and copy its *Internal Database URL*.
3. Create a **Web Service** from the repository. Render detects the `Dockerfile`.
4. Add the environment variables from `.env.example`: `NODE_ENV=production`, `DATABASE_URL`, `DATABASE_SSL=true`, `JWT_SECRET`, `QR_SECRET`, plus the SMTP settings.
5. After it deploys, open the service's **Shell** and create the first admin:
   `npm run create-admin -- you@example.org "Your Name" "a-strong-password" admin`

**Option B – Your own server (VPS) with Docker**
```bash
cp .env.example .env        # fill in the secrets and SMTP settings
docker compose up -d --build
docker compose exec app npm run create-admin -- you@example.org "Your Name" "a-strong-password" admin
```
Put HTTPS in front of it with Caddy, Nginx or Cloudflare. Phones need HTTPS for the browser scanner.

**Option C – Supabase or Neon database + any Node host (Railway, Fly.io, Azure, AWS)**
Use their PostgreSQL connection string as `DATABASE_URL` with `DATABASE_SSL=true`, and run `npm run install:all && npm run build && npm start`.

The database tables are created automatically on first start.

> **Important:** generate `JWT_SECRET` and `QR_SECRET` with `openssl rand -base64 48`. **Never change `QR_SECRET` after invitations go out**, or every QR pass becomes invalid.

### Email
Use the organisation's own mail provider so invitations come from a trusted address:
- Microsoft 365: `smtp.office365.com`, port 587, the mailbox address and password (or an app password).
- Google Workspace: `smtp.gmail.com`, port 587, an app password.
- For more than a few hundred emails, use a sending service such as Amazon SES, Brevo or Mailgun and set up SPF/DKIM for the domain, so invitations don't land in spam.

Send a test invitation to yourself first: add yourself as an attendee, open the attendee and press **Send invitation**.

---

## 2. The mobile scanner app

**Fastest way to test (no build):** install **Expo Go** from the App Store or Google Play, then on a computer:
```bash
cd scanner
npm install
npx expo start
```
Scan the QR code shown in the terminal with the phone. Sign in with the server address and a scanner account.

**Installable app for the event:** use Expo's free cloud build service (EAS), so you don't need Xcode or Android Studio:
```bash
npm install -g eas-cli
cd scanner
eas login
eas build -p android --profile preview      # gives a download link to an .apk you can install on any Android phone
eas build -p ios --profile production       # needs an Apple Developer account (99 USD/year); distribute with TestFlight
```
Optional: put your server address in `scanner/app.json` → `expo.extra.defaultServerUrl` so volunteers only type their email and password.

No time for app builds? Every volunteer can open `https://your-server/checkin` in the phone browser and use the built-in scanner.

---

## 3. Before the event

1. **Settings:** event name (Arabic/English), dates, venue, contact email, invitation text and required fields.
2. **Import:** upload the Excel file, check the mapping, fix the highlighted rows, import.
3. **Invitations:** send a test to yourself, then **Send to all not yet invited**. Retry failures, and fix attendees with no email or a wrong one.
4. **Badges:** Attendees → filter if needed → **Badges PDF** (A6, one per page).
5. **Users:** create one **scanner** account per door volunteer (or per gate) and a **staff** account for the help desk.
6. **Rehearse:** scan a few test passes from two phones, turn Wi-Fi off on one, scan, turn it on, and watch the scan sync to the dashboard. Then delete the test attendees.

## On the day
- Each phone: sign in, type the gate name (e.g. "Main gate"), scan.
  **Green** = welcome. **Amber** = already checked in (shows when and where). **Red** = not a valid pass.
- No QR code? Tap **Search by name** and check the person in manually.
- Help desk: the dashboard shows live numbers. Use the Attendees page to fix details, resend an invitation or print a badge.
- After the event: **Export Excel** gives the full attendance report.

---

## Development

```bash
# PostgreSQL running locally with a database "fae" (user fae / password fae)
cd server && npm install && npm run create-admin -- admin@test.org "Admin" "AdminPass123" admin && npm run dev
cd web && npm install && npm run dev            # http://localhost:5173 (proxies /api to :8080)
cd server && npm test                           # API tests against the "fae_test" database
node server/scripts/make-sample.js sample.xlsx  # sample file with deliberate errors for trying the import
```

### API overview
| Method | Path | Role |
|---|---|---|
| POST | `/api/auth/login` | — |
| GET/POST | `/api/attendees`, GET/PUT/DELETE `/api/attendees/:id` | staff (delete: admin) |
| GET | `/api/attendees/export.xlsx`, `/api/attendees/:id/qr.png` · POST `/api/attendees/badges.pdf`, `/api/qr-codes.zip` | staff |
| POST | `/api/import/parse` → `/api/import/validate` → `/api/import/commit` | staff |
| POST | `/api/invitations/send`, `/api/invitations/mark-sent` · GET `/api/invitations/status`, `/api/invitations/preview/:id` | staff |
| POST | `/api/checkin` (QR), `/api/checkin/manual` · GET `/api/checkin/recent`, `/api/checkin/roster` | scanner |
| POST | `/api/checkin/:id/undo` | staff |
| GET | `/api/stats` | any signed-in user |
| GET/POST/PUT | `/api/users`, PUT `/api/settings`, GET `/api/audit` | admin |

### QR format
`FAE1.<code>.<signature>`, where the signature is the first 22 characters of base64url(HMAC-SHA256(QR_SECRET, "FAE1.<code>")). The QR holds no personal data.

## Dashboard on GitHub Pages

The dashboard can also be served from GitHub Pages (`https://<owner>.github.io/<repo>/`).
`.github/workflows/pages.yml` builds `web/` with:

- `VITE_API_URL`: the API server address (repository variable `API_URL`, default: the Prisma Compute production address)
- `VITE_BASE`: `/<repo>/`
- `VITE_HASH_ROUTER=true`: Pages cannot serve deep links, so pages use `#/` URLs

The API server must allow the Pages origin: set `CORS_ORIGINS=https://<owner>.github.io` on the server.
