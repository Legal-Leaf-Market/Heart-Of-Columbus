# Universal merchant-owned payment workflow

One workflow supports Mi Tierra, Cookie Paradise, Apna Kitchen, ZwanzigZ and Winnie Mochi Donut. The restaurant remains the seller and collects the food, applicable tax, driver fee and $1 HOC fee. HOC never handles customer card details or the restaurant's food proceeds.

## Counter workflow

1. Accept the incoming delivery request or enter an external order on the private merchant tablet. Check the quoted food subtotal and delivery charge.
2. Use the restaurant's existing POS or merchant processor to create a payment link/invoice for that order, including the exact driver fee plus HOC fee and applicable taxes. Send it using the merchant's normal approved contact channel. Mark link sent on the tablet if used. An existing paid Shopify order can skip this step.
3. Verify the actual paid receipt in the restaurant's own system (not a customer screenshot). Enter processor, non-sensitive receipt/order reference, actual amount paid and exact delivery charge. Never enter card numbers, checkout URLs, banking details or customer contact information in the reference.
4. Confirm payment, then mark ready and dispatch. Unpaid orders cannot be readied, offered or handed off. Payment confirmation is staff-attested, not a processor webhook or a guarantee against refunds/chargebacks. For order changes or refunds, stop the delivery and resolve with the merchant before dispatch; do not reuse a receipt for a new order.
5. Reconcile completed handoffs on the existing HOC earnings report. Restaurant pays HOC the driver and $1 fees weekly under the agreed terms; collections, remittance and reconciliation are distinct from delivery earnings. No direct settlement or automatic transfer is implemented.

The initial amount check requires at least the recorded food subtotal plus full delivery fee (tax can increase the total). Discounts that reduce this below the stored subtotal, partial payments, cash, payment corrections and automated reconciliation require separate policy/design work. Do not bypass validation.

## Deployment and per-merchant onboarding

Apply universal-payments.sql after network-operations.sql on a backed-up database in an approved maintenance window, only with no active deliveries. It intentionally aborts if an active delivery exists. Historical records remain unverified, never fabricated as paid. Deploy matching frontend and functions together, keep intake disabled while checking tenant boundaries, then enable only owner-approved merchants with verified pickup, staff credentials, route quotes, fee/tax handling and confirmed test payments. Fixture data and database tests must never run on production. Cookie Paradise still requires its checkout fee configuration; Mi Tierra POS is to be identified; other merchants require independent onboarding. No new merchant activation is implied by this code.

Run the existing HOC delivery network proof using the trusted homegrown runner described in README.md; its database proof includes the five-merchant payment suite. No new hosted CI jobs are required.

## Price rule on merchant tablets

Each merchant row has a `price_version`. Every merchant starts on `v1`, the older $5 to $10 rule. An operator can move one merchant to `v2`, the approved rule: $6 up to 2 miles, rising to $15 at 7.5 miles, plus the $1 HOC fee. Apply `supabase/merchant-price-v2.sql` after `driver-tips.sql`. Applying it changes no price.

The tablet server uses the same route lookup and price function as HOC Pay (`netlify/lib/hoc-route.mjs`, `app/delivery-pricing.mjs`), and the database checks the fee again with `hoc_driver_fee_v2`. Addresses over 7.5 miles are refused. The message says whether the address is in the closed $20 scheduled tier or beyond 10 miles.

Still missing on this path: a separate tip, signed proof of payment, and a refund step. Do not collect tips through the tablet until the tip has its own field.
