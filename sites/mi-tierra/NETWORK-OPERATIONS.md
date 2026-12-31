# HOC network operations: phase two

The tenant registry and shared driver app already exist in `supabase/multi-merchant.sql`.
Do not create a separate driver app, Supabase project or payment account for each restaurant.
This phase adds a private network operator console at `/network-operations.html`, with
a dedicated verified account grant, merchant readiness, period contribution and HOC cost log.

## Deployment and safeguards

- Deploy previews and disposable SQL only first. No real customer data in fixtures.
- Apply existing migrations in the order in `tests/db/run.sh`, including the push baseline and network migration. The push SQL is schema-only; never reapply it where the migration is already installed.
  Then apply `supabase/network-operations.sql`. It creates empty operator and cost tables;
  it does not grant any person access, enable merchant intake or alter existing orders.
- Before production migration, confirm which migrations are already applied, verify a backup
  and run the full DB proof on a disposable database. Never rerun a non-idempotent migration
  blindly. Jacob explicitly approves production database changes and merges.
- In the approved production deployment, a database administrator grants the intended,
  verified existing Supabase Auth user ID in `mt_private.hoc_network_operators`. Use the
  actual verified ID privately, never commit it. Removal revokes report and cost access.
  Driver or merchant membership alone grants nothing. No direct table grants to operators.
- All operator RPCs check membership and verified email, use parameterized arguments, and
  avoid returning customer data or raw GPS. Cost entries are integer cents, have UUID retry
  protection, and are voided with an audit record rather than deleted.
- Use the existing portal and its current origin. The Android package, app ID, key, native
  GPS, biometric bridge and update channel are unchanged.

## Restaurant onboarding

Use the existing registry as the source of tenant slugs. Onboarding and approvals are tracked privately, not in the repository. No merchant is activated by this change.

For each new restaurant: verify its owner-approved pickup address and staff account,
confirm delivery fee settlement and permission to share necessary customer details,
then grant that user only its tenant in `hoc_merchant_staff`. Set its own address and
intake flag only after authorization and verify the shared route/payment environment
gates. Use `merchant-tablet.html?merchant=SLUG` to quote and submit a pending
checkout order. Confirm the merchant receipt before readiness or dispatch. Existing merchant checkout remains the source of food sales and payments. See PAYMENTS.md.
Disable its intake flag to stop new orders without interrupting existing custody.

## Reporting model

The console reports completed handoffs using the merchant-tagged earnings ledger and
America/Indiana/Indianapolis dates. Zero-order registered merchants remain visible.
Active delivery counts are current, not historical. The readiness fields are configuration
indicators, not evidence that the owner approved activation or that global gates are on.
Driver compensation is a separate pass-through figure. HOC earned fees minus direct HOC
costs and refunds HOC covered show merchant contribution before shared overhead. What drivers
are owed includes tips, and tips are never HOC revenue. Each cost is marked real or test when it is
saved. Test costs are listed but not counted, and an unmarked cost makes contribution unknown. Consolidated contribution also
subtracts unallocated shared network costs. Do not double count driver compensation or
personal driver expenses, restaurant food revenue or payment settlement in HOC revenue.
The cost log is manual and does not transfer money. Record actual HOC costs only once.
This is contribution reporting, not a reconciled cash statement or a full accrual GL:
refunds, settlement verification, bank reconciliation, tax and historical driver-account
deletion retention still need a separate design. Do not use this as a final financial statement.

## Acceptance before release

1. Run `node --test tests/*.test.mjs` and `tests/db/run.sh <disposable psql command>`.
2. Test denied unverified accounts, merchant and driver access, operator revocation,
   guessed IDs, duplicate cost submission, void and period boundaries. Verify that
   operators without other roles cannot read customer orders.
3. Verify responsive owner console at 390 and 1280 pixels, including sign-out during a
   request, errors, session renewal, report totals and cost retry.
4. Verify legacy Mi Tierra > Cookie Paradise > shared driver > handoff > merchant earnings
   separately with synthetic data before real paid pilot. Then confirm each production
   approval independently. Do not change Android release metadata during this work.

## Shop payments to HOC
Choose a shop to see what it owes for completed deliveries, week by week from Monday, and to record a payment it has already made. See PAYMENTS.md for the rules. It does not use HOC Pay and does not switch it on.

## Production preflight
RELEASE.md has the ordered steps, the checks and the way back.

Before applying either SQL migration, check which migrations and tenant columns already exist. Review current functions and triggers for compatibility with any migrations beyond the repository baseline, then prove the combined schema on a disposable clone. A merged source file does not establish that the schema is installed.

Run the mocked operator UI check with `node tests/network-operations-browser.cjs` (Playwright and Chromium required; optionally set `CHROMIUM_PATH`). It never calls a real database.

