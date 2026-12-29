# Pilot storefront attribution and manual Shopify handoff (draft)

Use the existing tracking contract in [order-tracking.md](order-tracking.md). The browser adapter extracted from the shared cart is `public/js/attribution.js`; it sends the existing `/api/handoff` payload. No second datastore, analytics key, conversion API, payment adapter or fee calculation is introduced. Preview URLs and nonproduction hosts do not send events or attach storefront referral tags; never test by opening a live Shopify cart or recording fake conversions.

| Display name | Canonical report slug | Attribution |
| --- | --- | --- |
| Mi Tierra | mi-tierra | Native accepted order request; not paid conversion |
| Cookie Paradise | cookie-paradise-llc | Merchant links and Shopify cart, matching hoc_click |
| Apna Kitchen | apna-kitchen | Real merchant contact/catering website handoffs only; sample cart never reports |
| Winnie Mochi Donut | winnie-mochi-donut | Merchant MenuSifu order link; no undocumented cart injection |
| ZwanzigZ | zwanzigz-pizza-and-brewing | Merchant WebOrder link; no undocumented cart injection |

A cart click, accepted request, order attribution and verified paid delivery are separate states. Only provider-confirmed payment and approved merchant readiness may release dispatch; no click, customer screenshot or client redirect qualifies. Conversion matching remains the existing owner-authorized Shopify webhook/connect/pixel workflow; native requests and other POS links lack paid conversion proof until an adapter is configured.

## Cookie Paradise manual pilot readiness

Proposed pilot: existing Shopify Basic checkout/draft orders, merchant-owned payment, pickup at 3950 25th St. No extra app purchase. HOC is not activated. Test in a scoped private tablet environment with synthetic identities/orders, no real charges. The merchant needs a verified staff identity and tenant grant; never share admin or another merchant's portal.

1. Generate a server-verified quote from road distance. January pilot only on-demand up to 7.5 miles: driver $6 through 2 miles, scales to $15 at 7.5 miles; customer $1 HOC separately, optional tip. Over 7.5 miles is unavailable in this pilot; future scheduled 7.5–10 mile tier stays gated; over 10 miles always refused. Do not reuse the free-delivery offer as proof of funding.
2. Merchant creates Shopify draft order at real catalog price, discount on eligible food only, exact delivery/platform fees and optional tip separately recorded. Merchant validates tax treatment and final amount before collecting through Shopify. Preserve quote reference and attribution reference in the merchant record when supported; a manual draft cannot be assumed to preserve cart attributes automatically.
3. Verify actual paid order/receipt in Shopify (not screenshot). Submit exact matched order/reference, quote, paid amount and item/fee/tip evidence via private scoped tablet. No dispatch for unpaid, cancelled, out-of-area, duplicate or mismatched funding; ready confirmation required, one final driver gets fee and tip.
4. Reconcile completed orders and refunds weekly. Proposed Monday ACH settlement for prior Monday–Sunday deliveries, subject to both parties confirming method, day, settlement cutoff, processing/tax handling and refund policy. Driver fee and tip are driver payable; HOC takes only its flat $1 per completed order, never food proceeds. Stop accepting new work if unsettled balance exceeds mutually agreed cap. Confirm with CPA/broker/counsel before live.
5. Practice cases include within 2 mi, 5 mi, exact 7.5 mi, just above 7.5, beyond 10, pickup with no fees, discounts, failed payment, refund and duplicate receipt. Compare merchant and HOC money fields in cents. Report only anonymized outcome. No real customer data or live price claim.

No production changes, invite, payment, dispatch, marketing claim or settlement agreement is implied by this draft. Owner and merchant confirmation, real route tests, matched receipts, scoped access and trusted CI still required.
