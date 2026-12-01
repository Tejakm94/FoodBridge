# FoodBridge demo

FoodBridge is a static, read-only product demo for coordinating surplus food donations with requests from NGOs, ashramas, orphanages and other community organisations in Karnataka.

## Demo behavior

- Choose a donor, receiver or admin preview from the landing page. No sign-in or account is created.
- Sample organisations, quantities, requests and delivery events are bundled with the app and are fictional examples.
- All previews are read-only. You cannot publish a real listing, submit a request, verify an organisation or update a delivery.
- The app does not send or save user-entered information. Refreshing or opening the app on another device returns to the landing page and sample data.
- The admin preview is for presentation only. It is not private, authenticated or suitable for real donor/receiver records.
- The map and delivery history use illustrative coordinates and events; there is no live GPS tracking.

## Deploy to Vercel

1. Import `Tejakm94/FoodBridge` in Vercel.
2. Use the Vite framework preset. The build command is `npm run build`; the output directory is `dist`.
3. No environment variables, database, account provider or storage service are required.

The app is a static Vite site. `vercel.json` routes browser paths to `index.html` and sets basic browser security headers.

## Local preview

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

## Sample partner names

Names shown in the demo are outreach examples only. They are not verified FoodBridge partners, do not represent confirmed requests, and the quantities and delivery records are fictional. Verify organisation details and obtain written consent before using partner information in a real service.

## If FoodBridge becomes a live service

A public service needs a secure backend for authentication, persistent records, private admin access, photo uploads, transactional matching and delivery audit history. This demo intentionally does not provide those features. Do not collect or rely on real donor, receiver, beneficiary or delivery information through it.
