# Who delivered, and who gets paid

**Draft for owner approval. Nothing uses these rules. They change no payment, price, driver or order, and every release hold stays.**

This adds order records around the hybrid rule in PR 259. It does not replace that rule. It works for any independent merchant and knows nothing about menus.

1. **Before checkout:** the price and funding terms freeze. The customer's price never changes later.
2. **Before each assignment:** the actual driver type, HOC or merchant, is recorded for that attempt. The row is never edited. A reassignment adds a new one.
3. **At handoff:** only the driver who finished the final attempt is paid, once.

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

## Owner decisions needed

1. Does the $1 fee apply when the merchant's own driver delivers? PR 259 assumes yes, and so does this.
2. How does a merchant send overflow funding, and what proves it arrived?
3. After delivery, who pays for a refund, and does the driver keep the fee and tip?
4. What proof does the merchant agreement require that its driver received the tip?
