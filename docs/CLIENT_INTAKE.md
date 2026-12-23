# Client intake and daily staff workspace — 3.4.0

## User journey

`/intake` is the client-facing intake page. `/` is the employee workspace.

1. Open `/intake` and choose the incident type, or select **Skip this question** to start by describing what happened.
2. Visitors can leave a phone number and give staff permission to call about this inquiry. The callback request is saved immediately. Staff can find it in **AI inbox → Callbacks** even if the visitor leaves before confirming. The call link opens the staff member's phone app.
3. The assistant asks one question at a time. The incident type selected at the start carries forward. New inquiries include optional questions about other parties, representation, symptoms, treatment timeline, impact, evidence, insurance and paperwork. Visitors can defer any optional topic to staff.
4. Visitors review and correct their answers before confirming. The confirmed inquiry follows the workspace's ticket approval policy. Tickets retain the transcript and cited answers. Each visitor's demo is separate.
5. Open the matter, inspect the client account and original conversation, assign staff, set priority, workflow stage, next contact date and next action.
6. Record internal notes or client-contact entries. Attorneys/admins can enter independently verified legal deadlines; staff can mark tracked obligations complete. No deadlines are calculated automatically.
7. Complete the existing human intake acceptance, medical review and attorney approval workflow. Tracking a matter as a particular stage does not bypass those gates.

In production, client sessions can only access their own conversations. They cannot read employee records or notes. The demo uses a shared browser workspace to let a visitor experience both sides without pretending it is production authorization.

## AI boundaries

The model may call `get_intake_requirements` and `save_intake_progress`. The server validates arguments with a strict allowlist and schema. The loop permits at most three provider attempts per message and requires one tool call per response. Assistant replies use server-authored questions, not unrestricted model prose. The model cannot create tickets, accept cases, issue advice, contact anyone, or approve work. The final confirmation endpoint creates the ticket from client-confirmed fields.

The intake API supports live mode with affirmative consent to transmit conversation details to the configured provider (xAI for Grok or Google for Gemini). Offline guided intake makes no AI request. Provider/tool failures leave saved progress unchanged. Live provider behavior is tested with mocks; hosted generation requires a smoke test with a valid key.

## Production configuration

Apply all unapplied Drizzle migrations, including `0001_worried_tyrannus.sql`, through the normal deployment process. Keep `APP_MODE=demo` and the existing public-demo access for portfolio use.

For an authorized firm deployment:

- Set `APP_MODE=production` and configure real active `members` records for staff.
- Set `PUBLIC_INTAKE=true`, `CLIENT_INTAKE_TENANT` to the firm tenant, and a distinct server-only `INTAKE_SESSION_SECRET` of at least 32 random characters. Intake fails closed if any setting is missing.
- Use HTTPS and independently verify the hosting identity boundary. The public intake surface must be reachable through the platform, while staff APIs still require verified platform identity and server-side membership.
- Client cookies are signed, HttpOnly, SameSite=Lax and Secure over HTTPS, with seven-day expiry. A client cookie never authenticates to employee APIs.
- Limits: 25 client requests/minute per visitor, 20 conversations per visitor, 60 conversation messages, three AI calls/turn. Production has additional hashed-network and tenant request limits and a 500-attempt/day intake AI budget per tenant. The existing public demo shares its 100-attempt/day provider limit.
- Configure an unattended job consumer/scheduler, alert routing, backup/restore, retention/deletion, and organization-approved processing terms before real-client operation. Cookie expiry does not delete conversations or tickets.

No live law-firm website, CRM, email or SMS connection was added. A ticket confirmation is not a promise that the firm will contact someone, an engagement agreement, or acceptance of a matter. There is no cross-device client account or ticket-status portal. Unknown incident dates currently require direct staff intake rather than fabricating a date. Ownership fields are tracking labels, not per-attorney access controls; authorized staff in the same tenant share matter access.

## Verification on November 15, 2026

`npm run test:portable` runs the full API suite against in-memory Node SQLite and a memory object-store fixture, with real transactional SQL and PDF parsing. All 54 tests passed. This supplements, and does not replace, the normal Miniflare D1/R2 suite (`npm test`). TypeScript and production builds passed.

The normal Miniflare suite, migration execution and dev server could not run in this session because local socket binding returned `listen EPERM`. Browser layout/interactions, real D1/R2 runtime behavior and the new live Gemini function-calling path remain unverified.

Source opening/publishing was attempted for the existing public Site. The configured Git host could not resolve (`git.chatgpt-team.site`). Therefore this release has not been pushed or deployed; the existing hosted version remains unchanged. Re-run the normal Sites source opening, checks, packaging and publication workflow when network access is available, preserving project identity and public audience.
