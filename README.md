# Clinic Inventory

Inventory and purchase tracking for a medical office at one location. Express + PostgreSQL API, Next.js web app, both TypeScript.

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

Sign in as `admin` / `demo-admin`, or `purchaser`, `user`, `manager` or `viewer` / `demo-pass`.

**Tests:** `npm test` (recreates the `clinic_inventory_test_*` databases) and `npm run typecheck`.

## Deploy: Render + Netlify

1. **Render:** New → Blueprint → this repo. It reads `render.yaml` and asks for the secrets. Use the same region as the database.
2. **Netlify:** import the repo, leave the base directory empty, set the package directory to `web`, and deploy. The Render address is in three files, `web/.env.production`, `web/netlify/edge-functions/api.js` and `web/netlify/functions/keep-awake.mjs`; change all three, then rebuild. On Netlify, the edge function carries all `/api` calls, so they don't detour through Netlify's US functions.

   Render's free plan sleeps after 15 minutes without a request, so the scheduled function `keep-awake` calls `/api/health` every 5 minutes. It runs only on the published deploy; its log is in Netlify under Functions. Awake all month uses up to 744 of Render's 750 free hours, so don't run a second free service in the same Render workspace: past 750, Render stops them all until the next month.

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

## Permissions

The admin ticks what each user may do in **Settings → Users**. Everyone signed in can read the dashboard, stock, transactions and bills.

| Permission | Allows |
|---|---|
| `purchase` | Add expenses, see the Products and Suppliers tabs, and add categories, products and suppliers |
| `use` | Take products out, with new reasons |
| `lists` | Edit or delete categories, products and suppliers |
| `alerts` | Price changes and corrections, with a personal unread count |
| `export` | CSV files |

An admin is marked as one when added (`users.is_admin`), always has all five, and alone can mark bills as paid back, correct other people's transactions, manage users, reasons and the organisation name, and see the audit log. `roleOf()` in `server/src/auth.ts` names every combination: Read only, Purchaser, Staff, Storekeeper, Manager, Admin\* (all five, not an admin), Admin. Otherwise only the person who added a transaction can correct it, and they still need that permission.

## How it works

- **Two kinds of transaction** (`entries` in the code). `purchase` adds products, or an expense in a category not kept in the inventory; `use` takes products out for a reason. Inventory = added − taken out.
- **Permanent.** Database triggers block editing and deleting. The only change is a numbered sub-entry, such as `#12.1`: a correction holding the signed difference (`-5` or `5`).
- **Sub-entries count on the day they are made**, so past periods never change. The entry itself always shows its net.
- **Taking a product out never counts as money.** Its cost is stored with the entry, but not shown or added to any total.
- **Lots.** Each product line of a bill creates a lot with its own expiry date. The earliest expiry goes first. A reason with `allow_expired` off (only "Used" by default) never takes expired stock.
- **Loaded once.** Pages keep what they have loaded (TanStack Query, in `web/lib/api.ts`), so going back to a page or tab makes no API call. Saving anything loads it again. `GET /changes`, asked once a minute and when the browser tab is opened again, tells a page that someone else saved something. It reads the audit log, so **every new kind of save must write to the audit log**.
- **Bills.** Lines saved together are one bill, owed to the person who added it. Each bill is paid back on its own (`POST /bills/:id/paid`). Only the paid columns can change, and every change is in the audit log.
- **Filters.** Each list returns `facets`: for every dropdown, the values found in rows that match all the other filters.
- **Normalized.** An entry points to its product, and the product to its category. Stock, net amounts and `adj_count` are stored totals kept by the app in the same database transaction. Indexes are in `006`.
- **Price history** is net amount ÷ net quantity per purchase. A price alert is any purchase whose price per unit differs from the one before. Alerts are computed, not stored; `users.alerts_seen_at` decides what is unread.
- **Financial year** is April to March. A running period is compared with the same number of days of the previous one.
- Money is stored as whole paise.

### Upgrading from the first version

Migrations run when the API starts. `005` reduces the permissions to five and turns old expense texts into products of their category, `006` removes repeated columns and adds indexes, and `007` adds the organisation name (`hospital_name`). `004` merges the original 17 categories into 6 and leaves any you added alone. `002` turns expenses into paid bills, issue, wastage and count shortages into "use" entries, and supplier payments into paid marks on that supplier's oldest bills; every supplier's due stays the same. `003` turns roles into ticks. Take a backup first: there is no way back except restoring it.

## Speed and logs

The API logs one line per request, for example `[api] GET /api/stock 200 total=12ms db=9ms app=3ms queries=2`, with `SLOW` above 500 ms. `db` is time spent waiting for the database and `app` is everything else. At startup, `[db] round trip` shows the network delay to the database: it should be under 5 ms. If it is over 50 ms, the API and database are in different regions.
