# Weekly scorecard and shift planner

**Draft. Nothing is switched on, and nobody has been given access.** It reads records that already exist and adds no customer data.

## Weekly numbers

`hoc_weekly_scorecard(monday)` is for the network operator only. Weeks run Monday to Sunday, Columbus time.

| Number | Where it comes from |
| --- | --- |
| Paid orders | Verified payment receipts. They stay after the 30 day customer cleanup. |
| HOC fees charged | $1 for each paid order |
| HOC fees earned | Completed deliveries that week |
| Completion rate | Orders paid that week that were delivered, out of those delivered, returned or cancelled |
| Driver hours and miles | What each driver entered, plus tracked trips |
| Owner's share of deliveries | The driver number marked as the owner |
| HOC refunds | The HOC Pay ledger |
| Processing cost | Entered by the operator from real statements |

- **Sandbox orders never count as real orders.** They have their own report. After `test-money.sql` the report reads the side stored with each payment, and only hours, miles and costs marked for that side. Any that are not marked make the figures that need them unknown.
- **Unknown stays unknown.** Missing hours, miles, processing costs or refunds are listed as missing, never shown as zero.
- Orders paid at a merchant's register have no refund record here, and the scorecard says so.
- Read each week's outcome before the 30 day customer cleanup. After that, an undelivered order shows as unknown.
- Hours and miles are for the whole week. They are not split between real and sandbox orders.

## Milestone check

Four finished weeks in a row, each with at least 250 real paid orders and no deliveries by the owner. A skipped week, a sandbox week or an unknown owner share breaks the run.

## Planner

`app/weekly-scorecard.mjs` plans hours and shifts from numbers someone types in, and marks every result as an assumption. Example: 250 orders at 1.25 deliveries per hour is 200 hours. A 15% buffer makes 230 hours, or 28.75 each for 8 drivers. Replace 1.25 with the measured rate once real weeks exist.

The shift plan never exceeds a driver's limit, uses only shifts they offered, and shows gaps. It leaves the owner out unless asked.

## Before use

Apply `supabase/weekly-scorecard.sql` after `hoc-pay.sql`, with owner approval. Driver numbers are added by the database owner after each driver is approved. Names never go in that table.
