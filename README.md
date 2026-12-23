# CasePilot AI — CCIA

CCIA-tailored staff application in the existing `/Users/danielmarcorafanan/Desktop/CCIA` project. This is a functioning public portfolio/demo application with production-style controls; it is not a certified deployment for handling real client files.

## Production preparation (3.7)

Operations now includes authenticated background-worker status, administrator matter recovery copies and downloads, an offline restore verifier, preservation holds, and retention preview. Production uploads require a hash-bound clean verdict from an approved malware scanner; scripts and embedded PDF attachments are rejected during extraction. A signed Singapore Gemini relay and Supabase cron configuration are included. See `docs/PRODUCTION.md` for scope, activation and the remaining firm decisions. The public demo continues to require fictional data.

## Source references for AI assistance (3.6)

Intake claims now cite intake records or client messages. Collected fields retain
original-message references and a separate client-confirmation snapshot, including
edited values. Suggestions and open questions show their basis and distinguish
workflow guidance from case evidence. Medical warnings and draft open issues also
require exact references, retained in approved exports. Legacy uncited summaries
can be refreshed; legacy draft issues require regeneration before approval/export.
See `docs/CITATIONS.md` for coverage, verification and remaining limits.

## Individual employee logins (3.5)

Employees use `/staff`; administrators manage invite-only access at `/staff/team`.
Supabase verifies each person's identity, while D1 controls Staff, Attorney, and
Administrator roles. Approvals retain the reviewer's account ID, name, email and
review note. Public `/` and `/intake` demos remain separate from the shared,
signed-in staff evaluation workspace. See `docs/STAFF_LOGIN.md` for setup and
remaining first-admin verification. This does not enable real-client production.

## Client intake and attorney workspace (3.4)

New local routes: `/intake` for client conversations and `/` for the daily employee workspace. Clients review their details before creating a pending ticket; staff receive the original transcript, can assign an owner and follow-up, record internal notes, and track manually verified legal deadlines. Live intake uses bounded function calls with the selected provider. See `docs/CLIENT_INTAKE.md` for the walkthrough, production configuration and verification boundaries. The 3.4 publication is recorded in `docs/DEPLOYMENT.md`.

## Automation modes

The employee **AI automation** screen provides a single Assist, Supervised (default), or Autonomous workspace mode for client intake and evidence/drafting processing, plus an employee approval queue. Selecting a card saves immediately; only administrators can change the mode. Policies are enforced server-side and audited; medical verification and legal approval remain human gates. See `docs/AUTOMATION.md`. The 3.4 publication is recorded in `docs/DEPLOYMENT.md`.

## Published release status

The updated application was published on November 15, 2026. See `docs/DEPLOYMENT.md` for the exact source commit, successful hosted checks and Gemini hosting-region restriction. This record supersedes the earlier publication-blocker notes below.

## Provenance

The existing CCIA folder was empty when inspected on November 13, 2026. The referenced conversation was retrieved, but its generated `CasePilot_AI_CCIA_Tailored_v3.zip` was not accessible. This implementation reconstructs the recorded v3 requirements as version 3.2.0. **The original ZIP was not imported.** No separate ChatGPT Work project was created.

Atlas remains separate at `/Users/danielmarcorafanan/Desktop/RAG`. CasePilot adapts Atlas's BM25 scoring and exact-quote citation checks to TypeScript and scopes evidence to authorized cases before retrieval. It does not connect to Atlas's running API, embedding models, PostgreSQL, or pgvector. See `docs/ATLAS.md`.

## Legal research (3.2)

A separate law library now contains 14 primary-source text snapshots and 49 passages: Louisiana code provisions and an enacted amendment, selected Louisiana Supreme Court opinions, and selected U.S. Supreme Court opinions. Search by jurisdiction, source type, incident date and research date. Select passages in a matter's **Legal research** tab, then record attorney text/applicability/current-treatment checks before incorporating them into drafting. Source changes and review changes invalidate earlier draft approvals. The live generator selects constrained quote IDs; the server restores exact quotations and canonical source references.

This is a focused, manually refreshed collection with no live citator or nationwide coverage. Effective dates remain flagged when unverified, and a source citation alone does not establish good law, applicability or legal correctness. See `docs/LEGAL_RESEARCH.md` for the complete source inventory, provenance and refresh procedure.

## Demo

Open the public hosted demo: https://ccia-casepilot.frutos3.chatgpt.site

1. Open the link. No sign-in is required; your browser receives its own isolated fictional workspace.
2. Select **Offline sample** for repeatable fixtures or the live option for the configured provider. Live mode sends case descriptions and extracted PDF text to the selected API.
3. Load the demo lead. Repeat the same submission to demonstrate deduplication.
4. Review the fictional lead and record the simulated human intake decision.
5. Track case-specific evidence tasks, owners, target dates, and notes.
6. Under Medical evidence, add the sample PDFs. Processing produces three encounters and four unique invoice identifiers, totaling $3,485. A repeated imaging invoice does not increase the subtotal.
7. Compare source pages and originals, then review both medical extractions.
8. Generate a cited working draft. Switch the **demo role** to Attorney, record a simulated review, approve, and export.
9. Upload new evidence to demonstrate stale approval protection. Visit Operations and Activity for job attempts, retry recovery, token usage, and audit events.

The role selector exists only in demo mode and represents simulated roles on fictional matters. It is not production authorization or evidence of a licensed attorney's review.

## Local development

Node.js 22.13+ (verified here with Node 26). Install dependencies with `npm ci`. Local secrets belong in ignored `.dev.vars` (never source control):

```
APP_MODE=demo
AI_MODEL=gemini-3.5-flash-lite
GEMINI_API_KEY=your-own-key
```

