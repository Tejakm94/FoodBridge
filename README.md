# FoodBridge

FoodBridge coordinates surplus-food donations from hotels, restaurants, convention halls, caterers and individuals with food needs from verified NGOs, ashramas, orphanages, old-age homes and community kitchens in Karnataka.

This repository contains the Vercel-hosted React app and a Supabase backend schema. It supports separate donor and receiver accounts, admin-only organisation review and reporting, quantity-aware allocation, food photo storage, and a delivery event timeline with optional user-consented location snapshots on an OpenStreetMap map.

## Product flows

- Donors and receivers register their organisation, contact and address. Sign-in uses Supabase Auth. User self-registration cannot create an admin account.
- New organisations start in `pending` review. A FoodBridge administrator reviews identity and service information before the organisation can make or fulfil public matches.
- Donors publish food, quantity, food type, photo and a safe collection deadline. Photos upload to a private Supabase Storage bucket.
- Receivers post a quantity, unit, food preference and required-by time.
- Donors see remaining receiver needs. An allocation is rejected unless the donation covers the request's full outstanding quantity in the same unit. Extra food is split into a second available listing.
- The donor records collection and transit. The receiver confirms receipt. Each status event receives a server timestamp. The browser can optionally share one GPS location snapshot with an update; continuous courier tracking is not implemented.
- Admins can review organisations and see network-wide donations, needs and receiver-confirmed fulfilment. Admin authorization is enforced in Postgres row-level security and RPC functions, not by hiding a browser link.

## Deploy the web app to Vercel

1. Create a Supabase project and keep its service-role key private.
2. Apply `supabase/migrations/202612010001_foodbridge.sql` in the Supabase SQL editor.
3. In Vercel, import `Tejakm94/FoodBridge` and set the framework preset to **Vite**. The included `vercel.json` rewrites client-side routes to `index.html`.
4. Add these Vercel environment variables for Production, Preview and Development:

   ```text
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```

   The Supabase publishable/anon key is intended for browser use with RLS enabled. Never expose a service-role key in a `VITE_` variable.

5. In Supabase Auth settings, set the site URL to your Vercel production domain and add the production and preview domains to allowed redirect URLs. Enable email confirmation and configure an email provider before opening registration publicly.
6. Register the first administrator as a normal account. In the Supabase SQL editor, set that user's role after verifying the account:

   ```sql
   update public.profiles set role = 'admin' where user_id = 'AUTH_USER_UUID';
   update public.organizations set organization_type = 'admin' where owner_id = 'AUTH_USER_UUID';
   ```

7. Redeploy Vercel after adding environment variables. Confirm that an ordinary donor cannot access admin data, unapproved organisations cannot match, and received quantities change only after receiver confirmation.

## Local development

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local
# Set the Supabase URL and publishable key in .env.local
npm run dev
```

The synthetic UI preview is available at `/?demo=1`. It uses illustrative Karnataka organisation names and synthetic quantities. It is read-only and has no real accounts, requests, delivery records or GPS. Do not confuse it with active FoodBridge partners or real demand.

## Karnataka onboarding examples

The demo references Akshaya Aahara Foundation (Mysuru), Sri Ramakrishna Ashrama (Mysuru), Avadhoota Datta Peetham / SGS Ashram (Mysuru), Sri Sai Spiritual Centre Trust (Bengaluru), Angels Orphanage (Bengaluru), and Mahalakshmi Old Age Home (Bengaluru). These are outreach candidates only. They are not verified FoodBridge partners, have not confirmed participation, and their demo requests are fictional. Contact each organisation, verify current details and food-handling capacity, and obtain written consent before publishing a live listing.

## Before operating publicly

The app provides account authentication, database persistence, storage, role-based row policies, an allocation transaction and receipt-confirmed status events. Production operation still needs organisation due diligence, safe food handling procedures, trained delivery partners, incident response, monitoring/backups, privacy terms and qualified regulatory/legal review. The map shows shared handoff coordinates and event snapshots, not a continuous delivery vehicle trace. Add a courier app and retention/consent controls before advertising Zomato-style live tracking.

OpenStreetMap tile service attribution is shown in the map. Review the provider's usage policy and select a suitable tile provider before scaling traffic.
