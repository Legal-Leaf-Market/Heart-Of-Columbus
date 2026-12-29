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

- The menu and prices. The catalog is transcribed from supplied Yelp menu photos. The spiral-bound
  pages have different prices from the older-looking white menu; photo dates
  and current prices remain unverified. Owners must confirm it.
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
in the server function. The transcribed catalog is not an approved current menu. Reference prices
are from the colorful spiral-bound Yelp photos and are prominently labeled. Before real ordering, the owner needs to approve
the menu, prices, pickup hours, lead time, payment/confirmation policy, and
the staff tablet workflow.

Activation checklist (only after approval):

1. Verify menu, prices, availability, and daily pickup hours. Update the shared catalog in `app/menu-data.mjs` (both customer UI and server
   use this source). Change `CATALOG_APPROVED` to true only then.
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
 
The function validates menu IDs/quantities, day restrictions and server prices, verifies pickup
times, checks origin, rate limits requests, and calls an atomic, idempotent
database RPC. The dashboard uses staff allowlisting and row-level security;
status transitions are validated in the database. Staff polling runs every
four seconds and the alert repeats for pending tickets. Do not use the real
mode without completing security, database and owner acceptance tests.

Local checks: `node --test tests/pickup.test.mjs` and `node build.mjs`
from `sites/mi-tierra`. The build publishes only static files in `dist`,
with functions and migrations excluded.

## Menu source notes

The user supplied six photos from Yelp on 2026-12-28. The colorful spiral-bound pages are the source for reference prices (not confirmed current); the white laminated pages show conflicting lower prices. The spiral menu lists some ambiguous or general fillings and seasonal items; staff must confirm availability, variants, and prices. Weekends are Friday through Sunday; chiles rellenos are listed Thursday and Friday. Alcohol is not included in pickup checkout. No real ordering has been enabled.

## Public reviews and wedding catering

Review summaries link to Yelp (via the exact listing referenced by Roadtrippers), Loc8NearMe, and Facebook reviews surfaced by Restaurant Guru. Google Maps uses an address-qualified search link. No platform rating is represented as live and no review is presented as a verbatim endorsement.

The separate `/wedding-catering/` landing page is a proposal for Mi Tierra and Crossroads Wedding and Event Co., not a confirmed catering operation or partnership. The inquiry builder is gated for real delivery; until enabled it creates a local copyable message with an email-client fallback. Confirm capacity, pricing, service area, venue requirements, terms and partner approval before converting it to a booking flow.

## Wedding catering delivery
The catering form uses Netlify Forms as durable intake and the provider's verified form-submission event to mirror the inquiry to the private staff tablet. The event validates fields and uses an idempotent unique request ID. The dashboard has a separate catering lane and marks contacted/closed with staff authorization. Pickup approval is independent of the catering gate.

Activation checklist:
1. Confirm dedicated Mi Tierra database and staff account; apply `supabase/schema.sql`, `supabase/catering.sql`, then `supabase/security-hardening.sql`, `supabase/staff-allowlist.sql`, and `supabase/staff-deny.sql`, allowlist the staff user(s).
2. Configure the existing server-only Supabase credentials in Netlify (production Functions scope). Never commit secret keys.
3. Enable Netlify form detection; deploy; verify that `wedding-catering` is registered. Add a verified-submission email notification for **jake@heartofcolumbus.shop**. Netlify may require that address to be an active team member; do not widen team access without approval.
4. Once the email and staff routes are configured, set `MT_CATERING_EMAIL_READY=true` and `MT_CATERING_ENABLED=true` (production only), redeploy, and test a synthetic inquiry to both the private tablet and Jake’s inbox. Verify that unauthorized requests cannot access records.
5. Netlify Forms stores the verified inquiry even if its mirror event fails; monitor function errors and manually recover from the verified form record using its request_id. Export and remove old lead PII on an agreed schedule.

Until activation, the form offers an explicit email-app fallback to Jake, without transmitting automatically. The tablet contains only synthetic demo inquiries, not real customer data.

Dedicated Supabase project: `mi-tierra` (`jpsxgpnpopuczwqqfwft`), Legal Leaf organization, us-east-2; approved quoted $0/month. The base and catering migrations and security-hardening migration were applied on 2026-12-28. RLS and non-staff denial were verified, and security advisor returned no findings. Intended staff address: `mitierra@heartofcolumbus.shop` (email allowlist is configured; an Auth account must still be invited/verified and set its password before live access). No database secret is committed.

