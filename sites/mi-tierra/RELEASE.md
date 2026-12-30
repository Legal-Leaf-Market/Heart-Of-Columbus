# Database release

Adds the files below to a database that already has everything `main` has. Nothing here switches a shop, payment or driver on. The owner approves the release, and one person runs it.

The hosted database has not been checked from this repository. The rehearsal in `tests/db/release-rehearsal.mjs` runs every step on a disposable copy of what `main` installs, including the way back.

## Order
Listed in `supabase/release-order.txt`. Each file needs the ones above it.

| | File | Adds | Stops itself when |
| --- | --- | --- | --- |
| 1 | multi-driver.sql | More than one driver, each order owned by one | An order is out with a driver |
| 2 | scheduled-dispatch.sql | Longer scheduled trips, off | |
| 3 | driver-coverage-audit.sql | Driver coverage record | An order is out with a driver |
| 4 | merchant-dispatch-modes.sql | In house drivers, held off | |
| 5 | hoc-pricing.sql | Price rule 2, unused until a shop is moved | |
| 6 | hoc-pay.sql | HOC Pay sandbox and the ledger, off | |
| 7 | weekly-scorecard.sql | Weekly numbers for the operator | |
| 8 | driver-tips.sql | Tips on the driver page | |
| 9 | merchant-price-v2.sql | Price rule per shop, all stay on rule 1 | |
| 10 | merchant-paid-proof.sql | Signed payment notices, off, real ones locked | |
| 11 | test-money.sql | Test money kept apart from real money | A ledger entry cannot be proved test or real |
| 12 | shop-payments.sql | What each shop owes and has paid | |

## Before
1. Run `supabase/release-preflight.sql`. It only reads. Every `stop` line must be 0 or absent. A `missing` line means an earlier file must go in first. Look at every `review` line.
2. The push alert functions on the hosted database are not in this repository. The preflight lists them, and any function that differs from the repository. If a differing function is one these files replace, stop and merge the two versions first.
3. Pick a quiet time with no delivery out. Take drivers offline and leave online delivery off.
4. Take your own snapshot of the `public` and `mt_private` schemas and keep it off GitHub, it holds customer details. Do not rely on the hosting plan having a backup. Restore it once into a disposable database and compare.

```bash
pg_dump "$HOC_DATABASE_URL" --schema=public --schema=mt_private --file=hoc-before.sql
```

## Apply
One transaction, so all twelve files go in or none do. Run it as the database owner.

```bash
bash supabase/release-bundle.sh > hoc-release.sql
```

```bash
psql "$HOC_DATABASE_URL" --file=hoc-release.sql
```

If it reports an error nothing was changed. Do not run single files to get past it.

## After
1. Run `supabase/release-verify.sql`. Every `must be zero` line must be 0. Each `check` line must match the count from before.
2. The pages that are live now keep working on the new database. Miles, hours, expenses and costs saved from an old page are kept but marked neither real nor test. Publish the matching site and functions in the same quiet time.
3. Sign in once as staff, driver and operator. Confirm that a driver cannot open the operator page and that online delivery is still off.
4. Leave every setting as it is. Turning on a shop is a separate decision.

## Way back
Only before new orders are taken. After that a restore would lose them, so fix forward instead.

1. If the preflight listed a publication, a trigger elsewhere, or an extension other than pgcrypto, plan how to put it back. The restore removes it.
2. Build and run the restore. It replaces both schemas in one transaction.

```bash
bash supabase/release-rollback.sh hoc-before.sql > hoc-back.sql
```

```bash
psql "$HOC_DATABASE_URL" --file=hoc-back.sql
```

3. Publish the earlier site again.
4. Compare with the counts from the first preflight.
