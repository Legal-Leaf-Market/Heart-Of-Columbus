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
| `supabase/hoc-pay.sql` | Private tables and least privilege functions. Apply after `universal-payments.sql`, and only to a sandbox database. |
| `tests/db/hoc-pay.sql`, `hoc-pay-race.sh`, `hoc-pay-flow.mjs` | Disposable database proofs, including parallel sessions. |

There is no live key support and no link to the page from any other page. If this branch were deployed, the page would only say that HOC Pay is not open, until every setting below exists **and** the database gate is on.

| Server setting | Value |
| --- | --- |
| `HOC_PAY_SANDBOX_ENABLED` | `true` |
| `HOC_PAY_STRIPE_TEST_KEY` | HOC sandbox restricted key, `rk_test_` |
| `HOC_PAY_STRIPE_TEST_PUBLISHABLE_KEY` | HOC sandbox `pk_test_` key |
| `HOC_PAY_STRIPE_PLATFORM` | HOC sandbox platform account id |
| `HOC_PAY_STRIPE_TEST_WEBHOOK_SECRET` | Signing secret for connected account events. Two, separated by a comma, while rotating. |

The existing `MT_SUPABASE_*` settings must point to a sandbox project. The page's security header names the current project, so change it there too. Never put these keys in the repo.

### Rules the code enforces

- **Sandbox gate.** Every function refuses to run until the database owner turns on `mt_private.hoc_pay_gate`. The server key cannot turn it on. A sandbox receipt is not money, so never turn it on in a database that dispatches real drivers.
- **One payment per order.** The database holds one open attempt per order and commits it before the provider is asked. Provider retry keys are only kept for about a day, so they are a convenience and not the protection.
- **Unknown results stop.** An attempt with no recorded payment after 23 hours is parked. It cannot be retried or replaced until the merchant account's payments have been listed and the attempt adopted or closed.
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
| Card payment received | processor balance | deferred delivery |
| Delivered, fee already collected | deferred delivery | driver payable, $1 HOC fee |
| Delivered, paid at the register | merchant receivable | driver payable, $1 HOC fee |
| Weekly settlement received | settlement cash | merchant receivable |
| Fee refunded before delivery | deferred delivery | processor balance |
| Fee refunded after delivery | fee refund cost | processor balance |

An order takes exactly one of the two delivered rows, so an automatically collected fee is never billed again weekly. This ledger is separate from the existing driver profit screens. Do not add the two together.

### Open decisions and gaps

- No run against the real Stripe sandbox has happened. Tests use a simulator, which cannot prove that Stripe accepts these requests.
- The page was tested with a stand-in for the provider's card fields. Real fields, real 3D Secure windows and the security header need the sandbox run.
- Ordering is not built. Order creation must write the quote for the signed in customer in the same step, and use a saved address. Customer sign up, password reset and merchant onboarding are not built either.
- The card terms text and a refund policy need owner approval. The page does not show a refund policy yet.
- Tax must come from the merchant's own calculation. The quote stores a server value and does not calculate tax.
- Refund policy is undecided: who bears the driver fee when a delivered order is refunded. The ledger currently books it as an HOC cost.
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
