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
1. Run `supabase/release-preflight.sql`. It only reads. Every `stop` line must be 0 or absent. A `missing` line means an earlier file must go in first. Look at every `review` line. Any that says `the rollback will refuse` means there is no way back until it is dealt with, so deal with it before the release.
   - Something in another schema depends on ours, however far away: take that away first, or accept that you can only fix forward.
   - An event trigger is on: read its function and every function that one calls. It also runs during the release, and could open a new table. If it is harmless, keep its `name=fingerprint` for the way back. The fingerprint covers the trigger and its own function, not the functions it calls, so read those again just before a way back.
2. The push alert functions on the hosted database are not in this repository, and its versions of `mt_driver_heartbeat`, `mt_driver_presence` and `mt_driver_set_available` differ. The release does not touch those three. The preflight says `stop` if a function it would overwrite differs. Merge the two versions first in that case.
3. Rehearse on the real structure. Save it without any rows, check it for keys, keep it off GitHub, and run it against a disposable database. All six lines must say PASS. The CI rehearsal uses a stand-in written for the test, so it does not prove the hosted functions. The file does not contain event triggers. If the preflight listed any, write them and their functions into `hosted-extra.sql` and put `--also hosted-extra.sql` after the first file. The `--state` file is the state list of the hosted database, taken like the structure. With it the rehearsal also finds anything that a restore would name or word differently, which would block the way back.

```bash
pg_dump "$HOC_DATABASE_URL" --schema-only --schema=public --schema=mt_private --file=hosted-schema.sql
```

```bash
psql "$HOC_DATABASE_URL" -X -q -f supabase/release-state.sql > hosted-state.txt
```

```bash
node tests/db/release-hosted.mjs hosted-schema.sql --state hosted-state.txt psql -h 127.0.0.1 -U postgres -d postgres
```

4. Pick a quiet time with no delivery out. Take drivers offline and leave online delivery off.
5. Take your own snapshot of the `public` and `mt_private` schemas and keep it off GitHub, it holds customer details. Do not rely on the hosting plan having a backup. Right after it save the state list, with nothing changed in between. It holds names and permissions, no rows. Without both files there is no way back. Restore the snapshot once into a disposable database and compare.

```bash
pg_dump "$HOC_DATABASE_URL" --schema=public --schema=mt_private --file=hoc-before.sql
```

```bash
psql "$HOC_DATABASE_URL" -X -q -f supabase/release-state.sql > hoc-before-state.txt
```

## Apply
One transaction, so all twelve files go in or none do. Run it as the database owner.

```bash
bash supabase/release-bundle.sh > hoc-release.sql
```

```bash
psql "$HOC_DATABASE_URL" --file=hoc-release.sql
```

If it reports an error nothing was changed. Do not run single files to get past it. A lock timeout means a phone or order was busy at that moment: run the same file again.

## After
1. Run `supabase/release-verify.sql`. Every `must be zero` line must be 0. Each `check` line must match the count from before.
2. The pages that are live now keep working on the new database. Miles, hours, expenses and costs saved from an old page are kept but marked neither real nor test. Publish the matching site and functions in the same quiet time.
3. Sign in once as staff, driver and operator. Confirm that a driver cannot open the operator page and that online delivery is still off.
4. Lock a real driver phone, send one test alert and confirm it arrives once. Go offline and confirm the shop page shows the driver offline.
5. Leave every setting as it is. Turning on a shop is a separate decision.

## Before a second driver
Alerts to more than one phone are not proved. The hosted sender may reach a single device. Check that each approved driver gets one alert per offer, and that taking the order stops the others, on real phones.

## Way back
Only before new orders are taken. After that a restore would lose them, so fix forward instead.

1. The restore refuses, and changes nothing, in these cases:
   - Something outside `public` and `mt_private` depends on what it removes. It looks at every kind of object, before it removes anything.
   - An event trigger is on that you did not name with its fingerprint.
   - It cannot give back a permission, or cannot read the snapshot with certainty.
   - The result differs from the saved state list, in an owner, a permission, row security, the wording of a row policy, a function or a missing or extra object, or anything outside changed. It checks this before it commits.

   Run the preflight again first. Lines about parts of this release being installed are expected then.
2. Build and run the restore as the database owner, in one transaction. It replaces our tables and functions. The `public` schema keeps its owner, permissions and extensions. Default permissions are set aside while it runs and put back exactly. Add each reviewed event trigger at the end of the first command as `name=fingerprint`.

```bash
bash supabase/release-rollback.sh hoc-before.sql hoc-before-state.txt > hoc-back.sql
```

```bash
psql "$HOC_DATABASE_URL" --file=hoc-back.sql
```

3. Publish the earlier site again.
4. Take the snapshot and the state list again as `hoc-after.sql` and `hoc-after-state.txt`, and compare. Both must print nothing. This also covers the rows and the exact wording of rules, defaults and views, which the restore itself does not compare. Do not skip a line that looks harmless.

```bash
diff <(grep -v '^.\(un\)\?restrict ' hoc-before.sql) <(grep -v '^.\(un\)\?restrict ' hoc-after.sql)
```

```bash
diff hoc-before-state.txt hoc-after-state.txt
```
