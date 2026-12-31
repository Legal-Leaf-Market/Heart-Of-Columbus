# HOC Pay: merchant-owned orchestration (sandbox foundation)

HOC Pay extends the existing universal merchant payment workflow rather than replacing it. HOC owns the customer experience, routing, order ledger and delivery dispatch. Merchants remain the seller and receive their sale proceeds through their own processor. No PAN/CVC, passwords, private API keys, or processor client secrets belong in the source repository, logs, or database. Provider-issued payment method references are sensitive and must be access-controlled.

## Who this is for

HOC Pay is for independent, non-chain merchants of any kind in Columbus, Indiana. Food is the first pilot. Shops, florists, bakeries and local services come later. The payment code therefore knows a merchant, a connected account and an order, and nothing about menus or kitchens:

- Processor differences belong in a per merchant adapter, never in the shared attempt, receipt or ledger rules.
- `food_cents` in the quote means the merchant's own sale subtotal, matching the existing order column. It is not limited to food.
- A merchant whose own checkout collects the driver fee and the $1 HOC fee, such as a Shopify store, uses the manual confirmation path and the weekly receivable. It does not need a connected account here.
- HOC never collects the merchant's sale money.
- Payment links and staff confirmation are the fallback, not a replacement for HOC Pay.
- Merchants, drivers and intake are turned on only through their own approved steps. Nothing on this branch turns on any of them.

## What exists on this branch (sandbox only, not approved for production)

| File | Job |
| --- | --- |
| `netlify/lib/hoc-pay.mjs` | Talks to the Stripe sandbox. Accepts only test keys, restricted `rk_test_` preferred. API version pinned. |
| `netlify/lib/hoc-pay-flow.mjs` | Joins the database and the provider: save card, pay, cancel, remove card, reconcile, signed notices. |
| `netlify/functions/hoc-pay.mjs` | Customer endpoint: save card, pay, check, cancel, remove card. Closed by default. |
| `netlify/functions/hoc-pay-webhook.mjs` | Signed notices from connected merchant accounts. Closed by default. |
| `hoc-pay.html`, `app/hoc-pay.mjs`, `app/hoc-pay-core.mjs`, `brand/hoc-pay.css` | Customer page: orders to pay, saved cards, profile and addresses. Labeled as a test. |
| `app/delivery-pricing.mjs`, `supabase/hoc-pricing.sql` | Delivery price rule v2, in both languages. Apply the SQL after `multi-driver.sql` and before `hoc-pay.sql`. |
| `netlify/lib/hoc-route.mjs` | Driving distance from the route service. Fails closed. |
| `netlify/lib/hoc-carts.mjs` | **Invented** test carts. Real merchants need their own adapter here. |
| `supabase/hoc-pay.sql` | Private tables and least privilege functions. Only for a sandbox database. |
| `tests/sandbox/hoc-pay-real.mjs` | Proof against real Stripe test mode. Run by hand, never in CI. |
| `tests/db/hoc-pay.sql`, `hoc-pay-race.sh`, `hoc-pay-flow.mjs` | Disposable database proofs, including parallel sessions. |

There is no live key support and no link to the page from any other page. If this branch were deployed, the page would only say that HOC Pay is not open, until every setting below exists **and** the database gate is on.

| Server setting | Value |
| --- | --- |
| `HOC_PAY_SANDBOX_ENABLED` | `true` |
| `HOC_PAY_STRIPE_TEST_KEY` | HOC sandbox restricted key, `rk_test_` |
| `HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY` | HOC sandbox `pk_test_` key |
| `HOC_PAY_STRIPE_PLATFORM` | HOC sandbox platform account id |
| `MT_GOOGLE_ROUTES_KEY` | Existing route service key. Without it no price is given. |
| `HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET` | Signing secret for connected account events. Two, separated by a comma, while rotating. |

The existing `MT_SUPABASE_*` settings must point to a sandbox project. The page's security header names the current project, so change it there too. Never put these keys in the repo.

### Delivery price rule v2

Owner approved December 29, 2026. The distance is driving meters from the merchant's pickup address to the drop-off, one way, measured by the server. It is never a radius and never a number from the browser.

| Driving distance | Whole meters | Driver fee |
| --- | --- | --- |
| Up to 2 miles | 0 to 3218 | $6.00 |
| Over 2 and up to 7.5 miles | 3219 to 12070 | $6.00 rising evenly to $15.00 |
| Over 7.5 and up to 10 miles, scheduled only | 12071 to 16093 | $20.00, **closed** |
| Over 10 miles | 16094 and up | No price. The page mentions Private Line Courier. |

