# HOC Pay: merchant-owned orchestration (sandbox foundation)

HOC Pay extends the existing universal merchant payment workflow rather than replacing it. HOC owns the customer experience, routing, order ledger and delivery dispatch. Restaurants remain the seller and receive food proceeds through their own processor. No PAN/CVC, passwords, private API keys, or processor client secrets belong in the source repository, logs, or database. Provider-issued payment method references are sensitive and must be access-controlled.

## First release slice

- Add a server-only Stripe sandbox adapter with platform-bound credentials, consent-gated card setup, connected-account charges, exact integer-cent fees, idempotency, retrieved payment verification, and signed Connect event verification.
- Direct charges: restaurants are charged Stripe processing fees; HOC can receive only the separately disclosed driver and HOC fee. The adapter refuses live credentials, unready connected accounts, non-matching platform account, changed financial responsibilities, mismatched receipts, unsettled, refunded or disputed charges.
- This code is deliberately not an HTTP endpoint and cannot dispatch deliveries, create production receipts, charge a live card or enable intake. Test fixtures use fake provider responses and fake identifiers, not real customer data.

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

Run `node --test sites/mi-tierra/tests/hoc-pay.test.mjs`. Existing homegrown CI uses the existing test glob; no new GitHub Actions/workflows required. The initial adapter uses fetch and Node crypto with no paid service beyond the provider's payment fees, no new dependencies. The Stripe client deliberately allows test secret keys only. Do not wire this adapter into a browser bundle or public function until the identity, consent, attempt persistence and receipt gates exist.

## Provider documentation

- https://docs.stripe.com/connect/direct-charges-multiple-accounts
- https://docs.stripe.com/connect/direct-charges
- https://docs.stripe.com/webhooks/signature
- https://stripe.com/connect/pricing
