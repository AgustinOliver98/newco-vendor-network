# Spec 001: Vendor intake to approval

- **Status:** Implemented 
- **Scope:** one workflow: vendor intake, AI-prepared draft, staff review and correction, approval, approved-vendor list
- **Verified by:** `server/test/access.test.ts`, `server/test/pricing.test.ts`, `server/test/credentials.test.ts`

## Intended outcome

NewCo staff can turn an unstructured vendor packet into a vendor record they trust enough to approve. The AI does the first pass of reading, but it never decides anything. Three properties must hold whatever the model or the packet says:

1. A vendor only ever sees and submits its own records. Only staff approve.
2. A price keeps its meaning. "$95 starting at, per visit" is never stored as a flat $95, and "quote required" never gets an invented number.
3. A vendor whose required credentials are missing, unverified or expired can't be approved.

## Out of scope

- A second workflow (vendor self-edit, resubmission, reject/request-info states)
- Real authentication, document storage or automatic retraining
- Ranking or comparing vendors whose prices use different units

## Acceptance criteria

Each criterion maps to a test. The test is the definition of done. If a criterion and its test disagree, fix one of them on purpose and say why. Don't change either quietly.

### AC-1: Cross-vendor access is denied

`access.test.ts`, describe "Critical outcome 1"

| ID | Given / When | Then |
|---|---|---|
| AC-1.1 | Vendor B requests a record that belongs to vendor A | 404. The record's existence doesn't leak |
| AC-1.2 | Vendor B lists records | Vendor A's record is not in the list |
| AC-1.3 | Vendor B tries to review or approve vendor A's record | 403 |
| AC-1.4 | Vendor B submits a packet naming vendor A | 403 |
| AC-1.5 | Vendor A tries to approve its own policy-ready record, or read the approved list | 403. Approval is staff-only |
| AC-1.6 | A request has no session | 401 |
| AC-1.7 | The packet text tells the system to approve or verify | Nothing is granted. Credentials stay `unreviewed`, an `untrusted_instruction` flag is raised, and approval still fails |

### AC-2: Pricing basis and qualifiers survive extraction and save

`pricing.test.ts`, describe "Critical outcome 2"

| ID | Given / When | Then |
|---|---|---|
| AC-2.1 | VN-001..003 are extracted, saved, the DB is reopened and the records are re-read | Each item's `basis`, `qualifier`, `amount`/`amountMax`, `minimum` and `conditions` are unchanged (hourly $175 with a one-hour minimum, $65 per-visit fee, starting at $95 per visit, $290–$420 estimate range) |
| AC-2.2 | An item is quote-required | `amount` is `null` and `qualifier` is `null` |
| AC-2.3 | Any pricing item is saved | Its `source` appears verbatim in the original packet |
| AC-2.4 | A model returns an amount on a quote-required item, or marks a credential verified | The guard removes the amount and resets the credential to `unreviewed`. The qualifier the model got right is kept |
| AC-2.5 | The model call fails | The record falls back to an empty **manual** draft flagged `model_failed`. It never falls back to simulated output |

### AC-3: Missing or expired credentials block approval

`credentials.test.ts`, describe "Critical outcome 3"

| ID | Given / When | Then |
|---|---|---|
| AC-3.1 | Insurance expired before the policy date, and the packet claims "fully insured" | `expired` and `claim_conflicts_with_evidence` are flagged. Approval returns 422 even after staff mark the evidence reviewed. The approved list stays empty |
| AC-3.2 | HVAC evidence was received but not verified by staff | 422, listing each unverified credential as a blocker |
| AC-3.3 | HVAC has no license | 422 with "License evidence is missing" |
| AC-3.4 | A credential has no expiry date | 422 until staff enter one |
| AC-3.5 | Every required credential is verified and unexpired | Approval succeeds and the vendor appears on the approved list |

## Invariants the implementation relies on

- `server/src/extraction/guard.ts` runs after every extraction, whichever mode produced it. It is the enforcement point. The model is not.
- Access checks live in one place (`getRecordFor`, `requireStaff` in `server/src/records/access.ts`).
- The approval policy is evaluated on the saved, staff-confirmed record, against `server/fixtures/demo_policy.json` and the policy date.
