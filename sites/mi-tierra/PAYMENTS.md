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

## Signed payment proof on merchant tablets

Off for every merchant (`payment_proof` is `staff`). Apply `supabase/merchant-paid-proof.sql` after `merchant-price-v2.sql`. Real payments are locked shut by a database check. Only test payments can be confirmed, and opening real ones takes a new, separately approved migration.

1. Staff enter the food price after discounts, the discount, tax and tip. The server works out the route and fees. Submitting freezes every amount for 120 minutes and creates a code such as `HOC-0123456789AB`.
2. The tablet shows exact lines for the merchant's own draft order: driver delivery fee, $1.00 HOC software fee and driver tip, each with the code. The merchant then collects payment in Shopify.
3. `/api/merchant-paid` reads signed notices from that one store. The request becomes paid only when the signed paid order and a signed card payment both match the frozen amounts to the cent. A staff member cannot mark it paid. An order marked paid by hand in Shopify does not count.
4. A cancellation stops an order that has not left, and takes the offer back from drivers. So does any refund, unless the money matches refunded food lines and their tax to the cent. A failed or waiting refund counts as no money returned. The tablet lists payments that need a check. After pickup the driver keeps the fee and the tip.
5. After delivery the merchant owes the driver fee, the tip and $1.00. This is recorded and can be settled weekly with HOC Pay off.

Settings, all needed: `HOC_PAID_NOTICE_ENABLED`, `HOC_PAID_NOTICE_SECRET`, `HOC_PAID_NOTICE_SHOP`, `HOC_PAID_NOTICE_MERCHANT`. One store and one merchant only. Use the store's own signing secret, never one shared between stores.

Topics: `orders/paid`, `order_transactions/create`, `orders/cancelled`, `refunds/create`. Shopify signs only the body, so the headers are never used as proof.

Tax: the merchant decides what is taxed in its own store. Staff enter the total tax the store works out, and the paid order must show the same total. HOC gives no tax advice.

Never turn this on in the production database for testing. Test records are kept apart from real ones, as described below.

Still open before any real use: a test order from a Shopify development store to confirm the field names and topics, chargebacks, and signed refund and settlement terms. The 120 minutes is a proposed default.

## Test money and real money

Apply `supabase/test-money.sql` after `merchant-paid-proof.sql`. It turns nothing on.

- Every payment receipt, driver earning and ledger journal is stored as test or real. The database decides from the payment proof, never from the caller, and it cannot be changed later.
- A pretend card payment or a test Shopify notice makes the order a test. A payment confirmed by staff is real. After a test payment, staff cannot confirm the same order as really paid. Make a new order.
- Driver pay, the operator report, the weekly scorecard and the books export count real orders only. Test deliveries are listed beside them with their own totals.
- Miles, hours, expenses and HOC costs have no payment to decide for them, so the person saving one must choose real or test. Nothing is chosen for them, and the choice cannot be changed. To correct one, remove it and save it again.
- Entries from before the upgrade, or from an older app that does not ask, are stored as `unclassified`. They are never guessed, and they are not in the real or the test total. Any figure that needs them shows as Unknown until the driver removes them and enters them again.
- The driver is owed the delivery fee and the tip. HOC earns only its fee. A $10.50 delivery with a $5.00 tip and the $1.00 HOC fee is $15.50 for the driver, $1.00 for HOC and $16.50 owed by the merchant or collected by card.
- A refund never lowers what a driver has earned. Money HOC gives back after it was earned, or a refunded fee the driver is still owed, is listed as its own HOC cost. A tip refunded before the driver has the order is not owed.
- Every completed delivery is recorded in the ledger, whether or not HOC Pay is on. When staff confirmed the payment, the shop owes the delivery fee and the HOC fee from that moment. The operator report shows each shop's balance as "Shop owes now, driver pay included". This records a debt. It does not take or move money.
- Deliveries from before the upgrade are not filled in. The report counts them as "Deliveries not in the ledger", and a person must settle those by hand.
- The operator page has a "Shop payments to HOC" section for one shop at a time: what it owes, by week and by delivery, and the payments recorded. It works while HOC Pay is off, for network operators only, and covers real completed deliveries only. It records money the shop has already paid by check, cash or transfer. It charges nobody. Apply `supabase/shop-payments.sql` after `test-money.sql`.
- A payment can be part of the balance but never more than it. The same entry sent twice counts once, and a reference can be used once per shop. A mistake is voided, which makes the shop owe it again, and both entries stay on record. Card and bank account numbers are refused.
- The older `hoc_pay_settle` and `hoc_pay_balances` keep their own locks and stay closed while HOC Pay is off. The same reference cannot be recorded through both.
- Card orders never add to what a shop owes, even if HOC Pay is switched off after the customer paid. Staff cannot also confirm a card order by hand.
- Not decided yet: what a shop owes when it refunds a delivery that was already completed. Nothing changes the balance by itself.
- `hoc_pay_settle` and `hoc_pay_balances` use real money unless `p_test` is true. Each side can only pay off its own balance.
- Existing rows are sorted once, inside one transaction. If any old row would change in any way, if a settlement could belong to either side, or if a journal has no proof of its side, the upgrade stops and changes nothing.
- An old settlement reference stays with the side it was sorted to.
- Check production first, read only, with `supabase/test-money-preflight.sql`. It changes nothing and lists anything that would stop the upgrade, plus old deliveries with no receipt, which count as real.
- To undo it, restore the backup taken before the upgrade. Going back to the older functions alone would mix the totals again.
