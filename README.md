# Mega Academy

Study library, exam quizzes and a tutor help desk for students at remedial, high school and freshman level. Students pay once to unlock everything; free samples stay open.

- `frontend/`: static HTML, CSS and vanilla JavaScript (GitHub Pages)
- `backend/`: Node.js + Express REST API with PostgreSQL (Render)

## 1. Run locally

You need Node 20+ and PostgreSQL 13+.

```bash
createdb mega_academy
cd backend
cp .env.example .env        # set DATABASE_URL and ADMIN_TOKEN
npm install
npm run migrate             # creates the tables
npm run seed                # optional demo data
npm run dev                 # API on http://localhost:3000
```

In a second terminal:

```bash
cd frontend
python3 -m http.server 5500
```

Open http://localhost:5500 (keep `CORS_ORIGIN=http://localhost:5500`). The owner console is at `/admin.html`.

Make an admin token:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Tests write to the database, so use a throwaway one with the schema and seed applied:

```bash
DATABASE_URL=postgresql://localhost/mega_test npm test
```

## 2. Put the code on GitHub

Create an empty repository, then from the project folder:

```bash
git init -b main
git add .
git commit -m "Mega Academy"
git remote add origin https://github.com/YOUR-USER/mega-academy.git
git push -u origin main
```

## 3. Database and API on Render

1. In Render choose **New > Blueprint** and select the repository. `render.yaml` creates the web service and database.
2. Enter the prompted values:
   - `ADMIN_TOKEN`: the random token from above.
   - `CORS_ORIGIN`: `https://YOUR-USER.github.io` (no path, no trailing slash).
   - `OWNER_NAME`, `OWNER_EMAIL`: shown on the help page.
3. After the deploy, open `https://YOUR-SERVICE.onrender.com/health`. It should show `{"ok":true}`.

The tables are created on each start (safe to repeat). For demo data, run this once from your computer with the database's **External Database URL**:

```bash
cd backend
DATABASE_URL="EXTERNAL_URL?sslmode=require" npm run seed
```

Check Render's current free-plan limits before relying on it: free services sleep when idle, and free databases can expire.

## 4. Frontend on GitHub Pages

1. Repository **Settings > Pages > Source: GitHub Actions**.
2. **Settings > Secrets and variables > Actions > Variables**: add `API_BASE_URL` = your Render URL.
3. **Actions** tab: run "Deploy frontend to GitHub Pages" (it also runs on every push to `main`).

Without the workflow variable, edit `frontend/js/config.js` instead.

## 5. Contact alerts (optional)

Requests are always saved. To also be notified, add these to the Render service:

| Method | Variables |
|---|---|
| Resend | `RESEND_API_KEY`, `MAIL_FROM` (verified sender), `OWNER_EMAIL` |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `OWNER_EMAIL` |
| Discord or Slack | `CONTACT_WEBHOOK_URL` |

Some free hosting plans block SMTP ports; use Resend or a webhook if mail times out.

Also set `OWNER_TELEGRAM`, `OWNER_AVAILABILITY` and `OWNER_RESPONSE_TIME` to fill in the help page.

## 6. File uploads (optional)

Without this, paste `https` links in the console. To upload from the console, create a bucket (Cloudflare R2, AWS S3 or Supabase Storage with S3 access) with private access, then set `STORAGE_BUCKET_CONFIG` to one line of JSON:

```json
{"endpoint":"https://ACCOUNT.r2.cloudflarestorage.com","region":"auto","bucket":"mega-academy","accessKeyId":"KEY","secretAccessKey":"SECRET"}
```

For AWS S3, leave out `endpoint` and set the real region. Add a CORS rule on the bucket:

```json
[{"AllowedOrigins":["https://YOUR-USER.github.io"],"AllowedMethods":["PUT"],"AllowedHeaders":["content-type"]}]
```

## 7. Payments

Set these on the Render service:

| Variable | Example |
|---|---|
| `PRICE_ETB` | `200` |
| `TELEBIRR_ACCOUNT` | number and account name students should pay |
| `BANK_ACCOUNT` | bank, account number and account name |

1. A student opens **My account**, signs up, pays you, and enters the transaction number.
2. You open **Payments** in the owner console, check the number **and amount** in your own Telebirr or bank records, then approve or reject.
3. Approval unlocks the account permanently. Rejecting an approved payment locks it again.

Nothing is verified automatically, and you are not notified of new payments, so check the console regularly.

Mark free samples with the **Free sample** box when editing a resource or quiz.

Locking controls who the website gives links to. A paid student can still share a downloaded file or an outside link. For better protection, upload files (section 6) to a **private** bucket and leave out `publicBaseUrl`: students then get links that expire after 10 minutes. An external link cannot be protected this way.

## API

| Method and path | Purpose |
|---|---|
| `GET /api/resources?level&subject&type` | Published resources |
| `GET /api/resources/:id`, `POST /api/resources/:id/view` | Detail and view counter |
| `GET /api/quizzes`, `GET /api/quizzes/:id` | Quizzes, without answers |
| `POST /api/quizzes/:id/check` | Check one answer with explanation |
| `POST /api/quizzes/:id/attempts` | Score and save an attempt |
| `GET /api/progress` (header `X-Session-Id`) | History and weak topics |
| `POST /api/help-requests` | Contact the tutor (paid students) |
| `/api/account/*` | Register, sign in, submit a payment |
| `/api/admin/*` | Owner only: sign in, resources, uploads, quizzes, requests |

## Security and limits

- All queries are parameterized. CORS allows only `CORS_ORIGIN`, which stops other websites' pages, not scripts run directly against the API.
- Contact, login and quiz endpoints are rate limited per IP, in memory (per server instance).
- The admin token is exchanged for an 8-hour signed session. Changing `ADMIN_TOKEN` signs everyone out.
- Resource links must be `https`. Set `ALLOWED_RESOURCE_HOSTS` to restrict them to hosts you trust. The server does not check that a link works.
- Quizzes are for practice: a student can check an answer and then retake the quiz. The timer runs in the browser.
- Quiz history follows the browser, not a user account.
- You are collecting contact details, possibly from minors. Tell students what you store, delete old requests, and check your local privacy rules.
