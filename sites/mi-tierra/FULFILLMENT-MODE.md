# Who delivers, and where the money goes

**Draft for owner approval. Nothing uses this file's rules yet. It changes no payment, price, driver or order.**

It works for any independent merchant: food, flowers, gifts, repairs. It knows a merchant, an order and a driver type, and nothing about menus.

## The rule

Every order gets one driver type **before the customer pays**, and it is locked once they pay.

| Merchant setting | Merchant says yes in time | Merchant says no, or nothing |
| --- | --- | --- |
| HOC drivers only | HOC driver | HOC driver |
| Own drivers only | Merchant driver | No delivery offered |
| Hybrid | Merchant driver | HOC driver, if one is ready |

If no driver of the right type is ready, checkout does not offer delivery. Items that are not classified as ordinary stop every route.

## Where each part goes

The merchant's own account makes the whole charge. HOC receives only the application fee.

| Part of the total | HOC driver | Merchant driver |
| --- | --- | --- |
| Items and tax | Merchant | Merchant |
| Delivery fee | HOC, owed to the HOC driver | Merchant |
| Tip | HOC, owed to the HOC driver | Merchant, owed to its own driver |
| Platform fee, $1 | HOC | HOC |
| HOC driver earning | One per order | None |

Example: $30.00 items, $2.10 tax, $10.50 delivery, $5.00 tip and $1.00 platform fee make $48.60 on both routes. HOC receives $16.50 with an HOC driver and $1.00 with a merchant driver.

HOC cannot see whether a merchant passed a tip on. The merchant agreement must require it, and the tip needs its own line in the merchant's records.

## Refunds and retries

- **Tip only:** the customer gets the tip back. HOC returns it only if HOC received it.
- **Everything, before delivery:** the customer gets the full total back and HOC returns its whole share.
- **Everything, after delivery:** stops for a person until the owner decides who pays.
- **Retry:** compares with what the provider already shows and moves only what is missing.

## Difference from the hybrid rule in PR 259

PR 259 gives the merchant's drivers a few minutes **after** payment, then opens the order to HOC drivers if the merchant separately funds the fee. This draft asks the merchant **before** payment, so there is no money to chase later. Only one of the two should be built.

## Owner decisions needed

1. Hybrid: ask the merchant before payment (this draft), or allow overflow after payment (PR 259)?
2. Does the $1 platform fee apply when the merchant's own driver delivers?
3. With a merchant driver, who sets the delivery price: HOC's distance price or the merchant?
4. How long does a merchant have to answer before checkout?
5. If the merchant's driver falls through after payment: refund and order again, or may HOC step in, and who pays?
6. After delivery, who pays for a full refund, and does the driver keep the fee and tip?

## Before it could be used

Approval of the answers above, a stored and locked driver type on the quote and order, payment and refund code that reads it, dispatch that obeys it, one earning per order in the database, and trusted CI on the combined code.
