# HOC practice site

**For the three phone rehearsal only. Invented people, pretend payments, one made up shop called Practice Kitchen.** Never connect a live key, a real database or a real domain.

- `driver.html` is the real driver page with a practice bar added at build time. The database uses the app's own migrations, so claims, returns, pay and access follow the real rules.
- `src/server.mjs` stands in for the hosted sign in service. It calls no outside service. Payments use the test simulator.
- `host.html` makes practice orders, offers them, takes returns, removes access and shows the fee record.
- `PRACTICE_LOGINS` holds salted password hashes. Passwords are never in this repo. Without it, nobody can sign in.

## The pretend cookie shop

`merchant-tablet.html?merchant=practice-cookie` is the real tablet page with a separate `cookie` login. It is a made up shop. The real Cookie Paradise record stays closed and unchanged.

- `src/cookie.mjs` runs the real quote endpoint and the real payment notice reader. Distances come from a fixed list. Shopify is simulated, and its signing secret is made at random each time the server starts.
- That login reaches only its own shop's calls and its own orders. It has no driver, host or settlement access.
- Only the sample customer, the six sample addresses and order references that start with `TEST-` are accepted. Anything else is refused before it is saved.
- The buttons under the tablet send a payment, a repeat, a second payment, a wrong amount, a late payment, one marked paid by hand, a fake signature, refunds and a cancellation.

## What it proves, and what it does not

It proves separate logins, offers reaching three open apps, one winner, reassignment, one payday and removed access. "App got it" times mean an open driver page received the offer. **It does not prove phone notifications.** The driver page only plays a sound while it is open, and the sender for locked phone notifications is not in this repo.

## Checks

Both need an empty throwaway PostgreSQL database in `PRACTICE_TEST_DB`, a new one for each run.

```
npm install && node build.mjs
node --test tests/practice.test.mjs
node tests/browser.cjs
```

## Hosting

A separate, password protected Netlify project with its own Netlify Database, approved by the owner on December 29, 2026. The address and passwords are not in this repo. It is not connected to GitHub, so a push or merge never changes it.

The upload is a self contained folder: `dist`, the generated migration, and `practice.mjs` bundled into one file. Keep `export const config` in the bundled file, because Netlify reads the routes from it. The first migration is applied, so never edit it. Add a new one instead.

Ask the owner before deleting the project and its database after the rehearsal.

## Found by the first run

The driver page said "with tip" but showed the delivery fee only. Fixed by `supabase/driver-tips.sql` and the matching page change, which this site now uses.
