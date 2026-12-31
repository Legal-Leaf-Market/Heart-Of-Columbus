# Driver coverage evidence (draft; activation blocked)

Additive to the multi-driver foundation. No grants, production migration, payment changes, legal conclusions, or insurer notifications. Do not apply to production until separately authorized.

## Evidence model
Indiana IC 8-2.1-19.3 distinguishes availability and service periods; online status and claim alone do not prove a vehicle is operating. The service period can start on the way to pickup and may extend through return of goods. Preserve raw observed presence, claim, custody and driver-attested milestones independently. Server timestamps are receipt timestamps, not independent verification of actual vehicle motion. Never infer an exact physical start/end from an online lease expiring. UI must support safe parked check-ins, clear offline-gap behavior, corrections as additional evidence (not rewriting rows), and return/cancellation workflows. No attestations are fabricated by this migration.

The operator-only incident export returns an incident-centered ±12-hour window plus preceding observations; it flags incomplete historical/future windows. It is an evidence packet, not a coverage determination or a 24-hour retention period. The last observation per kind is context, not a complete reconstruction of older batches. Review and extend boundary evidence, revocation/incident correction workflow, export access controls/rate limits, retention and legal hold, and secure backups before activation. Database-owner DDL and backup operators remain trusted; SQL triggers are append-only protections against ordinary DML, not WORM storage or tamper-proof cryptography. Driver UUIDs are sensitive access-controlled identifiers, even without contact details.

## Trips and corrections
One service start covers a trip, which can hold several orders, and names the order it began with. Arrivals are per order. A trip can end when the driver holds no picked up or failed goods and no longer holds the order it began with. If an operator takes that order back, the trip must end before another arrival. A late or missed statement goes in a separate append-only correction with its own stated time and a reason code, written by the driver or, when access was removed, by an operator. Corrections never change the original rows, never reopen or close a live trip, and are exported beside them. Removed access and recovery reasons are recorded as observations.

## Release gates
- Indiana counsel: classification, written agreement, voluntary hours, in-app dispatch, applicable DNC rules; separate review for courier services.
- Commercial insurance broker: available-period limits, active service-period $1 million liability per incident under IC 8-2.1-19.3-3, policy applicability, written coverage/exclusion disclosures, proof of coverage, and incident retention requirements. No assumption personal auto coverage is sufficient.
- CPA: merchant taxability/marketplace facilitator status, principal-agent and gross/net presentation, clearing, separate tips, driver payables, refund/reversal policy, settlement reconciliations and tax reporting. Do not treat processor authorization as completed delivery revenue.
- Privacy: signed driver documentation, restricted records storage; no licensing, insurance records, tax IDs, customer photos or secrets in source control.
- Integration: add to disposable SQL suite; verify concurrency, presence revocation, delayed/offline evidence, multi-order batches, active custody recovery and incident exports; implement UI and safe retry policy; trusted homegrown CI and review on exact final head.

## Test
Apply existing multi-driver disposable test suite then this migration and tests/db/driver-coverage-audit.sql using psql ON_ERROR_STOP. The proof is synthetic and rolls back. No tests run against production. Draft SQL is unexecuted until a trusted disposable PostgreSQL runner is available.
