# Who delivered, and who gets paid

**Draft for owner approval. Nothing uses these rules. They change no payment, price, driver or order, and every release hold stays.**

This adds order records around the hybrid rule in PR 259. It does not replace that rule. It works for any independent merchant and knows nothing about menus.

1. **Before checkout:** the price and funding terms freeze. The customer's price never changes later.
2. **Before each assignment:** the actual driver type, HOC or merchant, is recorded for that attempt. The row is never edited. A reassignment adds a new one.
3. **At handoff:** only the driver who finished the final attempt is paid, once.

## The $1 fee: decided

The owner decided this on December 29, 2026:

- The **customer** pays a flat $1 HOC software fee. It is its own line at checkout, on top of items, tax, delivery and any tip.
- It is charged **once per order**, whoever drives. Never per item, driver, assignment or retry.
- HOC takes **no commission** from item sales, and no item money pays the $1.
- Do not advertise that a merchant keeps 100% after costs. Card processing fees, tax, refunds and other real costs still apply. See the proposed defaults below.

The money stays in separate buckets: items, tax, delivery, tip and the HOC fee. Existing rules for when the $1 counts as earned, and for refunds, are unchanged.

## Routes

| Merchant setting | Who may deliver | HOC receives at checkout |
| --- | --- | --- |
| HOC pool | HOC drivers | Delivery fee, tip and $1 |
| In-house | That merchant's drivers | $1 |
| Hybrid | Merchant's drivers first, for 3 to 5 minutes (4 by default). Then HOC drivers, only if the merchant has sent HOC this order's exact delivery fee and tip. | $1 |

Example: $30.00 items, $2.10 tax, $10.50 delivery, $5.00 tip and $1.00 HOC fee make $48.60 on every route.

| Finished by | HOC driver is paid | Merchant keeps | HOC keeps |
| --- | --- | --- | --- |
| HOC driver, pool | $15.50 | Items and tax | $1.00 |
| Merchant driver | Nothing | Items, tax, $10.50 delivery, and the $5.00 tip it owes its driver | $1.00 |
| HOC driver, funded hybrid | $15.50, from the merchant's payment to HOC | Items and tax | $1.00 |

If a merchant funded overflow and its own driver finished anyway, the record shows the $15.50 to return.

## Refunds and retries

- A tip refund comes from whoever holds the tip.
- A full refund before delivery returns every amount HOC received, including overflow funding.
- A retry moves only what is still missing. Partial amounts that do not match stop for a person.
- After delivery, full refunds stop for a person on every route. So do tip refunds for in-house and hybrid orders.

- A tip refunded before handoff is not paid to any driver, and overflow funding is netted once. A half finished refund stops the settlement for review.

## Checks on saved records

Every saved assignment, funding, refund and settlement record must match this order, merchant and quote, or the rule refuses it. Unknown driver types, gaps, repeated attempts and backward times are refused too. This catches mix ups, not forgery, so the server must read each record from the database itself.

## Needed in the database before any wiring

- One settlement row per order, enforced by a unique key and written in the same transaction as the handoff.
- One assignment row per order and attempt, append only.
- Each funding evidence number used once, enforced by a unique key across all orders.
- Assignment, refund and settlement all lock the same order row first, and use the database clock.
- Race tests with two real sessions: two settlements at once, a refund against a handoff, and one piece of evidence used for two orders.

## Proposed pilot defaults

The owner approved these on December 29, 2026 for **draft code and tests only**. They are not signed merchant terms, legal or tax advice, or permission to take live payments. The first four still need lawyer, accountant and merchant review. The rules are in `app/pilot-defaults.mjs` and nothing uses them.

1. **Who delivers:** HOC drivers only in January. Later, an HOC driver covers for a merchant only after HOC has verified receipt of that order's delivery fee and tip.
2. **Refund after delivery:** the documented cause decides who pays. The customer is not kept waiting while that is settled. A completed driver keeps the fee and tip. Suspicion changes nothing. Only fraud confirmed by a named reviewer can be recovered, and a person must act on it.
3. **Merchant driver tips:** the route stays closed until the merchant has signed a commitment and last month's tip report has been checked. In the first month, a checked practice report with no orders counts.
4. **Card processing fees:** the merchant pays only with a written agreement. Each order is reconciled to the actual fee. A missing fee is shown as missing, never estimated. HOC takes no commission or hidden deduction.
5. **Payments:** merchant owned payments first, after every readiness check. HOC Pay is sandbox only. Passing every check means ready for the owner to decide, never switched on.

### Still open

- Does the customer's $1 come back in a full refund after delivery when the merchant caused the problem? The draft makes the merchant cover the refund and leaves HOC's fee in place.
- How does HOC pay a merchant back when HOC caused the problem and the refund is more than the fees HOC received?
- How long does a customer wait for a refund, and who approves it?
- Who reviews suspected fraud, and what can a driver appeal?
