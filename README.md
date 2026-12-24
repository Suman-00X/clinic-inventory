# Clinic Inventory

Stock and money tracking for a medical office at one location. Express + PostgreSQL API, Next.js web app, both TypeScript.

**Using the app?** See the [user guide](USER_GUIDE.md) for clinic staff. This page covers setup and hosting.

## Run it

Needs Node 20.9+ and PostgreSQL 14+.

```bash
npm install
cp server/.env.example server/.env   # then set ADMIN_PASSWORD (and Cloudinary, below)
npm run db:create
npm run dev                          # web: http://localhost:3100, API: http://localhost:4100
```

Tables are created on first start, and so is the admin from `server/.env`. After that, change passwords inside the app: editing `.env` won't change an existing admin.

**Production:** `npm run build && npm start` behind HTTPS, with `COOKIE_SECURE=true`. Production builds use the API address in `web/.env.production`; to use a local API instead, build with `API_URL=http://localhost:4100 npm run build`. Only the web app needs to be public.

**Try it with sample data** (in a separate database, because entries can't be deleted):

```bash
export DATABASE_URL=postgres://localhost:5432/clinic_inventory_demo
npm run db:create && npm run demo:seed && npm run dev
```

Sign in as `admin` / `demo-admin`, or `procurement`, `manager`, `accountant` or `viewer` / `demo-pass`.

**Tests:** `npm test` (recreates the `clinic_inventory_test_*` databases) and `npm run typecheck`.

## Deploy: Render + Netlify

1. **Render:** New → Blueprint → this repo. It reads `render.yaml` and asks for the secrets. Use the same region as the database.
2. **Netlify:** import the repo, leave the base directory empty, set the package directory to `web`, and deploy. The Render address is in two files, `web/.env.production` and `web/netlify/edge-functions/api.js`; change both, then rebuild. On Netlify, the edge function carries all `/api` calls, so they don't detour through Netlify's US functions.

## Proofs and Cloudinary

Files can be up to 4 MB, because Netlify rejects larger uploads. Photos are shrunk before upload.

Put the cloud name, API key and API secret in `server/.env` and restart. Files are stored as `authenticated`, so they have no public link: the API checks the sign-in and then passes the file on. While the keys are blank, files go to `server/uploads/`. Files saved there stay there, so add the keys before real use.

## Backups

`.github/workflows/backup.yml` runs every night at about 2 AM India time. It dumps the database, restores the dump into a temporary database to prove it works, encrypts it, and keeps it for 90 days under **GitHub → Actions → Database backup → a run → Artifacts**. GitHub emails you if it fails.

**Not included:** the bill photos and PDFs, which are in Cloudinary.

**Set up once,** in a terminal in this folder:

```bash
brew install age gh
backup/setup.sh        # creates the key, then asks for the Neon address
git add backup/public-key.txt && git commit -m "Add backup key" && git push
```

Copy `~/clinic-backup-key.txt` to a password manager and one other safe place. **Without it, no backup can be opened.** Then run the job once: Actions → Database backup → **Run workflow**.

**When you change the live database,** run `backup/setup.sh` again and paste the new address. Otherwise the old database keeps being backed up.

**Once a month,** download a backup and keep it outside GitHub.

**To restore:** create a new, empty database in Neon, download and unzip the backup, then:

```bash
brew install age libpq && export PATH="$(brew --prefix libpq)/bin:$PATH"
backup/restore.sh ~/Downloads/clinic-....sql.gz.age
```

It asks for the new database's address and refuses one that already has tables. Then change `DATABASE_URL` on Render. Everyone has to sign in again. Practise this once before you need it.

## Roles

Everyone signed in can read everything except Settings.

| | Admin | Procurement | Manager | Accountant | User |
|---|---|---|---|---|---|
| Purchases | ✓ | ✓ | | | |
| Opening stock, issue, wastage, stock count | ✓ | | ✓ | | |
| Expenses, supplier payments | ✓ | | | ✓ | |
| Add/edit materials | ✓ | ✓ | ✓ | | |
| Add/edit suppliers | ✓ | ✓ | | ✓ | |
| Export | ✓ | | ✓ | ✓ | |
| Users, categories, audit log | ✓ | | | | |

A reversal needs the same permission as the entry it changes. The list is `PERMISSIONS` in `server/src/auth.ts`.

## How it works

- **Permanent entries.** Database triggers block editing and deleting. Mistakes are fixed with numbered reversals (−) and corrections (+), such as `#12.1`.
- **Reversals count on the day they are made**, so past periods never change. The entry itself always shows its net.
- **Batches.** Each purchase or opening line creates a batch. Issues take the earliest expiry first and never take expired stock; write that off as wastage.
- **Cost.** A batch's unit cost is its net amount ÷ net quantity. A later price correction changes the value of what is left, not the cost of stock already issued.
- **Total spend** = purchases + expenses, on the bill date. Supplier payments settle dues, so they are shown separately and not added to spend.
- **Dues** = net purchases − net payments, per supplier. Paying more than is due shows as an advance.
- **Financial year** is April to March. A running period is compared with the same number of days of the previous one.
- Money is stored as whole paise.

## Speed and logs

The API logs one line per request, for example `[api] GET /api/stock 200 total=12ms db=9ms app=3ms queries=2`, with `SLOW` above 500 ms. `db` is time spent waiting for the database and `app` is everything else. At startup, `[db] round trip` shows the network delay to the database: it should be under 5 ms. If it is over 50 ms, the API and database are in different regions.
