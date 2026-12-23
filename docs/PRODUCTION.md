# Production preparation — 3.7

The current public Site and staff evaluation remain fictional-data environments.
The new Operations screen reports configuration and operating evidence; it never
certifies production readiness. Completing the controls below does not itself
establish medical accuracy, legal correctness or compliance.

## Implemented controls

- Authenticated service worker: `POST /api/service/worker`, with a dedicated
  server-only bearer `OPERATIONS_SECRET`. No identity, role, tenant or arbitrary
  job can be supplied by the caller. Its scope is `STAFF_TENANT`. Actions are
  `tick`, `snapshot`, and `monitor`. Automatic processing respects Assist mode
  and retains the existing intake, medical verification and attorney gates.
- Operations shows the last worker heartbeat, dead jobs and jobs overdue by five
  minutes. `monitor` stores a data-free health summary. External alert delivery
  still needs a firm-selected destination; no email or messaging is sent.
- Administrator-only matter snapshots capture D1 rows in one transaction, copy
  each immutable original PDF, verify its SHA-256, and write the manifest last.
  Only completed manifests are listed. Exports are authenticated NDJSON streams.
  Neither staff authentication tokens nor provider keys enter a snapshot.
- An offline restore tool creates a NEW SQLite database and PDF directory,
  validates hashes, matter/tenant boundaries, foreign keys and database integrity,
  and writes a verification report. It refuses to overwrite any directory and
  never connects to a live service or runs queued work.
- Administrator preservation holds and retention preview are audited. No records
  are deleted. A firm-approved `RETENTION_DAYS` value only controls the preview.
- Production PDF uploads fail closed unless an approved scanner returns a clean
  verdict bound to the exact SHA-256. The scanner receives the complete PDF and
  therefore requires a firm-approved destination and processing terms. Scanner
  failures store no document. Legacy unscanned documents block production drafting
  and export. PDF extraction also rejects embedded attachments and JavaScript.
- A fixed Google Gemini relay is prepared for Singapore. It requires HMAC-signed
  requests with a two-minute freshness window and a one-use nonce, restricts the
  model and Google destination, bounds requests, and enforces a 1,500-attempt daily
  ceiling. The application's lower public-demo quota remains enforced. There is
  no arbitrary URL forwarding, Google key forwarding, prompt persistence or
  prompt logging. Vault stores its key; a private table stores nonce/time only.

## Background processing deployment

The separate CasePilot Supabase project can run `pg_cron` + `pg_net`. See
`infra/supabase/operations.sql` and `infra/supabase/schedules.sql`. Store the
worker token in Vault and in Sites runtime secrets, never SQL source or a schedule
prompt. Schedule one worker tick per minute, one eligible matter snapshot per
hour, and monitoring every five minutes. Hourly snapshots rotate through matters
that have not been copied within 24 hours; this is NOT a firm-wide daily backup
guarantee. Throughput and recovery objectives must be sized for the firm's load.

Scope is only the signed-in staff tenant. Anonymous public demonstrations are
not automatically processed or copied. Deploying the endpoint does not activate
a scheduler; verify its authenticated request and subsequent D1 heartbeat. Check
the pg_net HTTP response as well as the cron run, because cron success only proves
that a request was queued. Treat a heartbeat older than three minutes as stale.

## Recovery drill

1. As administrator, select a fictional matter, open Operations, create a recovery
   copy and download its recovery file.
2. Run `node scripts/restore-snapshot.mjs /absolute/snapshot.ndjson /absolute/NEW-directory`.
3. Inspect `verification.json`, the recovered PDF files and `recovery.sqlite`.
   Compare known source totals and quotations. Store confidential exports only in
   the firm's approved encrypted location.

Copies in the same R2 bucket protect against some accidental application changes;
they do NOT protect against bucket deletion, administrator compromise or loss of
the hosting account. A complete disaster plan additionally needs independent D1
and R2 exports, staff membership configuration, unsubmitted intake, automation
state, Supabase Auth recovery, separate credentials, retention and a tested restore
into a replacement environment. Matter snapshots do not claim those capabilities.

## Remaining owner/firm steps

1. Privately configure the missing Supabase backend key; invite the first admin;
   the owner chooses their own password. Verify real admin, staff and attorney
   sessions, invitations, recovery email and revocation. Configure custom SMTP
   before depending on recovery for addresses outside the Supabase organization.
2. Approve/activate the regional relay and worker credential destinations, then
   run hosted fictional live-intake, medical and draft checks. Successful Gemini
   requests do not prove paid-service status or firm approval.
3. Confirm the Gemini project uses the appropriate paid service and approve the
   provider/hosting data terms. Google's unpaid-service terms prohibit sensitive,
   confidential and personal data. Never send client records merely to test access.
4. Select and verify a malware scanner and reviewed OCR process. Evaluate ordinary
   firm documents, duplicates, partial scans, incorrect dates and conflicting
   invoices against human-created reference answers.
5. Establish independent backups, restore objectives, retention/holds, incident
   owners and alert delivery; complete an independent security/accessibility review.
6. Run one-attorney/one-staff supervised acceptance testing. Verify legal source
   applicability and current treatment using the firm's approved research tools.
   Only then approve real-data onboarding and production tenant/intake alignment.

## Primary technical references

- [Supabase regional invocation](https://supabase.com/docs/guides/functions/regional-invocation)
- [Supabase database connections](https://supabase.com/docs/guides/functions/connect-to-postgres)
- [Supabase cron](https://supabase.com/docs/guides/cron/quickstart)
- [Supabase Vault](https://supabase.com/docs/guides/database/vault)
- [Gemini regions](https://ai.google.dev/gemini-api/docs/available-regions)
- [Gemini terms](https://aistudio.google.com/docs/terms)

## Dependency maintenance

The November 16 audit identified six production dependency findings. Patched
versions include Next.js 16.4.6, Zod 4.6.7 and sharp 0.35.5, plus compatible
transitive fixes. The Zod 4 record API migration is included. The resulting
`npm audit --omit=dev` reports zero known production findings; this is a dated
registry check, not an independent application security assessment. All 98
Cloudflare tests pass against the patched dependencies. The portable suite passes
97 checks and skips the one test that requires a real Cloudflare runtime.

[Zod migration](https://zod.dev/v4/changelog) ·
[Zod advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) ·
[Next.js/sharp advisory](https://github.com/advisories/GHSA-2464-fhr4-w9xw)