- **Rounding.** One mile is exactly 1609.344 meters, so the limits are 3218.688, 12070.08 and 16093.44 meters, each rounded down. On the slope the fee in cents is `600 + 900 x (meters - 3218.688) / 8851.392`, rounded half up to a whole cent. Both languages multiply by 1000 and use whole numbers only. The proof compares all 16,095 values.
- **HOC fee.** $1.00 per order, earned when the order is delivered.
- **Merchant switch.** A merchant whose intake is off is not listed, gets no price and cannot be checked out, even when its payment account is connected.
- **Snapshot.** Each price is stored with its rule version, distance, address, items and amounts. It cannot be changed, lasts 15 minutes and can become one order.
- **Old rule.** Existing deliveries and the existing intake pages keep rule v1, $5 to $10. A row's rule version is checked by the database.
- **Scheduled tier.** At least $50.00 of merchandise before tax, fees and tip, at least 120 minutes of notice, merchant confirmation at least 60 minutes before pickup, and no pickup from 11:30 up to 13:00 Columbus time. These rules exist and are tested, but nothing uses them. The database refuses to open the tier until the dispatch and approval guard is built. There is no batching exemption. A charge for an order over 12070 meters is refused before the card is touched, because the dispatch lane rejects payment without a verified plan.

### Tips

A tip is optional, starts blank and has no suggested amount. It is limited to $200.00. The merchant's account charges it with the order, HOC receives it with the delivery fees, and the ledger keeps it apart as money owed to the driver. HOC keeps none of it.

- A tip refund labeled as a tip comes out of the tip. An unlabeled fee refund comes out of the delivery fees first.
- A tip refunded before delivery is not owed to the driver. After delivery the driver is still owed it, and the ledger books the refund as an HOC cost until the owner decides otherwise.
- Any refund, including a tip refund, holds the order for merchant review.
- For the driver accounting lane: `driver_tip_payable` on the `delivered_automatic` journal is the tip owed for one order. It is not in `driver_earnings`.

### Rules the code enforces

- **Sandbox gate.** Every function refuses to run until the database owner turns on `mt_private.hoc_pay_gate`. The server key cannot turn it on. A sandbox receipt is not money, so never turn it on in a database that dispatches real drivers.
- **One payment per order.** The database holds one open attempt per order and commits it before the provider is asked. Provider retry keys are only kept for about a day, so they are a convenience and not the protection.
- **Unknown results stop.** An attempt with no recorded payment after 23 hours is parked. It cannot be retried or replaced until the merchant account's payments have been listed and the attempt adopted or closed.
- **Reconnecting.** A merchant that disconnected can connect the same account again. That makes a new connection and keeps the old one as history. Payments opened before the disconnect stay closed, and earlier payments can still be found and refunded. An account that ever belonged to one merchant never moves to another.
- **Consent.** A card works only after its owner accepted the current terms version and the provider confirmed that exact setup. Consent covers charges made with the customer at checkout, nothing else. Removing a card revokes it in the database first, then cancels open payments, then detaches it at the provider.
- **What the customer approves.** The page shows one named merchant, each amount and the exact total. The button sends that total back, and a different total stops the payment before the provider is asked.
- **Bank verification.** The customer confirms in the provider's own window, in the merchant's account. The page ignores what the browser reports and asks the server, which reads the payment from the provider. A declined card closes that attempt. An unfinished bank step continues the same payment or cancels it.
- **Who is asking.** The customer comes from the verified sign in, never from the request. Another customer's order, card, address or payment is refused.
- **Receipts.** The payment must be the recorded one, not one with matching labels. Account, total, charge and the fee HOC actually received are read back and compared. The receipt records its attempt as its source and never names a staff member.
- **Late or reversed money.** A real payment that the order can no longer use is recorded and held for refund, and the delivery gate stays closed. Any refund or dispute blocks ready, assigned and picked up. An order offered to a driver but not collected can still go back to the counter. It does not block handoff, so a driver already carrying food can finish and be paid.
- **Manual payments still work.** Staff confirmation is unchanged. If staff confirm at the register while a card payment is open, the card payment is held for refund.

### HOC ledger

Only HOC money is recorded. Merchant sales and tax money never enters it.

| Event | Debit | Credit |
| --- | --- | --- |
| Card payment received | processor balance | deferred delivery, deferred tip |
| Delivered, fee already collected | deferred delivery, deferred tip | driver payable, driver tip payable, $1 HOC fee |
| Delivered, paid at the register | merchant receivable | driver payable, $1 HOC fee |
| Weekly settlement received | settlement cash | merchant receivable |
| Fee refunded before delivery | deferred delivery | processor balance |
| Fee refunded after delivery | fee refund cost | processor balance |
| Tip refunded before delivery | deferred tip | processor balance |
| Tip refunded after delivery | tip refund cost | processor balance |

An order takes exactly one of the two delivered rows, so an automatically collected fee is never billed again weekly. Every journal is stored as test or real, see [PAYMENTS.md](PAYMENTS.md). This ledger is separate from the existing driver profit screens. Do not add the two together.

### Open decisions and gaps

