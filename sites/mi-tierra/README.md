# Mi Tierra website draft

Standalone bilingual (English and Spanish) site for Mi Tierra, the Mexican
grocery, meat counter and taqueria at 1461 Central Ave, Columbus, Indiana.
Built 2026-12-27 at Jacob Kennedy's request, for the owners to review; redesigned 2026-12-28 with original illustrative food imagery and a responsive visual system. Home:
mitierra.heartofcolumbus.shop. The main build also serves it at
`/preview/mi-tierra/` (`DRAFTS` in `build.mjs`). Sources are listed at the top
of `index.html`.

## Do not use restaurantmitierra.com

Yellow Pages, Superpages and Snapchat list it as this store's website. It
belongs to an unrelated restaurant in Monroe, Washington (checked 2026-12-27).
Other Mi Tierras in Fort Wayne, Indiana and Columbus, Ohio are unrelated too.

## Confirm with the owners

- The menu and prices. The dishes shown are only the ones customers name in
  public reviews; no price was found in a source we could read, so none shows.
- Hours (every listing says 9 AM to 9 PM daily) and holiday hours.
- Tamales: pork and chicken, Saturdays (one listing says so).
- Cards accepted (several directories). SNAP/EBT is on one directory only, so
  it is not on the page.
- The year they opened: directories disagree (2005 and 2006), so it is left out.
- Whether to mention check cashing: a directory lists "Check Cashing Mi Tierra
  LLC" as another name. Left out.
- A fluent speaker should read the Spanish.
- Photos and logo. The current wordmark and generated concept photos are illustrative draft assets, not official branding or photos of Mi Tierra. Replace them with owner-approved branding and real photography.

## Going live

After they approve: remove the draft bar, the owners section, the `noindex`
meta tag and the `X-Robots-Tag` line in `netlify.toml`.


## Spanish-first cultural exchange

The owner-review draft invites English-speaking visitors to try simple Spanish
when ordering: "Just try a bit of Spanish, and we'll meet you in the middle."
A four-phrase interactive practice activity supports this, along with the
Spanish order builder and optional speech synthesis. The proposed grasshopper
mascot is an original illustration inspired by the sign photo Jacob supplied.
It is not an approved logo.

## Pickup ordering (adapted from Jill's Diner)

The checkout and counter dashboard are usable in **demo mode** at
`/dashboard.html`. Choose menu quantities, select an example pickup slot,
then submit a demo ticket. On the same browser, the staff counter receives that
ticket and can accept it, cancel it, or mark it picked up. The demo never asks
for personal details, sends an order, charges money, or contacts the business.
Local demo tickets expire after 24 hours; the cart expires after 72 hours.

The production integration is deliberately disabled both in the catalog and
in the server function. The current examples are not an approved menu; no
invented price is displayed. Before real ordering, the owner needs to approve
the menu, prices, pickup hours, lead time, payment/confirmation policy, and
the staff tablet workflow.

Activation checklist (only after approval):

1. Verify menu, prices, availability, and daily pickup hours. Update the
   server catalog in `app/pickup-core.mjs` and the bilingual menu in
   `index.html` together. Change `CATALOG_APPROVED` to true only then.
2. Create a dedicated Supabase project, or use a deliberately isolated
   database. Apply `supabase/schema.sql` and run the staff/RLS checks.
   The tables are namespaced and intentionally never use Jill's Diner tables.
3. Disable public signups. Create an owner-approved staff account and insert
   that user into `public.mi_tierra_staff`. Configure a daily 30-day retention
   task calling `public.mt_purge_orders()`.
4. In Netlify configure `MT_SUPABASE_URL`, `MT_SUPABASE_ANON_KEY` and
   `MT_SUPABASE_SERVICE_KEY` as Functions-scoped variables. The service key
   must be marked secret, must never be committed, and never goes to the browser.
5. Configure `MT_ORDERING_ENABLED=true` only when the staff is ready.
   Deploy. Check the API in both disabled and enabled modes, test with
   synthetic transactions, sign in on the restaurant's tablet, enable the
   alert sound and leave the screen on.
6. Confirm that a staff member accepts each request, phones the customer when
   clarification or cancellation is needed, and marks it picked up. The site
   does not take online payment; pay at the counter. There is no automatic
   SMS delivery. Turn off `MT_ORDERING_ENABLED` and redeploy to pause.
 
The function validates menu IDs/quantities and server prices, verifies pickup
times, checks origin, rate limits requests, and calls an atomic, idempotent
database RPC. The dashboard uses staff allowlisting and row-level security;
status transitions are validated in the database. Staff polling runs every
four seconds and the alert repeats for pending tickets. Do not use the real
mode without completing security, database and owner acceptance tests.

Local checks: `node --test tests/pickup.test.mjs` and `node build.mjs`
from `sites/mi-tierra`. The build publishes only static files in `dist`,
with functions and migrations excluded.
