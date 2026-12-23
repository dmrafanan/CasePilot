# CCIA demo staff workspace

Open `/staff`, choose a fictional employee, and click **Continue**. No password or external identity provider is needed for mock accounts.

| Demo employee | Role | Capabilities |
| --- | --- | --- |
| Maya Chen | Staff | Review and accept/decline intakes, review ticket creation, coordinate evidence, correct client details, and save simulated replies. |
| Elliot Brooks | Attorney | Staff workflows plus draft approval/rejection, approved export, withdrawal of approval, and reversal of intake/ticket rejection decisions. |
| Alex Morgan | Administrator | Staff workflows plus automation policy configuration and intake/ticket rejection reversal. Attorney work-product approval remains an Attorney action. |

Use **Switch account** to keep the current browser's workload while changing roles. **Sign out** clears the mock staff cookie; the next mock login starts a new demo workspace. Existing records are retained rather than deleted. New mock sessions last seven days. On the first visit each Manila day, untouched sample follow-ups and open training reminders move forward. Staff-saved fields, completed reminders, evidence, decisions and historical incident dates stay in place. Separate browsers get separate workloads. The public anonymous demo and real invited staff workspaces remain separate.

## Starting workload

The public demo and mock staff workspace open with six fictional matters, eight intake transcripts, and cited Matter AI questions. The Law Library opens with a bicycle-collision search.

- Jordan Avery: accepted pedestrian intake, two synthetic PDFs with reviewed fixture extractions, and a cited draft awaiting attorney review.
- Sofia Bennett: a new car-collision inquiry awaiting staff acceptance or decline.
- Noah Ellis: an active truck investigation with a preservation follow-up.
- Amara Hayes: a declined rideshare intake.
- Leo Parker: an administratively completed motorcycle matter.
- Riley Torres: a cyclist-pedestrian crosswalk collision with cited sample questions about traffic duties, signal status, and evidence to preserve.
- Isla Reed and Oliver Quinn: confirmed, uncertain inquiries awaiting ticket-creation approval. Use one to approve and the other to reject/reopen.

All names and incidents are invented, contacts use reserved `example.test` addresses and fictional 555 numbers, and synthetic medical reviews are explicitly identified in their receipts. Seeded staff checks are demonstrations, not actual conflict searches or medical verification. Stable seed keys preserve edits and avoid duplicate records on role switches.

## Demonstration walkthrough

1. Sign in as Maya. Open **Conversations**, inspect the transcript, use **Suggest reply**, edit it, and **Save simulated reply**. Reply assistance is a deterministic template, labeled accordingly. No message leaves the application.
2. Open **AI automation**. Approve one ticket request and reject the other with a review note. Approved ticket creation creates a pending matter; representation acceptance is a separate staff decision.
3. Open Sofia's matter. Review and accept or decline it. Correct client details with a reason; the original transcript stays unchanged.
4. Switch to Elliot. Open Jordan → **Drafts & approval**. Inspect source citations, approve or request revision, export the approved draft, or withdraw its approval. Withdrawal blocks export immediately.
5. Reverse an intake decision from its Overview, or reverse a ticket rejection from Conversations. The prior decision remains in the append-only audit. Corrections and intake reversals increment the evidence revision, invalidating older drafts.
6. Switch to Alex. Select an Assist, Supervised, or Autonomous card. The workspace mode saves immediately and governs both intake and evidence processing; the change is audited. Try `/intake` in the same browser, then return to the staff workspace to see its transcript and review status.
7. Use matter management to assign an owner, record notes, track follow-ups, and move a completed matter to Closed. Inspect Activity and Operations for the audit history.

## Automation modes

- **Manual / Assist**: guided intake; confirmed submissions pause for staff approval before ticket creation. Staff explicitly runs processing from Operations.
- **Semi-approval / Supervised**: routine confirmed inquiries create tickets; uncertain/general inquiries pause for review. Processing can run while the console is open.
- **Fully automated intake / Autonomous**: confirmed inquiries create tickets, including general inquiries. Processing can run while the console is open.

Every mode retains client confirmation, staff representation decisions, medical review, legal-source review, and attorney work-product approval. Automation does not deliver messages or file documents. Unattended execution still requires the existing service-worker scheduling configuration. Guided intake, seeded processing, cited summaries, and template replies work offline; live Gemini assistance requires the existing provider configuration and consent.

## Configuration and boundaries

Mock authentication is available only when `APP_MODE` is not `production`, `PUBLIC_DEMO=true`, and `DEMO_SESSION_SECRET` contains at least 32 characters. Production disables mock account discovery and login and ignores mock cookies. Do not reuse a production tenant for mock data.

The server signs the demo workspace ID, role, and expiration in an HttpOnly, SameSite cookie (Secure over HTTPS). The browser's role header cannot override a mock identity. These are deliberately passwordless test identities, not production authentication. Existing invited staff authentication remains available under **Use an invited staff account**.

No database migration or new package is required. New modules reuse the existing cases, items, conversations, approvals, jobs, policies, and append-only audit tables.

## Verification

`npm run typecheck`, `npm run test:portable`, `npm test`, and `npm run build` validate types, workflow permissions/concurrency, and build output. The portable suite uses real SQLite SQL/transactions with in-memory object storage; the default suite uses Miniflare D1/R2. `tests/demo-workspace.ts` covers the new seeded demo, role switching, header tampering, tenant isolation, simulated reply storage, rejection/reopening, draft approval/export/withdrawal, corrections, stale edits, policy modes, logout, CSRF, and production disablement. Existing integration tests cover actual guided intake submissions under each automation mode.