For Grok, set `AI_MODEL=grok-4.7` and supply `XAI_API_KEY` in `.dev.vars` locally or as a Sites runtime secret. Select the Grok model when the key is available. A Grok model requires the xAI key and does not use the Gemini relay.

Run `npm run build` once to generate local binding configuration, then apply each unapplied migration:

```
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_empty_revanche.sql
npm run dev -- --port 5173 --hostname 127.0.0.1
```

Open http://127.0.0.1:5173 directly. With PUBLIC_DEMO=true and DEMO_SESSION_SECRET configured, no sign-in is required. The local tooling may still provide its sign-in simulator for testing the separate authenticated production mode.

## Validation

```
npm test
npm run typecheck
npm run build
node scripts/smoke.mjs
node scripts/smoke.mjs --live
node scripts/smoke.mjs --legal
node scripts/smoke.mjs --live --legal
```

`npm test` uses isolated Miniflare D1/R2 resources and mocked provider responses. The smoke script exercises the running local HTTP app and local sign-in, uses fictional data only, creates a new sample matter on each run, and explicitly marks approvals as simulated. Live smoke calls the selected provider and uses API quota. It does not test production sign-in or live firm integrations.

## Architecture and controls

- React/Vinext staff UI and Cloudflare Worker API; D1 stores structured state; R2 stores original PDF bytes.
- Intake assistant: strict input validation, event replay detection, conflicting idempotency rejection, exact email/incident/type deduplication, evidence worklists, human acceptance, and optional AI staff summary.
- Medical assistant: bounded uploads (8 MB, 40 pages, 200k extracted characters), PDF.js via unpdf, page-level sources, structured extraction, exact-quote/date/provider/amount checks, invoice deduplication and conflict review. Unsupported scanned/encrypted inputs fail closed for OCR/manual work.
- Legal drafting assistant: cites case evidence; records uncertainty; requires reviewed documents and accepted intake; attorney-only approval tied to draft version and evidence revision; explicit export with audit trail. No email, claim submission, signing or settlement action exists.
- Durable jobs: atomic claims, two-minute fenced leases, three attempts, exponential retry delay, explicit dead-letter recovery. Outputs and success are committed in a fenced D1 batch. Expired final-attempt leases become dead rather than hanging indefinitely.
- Authorization: hosted identity headers from Sites dispatch; every case/resource query checks tenant ownership. Production mode resolves roles from active server-side memberships and ignores demo-role headers. CSRF action headers and same-origin checks protect browser mutations.
- Audit events are append-only at the database layer; request IDs, actors, roles, transitions, attempts and provider token counts are recorded. Logs omit document text, secrets and full provider responses.
- External website adapter: HMAC-SHA256 signature over `timestamp.rawBody`, five-minute freshness, strict payload validation, durable replay prevention, and fail-closed configuration. It is not connected to callcorzo.com.

## Deployment and operational limits

`.openai/hosting.json` retains the existing public demo Site identity with DB/BUCKET bindings. The Site tool provisions hosted D1/R2 and applies schema-only Drizzle migrations. Source is pushed before packaging and publication. Runtime secrets are stored separately in Sites.

Jobs run while a demo console is open and can also be drained explicitly from Operations. The authenticated service-worker endpoint and Supabase cron deployment support unattended processing for the configured staff tenant. Operations reports a real heartbeat rather than assuming configuration proves execution. See `docs/PRODUCTION.md` for activation and verification.

Production adoption additionally needs real staff memberships/tenant provisioning, independent authorization and security review, retention/backup/restore procedures, document malware scanning, OCR and broader extraction evaluation, legal-domain review, alert routing, live website and CRM credentials, and organization-approved data-processing terms. Do not infer HIPAA compliance, medical accuracy, legal correctness, business ROI, or firm endorsement from this demo.

See `docs/VERIFICATION.md`, `docs/OPERATIONS.md`, and `docs/INTEGRATIONS.md` for exact verified boundaries.

## Public demo access

The existing hosted Site is public. `PUBLIC_DEMO=true` with `APP_MODE=demo` enables anonymous visitor workspaces. `DEMO_SESSION_SECRET` is a server-only random secret (at least 32 characters). A signed, HttpOnly, SameSite=Lax cookie retains a visitor's isolated workspace for seven days; HTTPS adds Secure. No sign-in is needed. Clearing cookies or expiry starts a fresh workspace. Existing signed-in demo records remain separate. This is a fictional demonstration, not a place for client or medical information.

Public visitors can simulate staff, attorney and admin roles only in their own demo. All evidence, revision, legal-review and export gates remain enforced. Production mode continues to require platform identity and active staff membership even if PUBLIC_DEMO is accidentally enabled. Live AI is server-side and capped at 100 provider attempts per UTC day across the public demo, including failures and retries; offline samples remain available. Retention cleanup and unattended processing remain operational follow-ups; cookie expiry does not delete stored records.

Anonymous end-to-end check: `CASEPILOT_URL=https://ccia-casepilot.frutos3.chatgpt.site node scripts/smoke.mjs --legal`.

## Demo staff accounts and realistic workload

Open `/staff` for passwordless fictional Staff, Attorney, and Administrator accounts. The browser-isolated demo includes seven client conversations, five matters across the intake lifecycle, two ticket approval requests, synthetic medical evidence, and a cited draft awaiting attorney review. Switch accounts to demonstrate the complete workflow. See [Demo workspace walkthrough](docs/DEMO_WORKSPACE.md) for roles, corrections/reversals, automation modes, and configuration. All records are fictional; simulated replies are saved locally in the app and never delivered. Mock sign-in is disabled in production.
