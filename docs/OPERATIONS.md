# Operations runbook

Version 3.7 adds service-worker processing, recovery copies, offline restoration, production upload scanning, preservation holds and retention preview. See `PRODUCTION.md` for the current controls and activation procedure. Older console-only descriptions below apply when the service is not configured.

## Demo and production modes

The hosted demo uses `APP_MODE=demo` and `PUBLIC_DEMO=true`, with a server-only `DEMO_SESSION_SECRET`. It is public and requires no sign-in. Each visitor receives a signed seven-day cookie and a separate `public-demo:<random ID>` workspace. Role headers simulate Staff, Attorney and Admin only in that fictional workspace. Existing authenticated demo records remain separate. Without public-demo mode, legacy authenticated demos use `demo:<site user ID>` tenants. Cookie expiry does not delete stored demo data; configure retention before operational use. Public live AI is capped at 100 provider attempts per UTC day across all visitors; offline processing remains available.

For operational adoption, configure `APP_MODE=production` and provision active `members` rows with a stable Sites user ID, the intended tenant ID, and one of `staff`, `attorney`, `admin`. The application does not self-promote the first visitor. Demo endpoints fail closed. Admin is not an attorney: admin access alone cannot approve a draft. Provisioning must be done through an authorized administration process; membership changes must be separately audited by that process.

## Queue recovery

The console polls the durable queue and processes one due job per tick. Closing the console stops new ticks, not the persisted job state. Operators can use Run worker in Operations. For unattended operation, provision a trusted periodic invoker or dedicated queue consumer; that integration has not been deployed.

Workers atomically claim due jobs; each claim increments attempt and replaces the fencing token. Processing success and outputs commit atomically, conditioned on current token, running status and unexpired lease. Draft output also checks the case evidence revision. Retryable network/rate-limit/staleness failures back off. Permanent validation failures or a third failed attempt enter `dead`; an expired final-attempt lease also enters `dead`. Operators investigate before requeueing.

Use **Test retry recovery** in Operations with the selected fictional demo matter. It deliberately fails the first attempt without calling an external service, then succeeds on the next due attempt. Audit history records the transition.

## Matter AI chat

Apply all D1 migrations before enabling the updated workspace. Matter changes queue a cited Overview update, and an open Overview also checks for changes directly. The authenticated background worker processes pending matter updates on idle ticks when live AI is configured and the workspace permits unattended processing. Closely spaced changes can share one update. Failed background replies retry up to three times before waiting for a new change or a staff refresh.

Law Library uploads index the readable text of tenant-scoped PDFs for Matter AI chat. The chat also searches readable case PDFs and displays page-linked quotes for the sources it cites. Image content and scanned pages without a usable text layer require OCR before text retrieval can use them.

## Human review requests

Live intake analysis, medical extraction, draft preparation, and Matter AI can flag material uncertainty. Staff see an in-app alert and open case list while the workspace is open. The case overview records the decision question, cited context, options, tradeoffs, and the model’s independent preference scores. The scores reflect which next step the model favors and have no calibration against case outcomes.

Pending intake, extracted records, and drafts with a review request wait for a person to record a choice and rationale. Draft requests require an attorney. Once the choice is logged, reviewers use the existing intake, medical, and attorney approval steps. The recorded choice does not execute the follow-up or approve the underlying work. The case activity keeps who requested and resolved each review. These alerts use the existing items and audit tables.

## Medical review

Text-only extraction cannot read scanned pages. `ocr_required`, partial OCR warnings, invalid/encrypted PDFs and unsupported sample records block completing review. Obtain reviewed OCR or manually corrected source documents before re-uploading. Every fact is provisional until staff compare it with the original. The conflict review UI shows both amounts and cited evidence. Staff can explicitly retain the original or use the alternative source amount, with a required review note. The decision is atomic and invalidates earlier drafts. There is no automatic overwrite of conflicting amounts.

## Approval and export

Each draft carries the evidence revision used to generate it. Any new document or document review changes the evidence revision. Approval and export reject stale drafts, even if their stored status says approved. Generate a new draft and obtain a new attorney decision. Export is a user download only. No outbound delivery occurs.

## Monitoring and incident response

Operations shows queue counts, failures, provider usage, and bounded audit history. Repeated 429/5xx failures require provider quota/access inspection, then explicit retry. Error logs omit raw document/provider payloads. Audit is append-only within the application database; a database administrator is still privileged. External immutable log export, metrics retention, alert recipients and incident escalation are not configured.

Before real use: test backups and restoration of both D1 and R2; agree retention/deletion and legal-hold rules; configure malware scanning and OCR; complete load/rate-limit tests, accessibility review and independent security review; review approved provider data terms. Do not expose the app publicly to work around service access.
