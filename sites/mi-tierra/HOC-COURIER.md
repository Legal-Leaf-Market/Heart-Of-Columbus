# HOC Business + HOC Courier: follow-up lane

## Product direction
Build repeat office relationships through restaurant delivery, then offer corporate accounts for scheduled lunches, catering, point-to-point delivery of sealed business documents, legal/administrative packets and eligible small parcels. Keep restaurant food sales with the merchant. Courier is distinct from restaurant delivery and has separate service eligibility, quotes, privacy, proof-of-delivery and accounting. Start with named corporate contacts and vetted drivers; no public confidential job announcements or automatic upsell messaging.

Suggested follow-up pitch: "We already deliver lunch to your team through Heart of Columbus. If you ever need a local, scheduled or urgent courier for confidential paperwork, signed documents or business parcels, we're building a dedicated NDA-backed service using the same local drivers. Would you like to discuss a business account?"

## Reuse Private Line Courier, not a replacement
The Library file `Legal-Leaf-Market-Internal-Delivery-Handoff.md` describes existing Private Line Courier. Source verification: `Legal-Leaf-Market/messaging` main `setup-courier.sql` blob d51cbdac435d743f7bebad2f1b484be292ffe0e6 and `messaging/courier.js` blob 98e7a51e12dcf5e7011faf4dec0f3cc2ce4f5345.
- Existing building blocks: organizations/members, NDA versions and acceptance, quote/dispatch, named driver or offer, ordered stops, activity events, notifications, GPS, blind cargo and proof of receipt.
- Reuse the existing code/contracts after security review. Do not merge the private messaging user directory or duplicate production customer records. Keep the two backend security boundaries intact; use a narrow authenticated service integration or shared typed contract, with independent identity mapping and revocable access.
- The current courier RPCs have role-based logic and dispatch visibility; audit every read, write, stop, attachment, tracking and notification path (including dispatcher breadth) before corporate rollout. Enforce NDA/current authorization on every courier-specific action, no confidential details until direct assignment/claim. Signed NDA is not by itself a security guarantee.
- Do not repurpose the Legal Leaf staff-only retail flow, expose its data or relax its no-carry policy. No regulated goods, cash, hazardous materials or unsupported cargo in the corporate pilot; require approved terms, insurance and eligibility review ahead of real work. Do not claim special regulatory, legal, medical or security certifications.

## Shared architecture seams
| Domain | Shared capability | Service-specific rule |
| --- | --- | --- |
| Fleet | Driver account, availability, assigned work, mileage, proof events | NDA eligibility and restricted corporate jobs |
| Intake | Unique external reference, request retry, pickup/dropoff windows | Merchant payment receipt gate vs courier quote/approved corporate order |
| Queue | Read-only minimal offer, atomically assigned driver | Named assignment by default for confidential work; source system remains canonical |
| Financials | Whole-cent sourceRef/sourceId, merchant/client and driver dimensions | `serviceLine` dimension: restaurant_delivery, corporate_food, confidential_courier; confirmed account mapping before posting |
| Accounting | Crossroads Books GL, AR, source idempotency, bank match, payable/settlement and close | Restaurant food revenue does not enter HOC books; courier fee billed by HOC and separately evaluated for recognition |
| Data | Least privilege, audited custody, cancellation/exception history | NDA versions, named recipient, restricted evidence/retention; no document contents in push, logs or accounting exports |

## Next implementation slice (after multi-driver + HOC Pay validation)
1. Inventory current Private Line test coverage and exact production/preview deployments; pin integration contract and create isolated synthetic corporate organization.
2. Connect read-only courier assignments to the HOC driver dashboard through a service boundary with explicit identity binding, stable source references and no duplicate job creation. No confidential information in generic HOC offers. Do not use shared service keys in clients.
3. Build dispatch and driver actions with authoritative custody and NDA gating in Private Line, explicit failed/retry/return handling; use HOC fleet presence only as a hint.
4. Add corporate account and quote approval, invoice source feed, and reporting service line to Crossroads Books' existing accrual/AR and payout matching workflows. Do not build a new GL. Validate source reconciliation and period close; preserve owner-vs-driver treatment decisions and separate actual settlement from earnings.
5. Validate two-driver mixed service scenarios, access revocation, lost device, wrong recipient, failed handoff, idempotent completion, notification privacy, customer/restaurant account isolation and no change to restaurant payment safeguards. Run homegrown CI. Only then propose a real corporate pilot and terms for approval.

This is an integration roadmap, not a live service or signed agreement. No existing Private Line production settings or credentials changed.
