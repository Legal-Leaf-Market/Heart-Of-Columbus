# Square merchant-owned payment evidence — phase 1 (draft)

The pilot five take priority. This branch is deliberately stacked on the pilot candidate but not part of its release. No production configuration, database migration, functions route, OAuth grant, charge, refund, payout, outreach, or paid service is introduced.

## What is reusable

- HOC freezes a merchant-scoped quote using the existing price calculation and checkout line names. No duplicate pricing engine. The adapter accepts only the open on-demand territory and the frozen $1 HOC fee.
- A verified Square webhook is only a hint, never proof. HMAC-SHA256 covers the configured notification URL followed by the exact raw bytes. The expected seller and location come from server configuration, never the requester.
- The read-only sandbox client loads the merchant's location, payment and order using the merchant's authorized token. The provider origin is fixed and redirects are disabled. It requires USD and an active US location owned by that merchant.
- A single completed captured card payment must match the order and frozen HOC reference; actual capture must be within the quote window. The order, tender, price, discount, taxes, each protected fee line and total agree in integer cents. Tax remains the merchant's responsibility. The optional HOC tip is a named frozen line; additional/native tips are held rather than misallocated.
- A candidate is always marked test and non-dispatchable. Only identifiers hashed with provider/mode/account/location context and normalized monetary fields leave the adapter. Raw personal/card details are not persisted. Any refund indication, additional charge, unidentified tender, wrong currency, stale/mismatched quote, or unclear evidence is held.
- Existing Shopify SQL is provider-specific: do not send Square events to the Shopify RPC or silently set provider=shopify. This module intentionally has no caller in the live app.

## Intended merchant workflow (not yet activated)

1. Merchant keeps their Square account and checkout. Select and verify its actual pickup location; an authorized operator completes merchant consent and sandbox onboarding.
2. HOC creates an immutable quote with the existing code and exact lines. For the first proof, a Square sandbox order must carry the HOC reference and fee lines. Use a store-owned checkout link or an order that can actually be linked in their point-of-sale workflow; determine how Square POS records this before implementation.
3. On a signed notification, durably enqueue only event identifiers; fetch authoritative records with the bound merchant token. Never treat the redirect, screenshot, or event body alone as paid.
4. Future provider-aware DB RPC independently checks the frozen quote and immutable merchant/location mapping, locks the order, atomically persists a unique provider/mode/account/payment/order identity and rejects replay/cross-merchant reuse. It is sandbox-only until separately approved. Use the existing delivery receipt, recovery, driver liability, refund and weekly remittance machinery after the provider discriminator is safely implemented.
5. Completed delivery posts driver fee + optional driver tip as liability; $1 HOC revenue; merchant remits per the signed weekly terms. HOC never collects food proceeds. Do not post before verified delivery. Refund and dispute events require a durable hold/reconciliation workflow before enabling actual intake; refund hint here does not yet update any database or parity with Shopify.

## Required next proof before integration

- Use a separate sandbox seller and real Square-generated sandbox order/payment/link and a sanitized sample of the actual POS fields. Current fixtures are synthetic, based on the public API schema. The conservative first version requires COMPLETED order, CARD/CAPTURED payment, capture timestamp, matching single tender with payment_id, reference_id, line totals, fee titles and no native tip. Some normal POS orders will not satisfy these; do not loosen evidence without real examples.
- Verify ability to set/reference a HOC quote in the merchant's actual Square POS or use a Square-hosted payment link. Payment link creation is not implemented, and requires additional explicit write authorization and a separate gate.
- Confirm OAuth server-side state/PKCE as supported, token rotation/revocation, restricted decrypt access, separate sandbox/prod bindings, location ownership, scopes MERCHANT_PROFILE_READ, ORDERS_READ, PAYMENTS_READ; no customer/payment write scope in this phase. Verify on sandbox using least privilege.
- Add durable event idempotency, refund/dispute reconciliation (including out-of-order notices), exact provider-aware DB proof/RLS, race/replay tests, test-vs-real ledger invariants, staff tablet operator UX and current homegrown CI. A partial or pending refund holds until verified; only merchant decides/initiates refunds.
- Confirm merchant checkout breakdown, tax and terms, and obtain explicit approval before configuring live connections. Do not switch on receipt/dispatch gates for the original five as a side effect.

## Official reference (checked December 30, 2026)

- https://developer.squareup.com/docs/webhooks/step3validate
- https://developer.squareup.com/docs/webhooks/overview
- https://developer.squareup.com/reference/square/payments-api/get-payment
- https://developer.squareup.com/reference/square/orders/retrieve-order
- https://developer.squareup.com/reference/square/objects/Location
- https://developer.squareup.com/reference/square/objects/OrderLineItem
- https://developer.squareup.com/reference/square/objects/Tender
- https://developer.squareup.com/reference/square/objects/CardPaymentTimeline
- https://developer.squareup.com/docs/oauth-api/square-permissions
- https://developer.squareup.com/docs/checkout-api/square-order-checkout
- https://developer.squareup.com/docs/payments-api/refund-payments

Run the focused tests from sites/mi-tierra: node --test tests/square-proof.test.mjs.

### Actual sandbox API proof

From `sites/mi-tierra`, run `node scripts/square-sandbox-proof.mjs --negative-only` for the real unauthorized HTTP check. For a positive receipt proof, securely inject `SQUARE_SANDBOX_TOKEN` (sandbox only) into the process environment and set `SQUARE_SANDBOX_FIXTURE` to a local untracked JSON file containing `binding`, `quote`, and `paymentId`. Use a Square-generated sandbox payment and a frozen quote matching that payment, not synthetic receipt data. Run `node scripts/square-sandbox-proof.mjs`. Never commit tokens or fixture contents. The script prints only safe status/hold reasons and makes GET requests; no live mode or dispatch. An unauthenticated 401/403 pass is not an authenticated receipt pass.

### Opt-in authenticated contract fixture

Core verification stays read-only. The separate `sites/mi-tierra/scripts/square-sandbox-contract.mjs` is a test utility and is never part of deployed dispatch. It requires explicit `--create-fake-fixture`, an isolated default Sandbox seller's fixture-write token in `SQUARE_SANDBOX_FIXTURE_TOKEN`, its trusted `SQUARE_SANDBOX_EXPECTED_MERCHANT_ID` and `SQUARE_SANDBOX_TEST_LOCATION_ID`. Verify location ownership before creating a $29 simulated order/payment using Square's fake card nonce. Then independently GET the payment/order/location through the adapter, hold an altered quote, issue a $1 fake refund, and confirm refund evidence holds even when the payment remains COMPLETED. No production endpoint, credential logging, DB records, or actual dispatch. Use ephemeral process environment and remove credentials when done. Do not use the dedicated read-only demo seller token for writes. 

From `sites/mi-tierra`: `node scripts/square-sandbox-contract.mjs --create-fake-fixture`. It fails if the token is missing; fixture creation never runs in unit CI or production. Local tests use emulated responses and redacted real sandbox API replay, not actual authenticated network proof. 