## Staff tablet session renewal
The tablet uses an in-memory Supabase access/rotating refresh token pair. Polls
renew the session one minute before expiry and retry an authentication rejection
once after a verified renewal. The first automatic check is scheduled for 20 seconds after signing in, then
normal expiry-based renewal resumes. The Renew session button exercises the
same path on demand and displays a persistent successful-renewal timestamp. Renewal calls are serialized so simultaneous reads and button
presses cannot reuse a rotated refresh token. Staff authorization is checked
after every rotation; revoked/invalid sessions lock the tablet and clear visible
data. Network errors hide stale tickets and recover automatically with backoff.
Sign-out clears in-memory credentials immediately and attempts local-device
server logout. A page reload or browser restart deliberately requires sign-in
again; the tablet is intended to remain open during the shift. No password,
access token, refresh token, or live inquiry is saved in browser storage by it.
Check the tablet's speakers on site and keep the screen awake. A staff account
can be revoked independently in Supabase. The all-day renewal unit tests use a
simulated clock and do not shorten the project's production token lifetime.

## Menu photography
Every catalog offering has an explicit image cell in `app/menu-photos.mjs`; the
nine optimized WebP sheets in `brand/menu/` are original illustrative food
images, not photographs of restaurant servings. The bilingual menu identifies
them as illustrative. When adding or changing dishes, update the photo map and
run `node --test tests/*.test.mjs` before publishing. Replace illustrative images
with owner-approved on-site photography as it becomes available.

## NDA Parcel / ZwanzigZ delivery adaptation

- Shopper checkout offers pickup or delivery in the sample flow; fictional
  drop-offs are the only options while the dedicated delivery gate is closed.
  `/delivery-demo.html` shows staff and Jake's driver lane using same-device synthetic
  tickets. No live order, customer information, charge, or dispatch is sent there.
- Complete the restaurant order: accept -> ready -> dispatch to Jake. Driver
  confirms custody at pickup and direct handoff. Failed delivery requires a
  reason and a confirmed return before staff can redispatch; attempts and
  custody transitions are audited. The API disallows staff performing driver
  actions and driver performing staff actions.
- `supabase/delivery.sql` adds separate delivery records with RLS, a
  service-role-only atomic order creation function, private role checks,
  guarded status transitions and restricted active driver job projection.
  The approved sole driver identity is a verified Supabase Auth account
  at jake@heartofcolumbus.shop; do not grant restaurant staff access to that queue.
  `/driver.html` is the private mobile portal, uses the shared automatic renewal
  client, and polls for assigned jobs every 4 seconds with optional sound alerts
  while open. It shows only the necessary active delivery details. No background
  push, SMS or email provider has been configured for driver assignments.
- Pricing: Heart of Columbus flat $1 per delivery order, plus Jake's (gratuity
  included) $5–$10 fee, linearly interpolated and rounded to cents over 0–7.5
  one-way driving miles. Maximum 12,070 whole road meters. Food subtotal is
  separate; taxes and processing fees are not represented as approved totals.
  For example 3.75 miles = $7.50 Jake + $1 HOC = $8.50 delivery fees.
- The live endpoint re-quotes on the server using Google Routes API
  (distanceMeters; fixed restaurant address) and rejects stale or altered fee
  confirmations. The route key is server-only; route billing and address
  verification must be approved/configured before activation. The developer
  tests mock routing and database calls; no paid route is requested.
- **Do not activate real delivery or payment** until restaurant ownership,
  current menu, delivery terms, verified driver account, routing provider,
  address verification, tax/processing treatment, and a verified payment
  provider/split settlement are approved and tested. `DELIVERY_APPROVED`
  remains false; `MT_DELIVERY_ENABLED`, `MT_GOOGLE_ROUTES_KEY`,
  `MT_DELIVERY_PAYMENT_READY` plus the existing ordering gate are also required.
  The pricing records separate amounts but do not move money or settle funds.
  Verify the $1 payment goes to Heart of Columbus and driver compensation is
  correctly settled before allowing a single real order.


## Multi-merchant delivery network (staged, not activated)
One driver PWA and shared earnings, mileage, hours and expense ledger. Legacy Mi Tierra paths and tables are retained for compatibility; the additive `supabase/multi-merchant.sql` migration adds the tenant registry, scoped staff membership, merchant-tagged jobs and durable merchant earnings. Mi Tierra records already in the database are attributed to Mi Tierra. Cookie Paradise and Apna Kitchen are registered but intake is disabled and pickup addresses are intentionally unset.
 
Cookie Paradise keeps its own checkout. The first adapter is authorized staff entry of a pending external order at `/merchant-tablet.html?merchant=cookie-paradise`. The server verifies the staff identity and merchant scope, calculates the route fee from that merchant's verified pickup address, and checks the confirmed quote. The counter records merchant payment confirmation before readiness or dispatch to the same driver queue. See [PAYMENTS.md](PAYMENTS.md). No checkout replacement or payment movement is implemented. Apna Kitchen can use the same flow with its slug after the owner agrees.
 