- **Real browser proof: blocked, not passed.** `tests/sandbox/hoc-pay-browser-real.mjs` drives the page with the provider's real script. The cloud test network swaps the browser's publishable key for the server key, so the script stops with exit 3. It needs a network that adds no key to browser requests. A look at the real form there did find a bank account offer on the card form, folded card fields, and a fee record that lands just after the charge. All three are handled now.
- Real webhook delivery is not tested. The proof signs its own notices.
- The route service was simulated. Its answers for real Columbus addresses need a check before anyone relies on a price.
- Checkout sells invented test items only. Each merchant needs a verified source for items, subtotal, tax, opening hours and preparation time.
- Stripe's processing fee is charged to the merchant on the whole payment, including the driver fee, HOC fee and tip. Merchants must agree to that.
- Price snapshots keep the delivery address and have no cleanup rule yet.
- The existing driver pages say the tip is included in the driver fee. That wording is wrong for these orders and belongs to the dispatch lane.
- Customer sign up, password reset and merchant onboarding are not built either.
- The card terms text and a refund policy need owner approval. The page does not show a refund policy yet.
- Tax must come from the merchant's own calculation. The quote stores a server value and does not calculate tax.
- Refund policy is undecided: who bears the driver fee and tip when a delivered order is refunded. The ledger currently books both as an HOC cost.
- Stripe recommends Accounts v2 for new platforms. The readiness check reads the v1 account view, which also works for v2 accounts. Decide before onboarding is built.
- With the multi-driver branch (#253): its migration applies after this one and both proofs pass together. `tests/db/run.sh` is changed on both branches: keep both blocks, multi-driver first, because `hoc-pay-race.sh` and `hoc-pay-flow.mjs` leave committed test orders behind.
- The database proofs run on PostgreSQL 16 with a small copy of the Supabase roles, not on a Supabase project.

## Roadmap and acceptance gates

1. **Customer identity and consent:** authenticated HOC customer profiles, private addresses, a consent/version record, provider-specific token references, card brand and last four, delete/revoke capability. Use Stripe-hosted Elements; customer sees the named restaurant, final amount, fee and refund policy before confirming each order. No stored raw card information; no silent off-session orders.
2. **Merchant connections:** authorized owner binds the restaurant to its own Stripe connected account after embedded identity verification. Full merchant Dashboard, Stripe billed processing fees, Stripe eligible negative-balance liability, direct charges; verify account settings/capabilities, annual updates and revocation. Keep test and production merchant binding separate. Never use Crossroads credentials. Do not add a live merchant account without owner authorization.
3. **Payment attempts:** persist a server-created, immutable order quote and unique attempt ID, mode, account binding, provider/customer/method reference, amount, fee breakdown and persisted intent ID. Use a database uniqueness/locking boundary before making requests and resume the original intent on retries, even after provider idempotency expiration. If payment is declined or cart changes, reconcile/cancel prior attempt explicitly before creating another; never silently re-charge. Record authorized, succeeded, refunded, disputed and canceled states. Tips require approved policy (currently rejected).
4. **Sandbox checkout:** create provider customer and SetupIntent following explicit opt-in, verify successful setup, then clone the saved card into the restaurant account and create a direct PaymentIntent. Customer confirms on-session, including any authentication. Test one sandbox customer across two test merchant accounts, exact split and merchant receipt, then decline, retry, wrong tenant, revocation, partial refund, dispute and webhook replay.
5. **Verified receipts:** maintain a private event inbox with unique processor/account/event and unique processor/account/intent keys. Authenticate raw webhook signatures, process only allowed Connect events, look up account/order mapping from private server records, retrieve provider intent and verify exact amounts, mode and binding. A service-only, transactionally locked receipt RPC must preserve the existing manual receipt path and dispatch guard, and distinguish automated receipt provenance from staff attestation. Do not manufacture staff auth IDs. Handle refund/dispute holds separately; cancel or stop dispatch on relevant reversals. No live merchant intake without approved migration, backup, exact-head homegrown proof and owner sign-off.
6. **Reconciliation:** separate processor fees, driver compensation, HOC service fees, restaurant food proceeds, refunds, disputes, manual weekly settlement receivables and automatic fee collection. No duplicate weekly invoice for automatically collected fees. Use account-level balance transaction reconciliation and do not treat gross driver fee pool as owner profit.
7. **Provider adapters:** add Square shared cards only if merchant-authorized and supported, Shopify native checkout/Shop Pay and paid-order events for Cookie Paradise, and existing manual POS links/attestation for other merchants. Tokens are provider-bound, not universally portable. Customer may need to enroll a card with each provider.
8. **Live cutover:** independent HOC account verification, PCI scope/validation, terms/privacy and merchant agreements, refunds/dispute policy, restricted environment credentials, live webhook signing secret and rotation, monitoring, explicit production readiness review. No production secrets or live charges during this slice.

## Developer proof

Run `node --test tests/*.test.mjs` from `sites/mi-tierra`, and `tests/db/run.sh` with a psql command for a fresh disposable database. The existing homegrown CI job already runs both, and `tests/payment-browser.cjs` also runs the HOC Pay page test. Never point `run.sh` at a real project.

## Provider documentation

- https://docs.stripe.com/connect/direct-charges-multiple-accounts
- https://docs.stripe.com/connect/direct-charges
- https://docs.stripe.com/webhooks
- https://docs.stripe.com/api/idempotent_requests
- https://docs.stripe.com/error-low-level
- https://docs.stripe.com/api/versioning
- https://docs.stripe.com/connect/migrate-to-controller-properties
- https://docs.stripe.com/payments/save-and-reuse
- https://docs.stripe.com/refunds
- https://stripe.com/connect/pricing
