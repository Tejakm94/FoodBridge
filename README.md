# FoodBridge

FoodBridge connects surplus food from hotels, restaurants, caterers and event venues with verified NGOs, ashramas, orphanages and community kitchens. Donors list food, receivers post needs, donors match a listing to an outstanding request, and both sides can follow a delivery handoff. Admin review and network reporting are available only to accounts granted the admin role in Postgres.

## Application architecture

- **Vercel:** hosts the Vite frontend and serverless API routes in `api/`.
- **Postgres:** stores accounts, organisations, food, requests, allocations and delivery events. Provision it from a Vercel Marketplace integration such as Neon; Vercel connects the resource and injects its database URL into the project.
- **Vercel Blob:** stores donor food photos. Photos use public Blob URLs; do not upload beneficiary or other sensitive personal information.
- **Sessions:** API routes issue a seven-day signed, HttpOnly, Secure, SameSite cookie. Passwords are bcrypt hashed. The session signing secret is a Vercel environment variable.

The Marketplace database is a third-party storage service managed through Vercel; Vercel Functions and static hosting alone do not provide persistent relational records. See [Vercel Marketplace Storage](https://vercel.com/docs/marketplace-storage) and [Vercel Blob client uploads](https://vercel.com/docs/vercel-blob/client-upload).

## Deploy to Vercel

1. Import `Tejakm94/FoodBridge` into Vercel as a Vite project.
2. In **Storage**, create and connect a Postgres database from a Marketplace provider. Ensure the project receives `POSTGRES_URL` (the backend also accepts `DATABASE_URL` or `POSTGRES_PRISMA_URL`).
3. Create and connect a Vercel Blob store with public access for food photos. Vercel injects `BLOB_READ_WRITE_TOKEN`.
4. Add `FOODBRIDGE_SESSION_SECRET` in the Vercel project settings. Generate a strong value with:

   ```bash
   openssl rand -base64 48
   ```

   Never add this value to a `VITE_` variable or commit it to Git.

5. In the connected database provider's SQL console, run [`database/migrations/001_foodbridge.sql`](database/migrations/001_foodbridge.sql).
6. Deploy. The build command is `npm run build`; output directory is `dist`. No separate server is needed: Vercel deploys the files under `api/` as serverless functions.
7. Register one donor or receiver account for the owner. After verifying the account, grant the first admin role in the SQL console (replace the email):

   ```sql
   update profiles
   set role = 'admin', organization_id = null
   where user_id = (select id from users where email = lower('owner@example.org'));

   update organizations
   set organization_type = 'admin', verification_status = 'approved'
   where owner_user_id = (select id from users where email = lower('owner@example.org'));
   ```

   Sign out and back in to load the admin workspace. Public registration accepts only donor and receiver roles; it cannot grant admin.

## Local development

Requires Node.js 20 or newer. Create a `.env.local` file using the values from your connected database and Blob store, plus a local session secret:

```text
POSTGRES_URL=postgresql://...
BLOB_READ_WRITE_TOKEN=...
FOODBRIDGE_SESSION_SECRET=replace-with-a-long-random-secret
```

Then run:

```bash
npm install
npm run dev
```

The production API uses Vercel Functions. For local API development, use the Vercel CLI (`vercel dev`) after linking the project and pulling environment variables (`vercel env pull .env.local`).

## User and admin flows

- Public registration creates donor accounts (hotel, restaurant, convention hall, caterer, corporate cafeteria, individual or other) and receiver accounts (NGO, ashram, orphanage, old-age home, community kitchen, shelter or other). New organisations start pending admin review.
- Verified donors can publish food details, quantity, unit, food type, photo and safe collection deadline.
- Verified receivers can publish requests with needed quantity, unit, food preference and deadline.
- Donors see approved receiver requests. Matching is transactional: it reserves a request only when the listing covers the full outstanding need in the same unit and compatible food type; surplus remains available.
- Donors record collection and transit. The receiver confirms receipt. Each update is timestamped. Browser location can be shared as an optional snapshot during updates; this is not continuous courier GPS.
- Admins can verify organisations and view network activity, listings, requests, and receiver-confirmed quantities. Authorization is checked by API routes on every request.

## Operational notes

This is a functional starting point, not a substitute for organisation due diligence or food safety operations. Email verification, password recovery, email notifications, rate limiting, privacy/terms pages, backups/monitoring, and a courier app for live GPS are not implemented yet. Add those and complete a security review before advertising the service publicly. Seed real Karnataka partners only after verifying their current details, capacity, and consent; the application does not claim any example organisation is a partner.