Activation (do not skip):
1. Apply earlier migrations in documented order, then multi-merchant.sql on an isolated database first. Run DB integration tests for separate verified merchant identities, driver, unauthenticated role, and revoked staff; confirm row-level reads and guessed-ID mutations cannot cross tenants. Check Mi Tierra's ordering/catering, existing driver acceptance and returns, concurrent/replayed external references, 30-day retention and single merchant-tagged earnings on confirmed handoff. Verify batches with different pickup origins.
2. Confirm the merchant's actual pickup address, private staff email, authorization to share order/contact details, and delivery fee settlement/payment arrangement. Invite verified staff via Supabase Auth; assign only that user ID to the matching row in mt_private.hoc_merchant_staff. Do not reuse Mi Tierra or driver credentials.
3. Set that merchant's verified pickup address and enable its intake in mt_private.hoc_merchants. Set HOC_EXTERNAL_INTAKE_ENABLED=true only after the existing route and payment gates are configured and approval exists. Roll back the new intake instantly by disabling the merchant flag/global gate; finish active jobs through the existing driver workflow. No changes to Cookie Paradise's actual checkout are made here.
4. Test the private tablet with synthetic data and confirm fees are properly settled in the real provider before live use. No automated webhook exists yet; once checkout provider is confirmed, implement its signed, idempotent server-side event adapter through this same intake path.
 
Reports: driver and HOC accrued revenue are separate and broken down by merchant, with the existing driver expenses and mileage shared across the network. Shared overhead is intentionally not allocated to individual merchants yet; accrued fees are not confirmed cash receipts. Merchant food revenue remains in each merchant's checkout. Network operating costs beyond the driver's recorded expenses (e.g. HOC platform costs and settlement reconciliation) are not yet a separate full accrual ledger.
 
Android plan: retain this PWA and stable API contract; wrap the driver app for Android after staged backend verification (Capacitor/native shell or a trusted web activity). Test in the Android Studio emulator and on Jake's real Android phone, then build a signed release. Debug APKs should use staging and never embed service keys. Native push/background GPS require explicit permissions, foreground-service behavior and device verification; current GPS remains reviewed foreground-only mileage, no raw tracks persisted. No APK has been generated in this change.

## Additional merchant prospects
ZwanzigZ Pizza & Brewing is the first pizza prospect. Reuse the existing sourced, size-aware pizza menu and half-pizza builder (`src/data/pickup-menus.mjs`, `/pickup/demo/zwanzigz-pizza-and-brewing/`) rather than duplicating its catalog in the delivery database. Its listed Lafayette Avenue pickup origin must be owner-confirmed before enabling. Winnie Mochi Donut (existing directory entry at 710 Creekview Dr, WooCommerce site) is the likely match for Jake's Mochi Donuts prospect. Confirm this is the intended merchant, current pickup address, menu and owner authorization; no enrollment is implied. Both remain disabled. The merchant tablet accepts the relevant slug after staff grants and payment terms are verified.

## Driver app, Android training shell and network proof
`/driver.html` is the live driver app (Drive, Earnings, Mileage). It always needs the approved driver account and has no training mode, sample orders or query string switches. `tests/driver-public.test.mjs` fails if any of that reaches `dist/`. If the connection drops, the page keeps the current stop on screen, hides offers and blocks every change until it reconnects; losing the session clears everything.

`tests/driver-browser.cjs` runs the whole shift in a real browser with the production security headers, answering database calls from `tests/fixtures/driver-sim.mjs`. That fixture is never published.

The Android project at `android/` is a private, offline training shell. It bundles its own frozen page from `android/training-ui/`, not the live driver, has no Internet permission and is not a live driver app. The live Android app is `android-live/`; see its README.

### Homegrown CI (no GitHub Actions minutes)

Use the shared runner upgrade in [Crossroads PR #390](https://github.com/Legal-Leaf-Market/CrossroadsWeddingCo/pull/390)
after independent review. On the dedicated Linux host with operator-provisioned Android SDK 35,
Temurin 17, Gradle 8.10.2, PostgreSQL 16 and Chromium dependencies:

```sh
sudo python3 /trusted/CrossroadsWeddingCo/scripts/ci/homegrown-ci.py pr 242 \
  --repo Legal-Leaf-Market/Heart-Of-Columbus \
  --checkout /trusted/Heart-Of-Columbus \
  --only "HOC delivery network proof" --no-report
```

This executes the same proposed workflow as the hosted Actions job, without consuming hosted minutes.
The offline debug APK and screenshot are locally retained with SHA-256 manifests beneath
`/var/cache/homegrown-ci/artifacts/Heart-Of-Columbus/<SHA>/`. The APK is not a production-signed
release and should be reviewed before installation. Until the workflow lands on main it is an
informational proof, not a trusted merge gate.

## Network operator console (phase two)
See [NETWORK-OPERATIONS.md](NETWORK-OPERATIONS.md) for the dedicated verified operator role, shared and direct HOC cost log, contribution report, and staged merchant activation checklist. This is not a cash or full GL reconciliation. No grants or activation by the migration itself.

