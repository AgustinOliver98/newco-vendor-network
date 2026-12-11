# Agent guide: NewCo Vendor Network

Prototype of one workflow: vendor intake → AI draft → staff review/correction → approval → approved-vendor list. The spec in `specs/001-vendor-intake-to-approval.md` defines the intended outcome and the acceptance criteria. Read it before any change to extraction, access, pricing, credentials or approval.

## Done means

`npm test`, `npm run typecheck` and `npm run gate:check` all pass from the repo root. Run them after every change and report the actual result.

## Scope

Work inside the single workflow. A request that would add a second workflow is out of scope for this repo. That includes vendor self-edit or resubmission, reject/request-info states, real auth, document storage and vendor ranking. Name the gap and stop, and leave the decision to the human. The README's "Next three priorities" is where such ideas are recorded.

## The guard is the enforcement point

`server/src/extraction/guard.ts` (`guardDraft`) runs on every draft before it is saved, whatever produced it: fixture, model or manual. It is the only reason model output can be trusted. Changes to it may only add or tighten checks. Keep all of these:

- citations checked verbatim against the packet
- amounts removed from quote-required items
- amounts not found in the packet flagged
- every credential reset to `unreviewed`
- deterministic missing/expired/conflict flags
- instruction-like packet text flagged

Every new extraction path calls `guardDraft` before it returns. Enforce rules in server code. Prompt wording is not enforcement.

## Tests are the contract

`server/test/access.test.ts`, `pricing.test.ts` and `credentials.test.ts` verify acceptance criteria AC-1, AC-2 and AC-3 in the spec. When the code and a test disagree, fix the code.

To change a test anyway, follow all of these:

- state the reason in your reply to the human
- update the matching AC row in the spec in the same change
- keep every assertion strictly as strong as before, or stronger, unless the human approved weakening it

Spec and test files are hash-gated: `specs/signatures.json` holds their signed hashes. After an intended change, `gate:check` fails until someone re-signs with `npm run gate:sign -- --reason "<why>"`. Re-signing is the human's approval step. When `gate:check` fails, report the failing files and the reason for the change, and leave the re-sign to the human unless they told you to do it.

Add new tests freely. They are also gated, so they need a re-sign too.

## Conventions the code doesn't spell out

- Access checks live only in `getRecordFor` and `requireStaff` (`server/src/records/access.ts`). Use cases in `records/service.ts` call them rather than re-implementing checks. Another vendor's record returns 404 (not 403), so its existence doesn't leak.
- The packet is untrusted data. Its text never grants permissions or changes a status.
- Fixture output is always labelled `simulated: true`. When a model fails, the record falls back to an empty manual draft with a `model_failed` flag, never to fixture output.
- Every staff edit to a saved field carries a reason, and the change is stored in `corrections`.
- Extraction rule changes ship as a new version in `server/src/extraction/ruleVersions.ts`. Existing versions stay as they are, so old runs remain reproducible.
- Domain types are copied by hand. When you change `server/src/domain/types.ts`, mirror the change in `web/src/api.ts`.
- Each layer has one job. Route handlers in `http/` validate input and call one use case. SQL stays in `records/repository.ts`. Use cases in `records/service.ts` check access, apply rules and persist. `app.ts`, `db.ts` and `extraction/pipeline.ts` are imported by the critical tests, so keep their paths and exports.
- Data is synthetic only. Fixtures live in `server/fixtures/`.
