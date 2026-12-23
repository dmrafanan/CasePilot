# CCIA integration contract

## Website

Public research on November 13, 2026: https://www.callcorzo.com/ shows a free consultation and seven-question Check My Case entry point; injury practice areas include car, truck, rideshare, pedestrian, motorcycle and wrongful death. The app is tailored to work after those existing inquiries. Evidence task suggestions are operational prompts, not legal advice or rules validated by the firm.

No live website administration, CRM, Filevine, email or case-management credentials were supplied. This implementation does not modify the firm's website or contact the firm.

`POST /api/webhooks/ccia` accepts the same strict lead fields as the simulator, without the UI's `mode` field. `consent` must be true. Configure `WEBHOOK_SECRET` and `WEBHOOK_TENANT` as runtime secrets/configuration, and ensure the sender has authorized service access through the private Site's platform boundary. An HMAC alone does not bypass Sites sign-in.

Headers:

- `x-casepilot-timestamp`: Unix seconds
- `x-casepilot-signature`: lowercase hex HMAC-SHA256 of `timestamp + '.' + exactRequestBody`

Payload fields: eventId, source (`consultation`, `check_my_case`, `staff`), name, email, phone, kind, incident (`YYYY-MM-DD`), description and consent. Event IDs are unique per tenant/source; changed payloads under an existing ID are rejected. Matching normalized email + incident date + kind deduplicates to the existing matter. This is exact deduplication, not fuzzy identity matching. Staff should review ambiguous cross-email/phone matches.

CCIA's current CRM has not been verified. No speculative Filevine connector is represented as connected. A future authorized integration must map firm field IDs, check ACLs, use stable idempotency keys, reconcile partial writes, and keep attorney approval separate from external delivery.

## Gemini

The existing configured provider uses Gemini `gemini-3.5-flash-lite`. Credentials remain server-side; local keys are ignored by Git and hosted keys are secret environment entries. Live mode transmits lead descriptions and extracted medical pages to Google's API. User permission for that transmission was obtained in this session. The app also provides an explicit offline sample mode; it never silently switches providers when a live job fails.

Exact quote checks validate source membership and quotations; they do not prove that every paraphrased statement is entailed. Human review remains essential. No general extraction accuracy claim is supported by the small synthetic fixture.

Provider reference: https://aistudio.google.com/docs/structured-output
PDF reader: https://github.com/unjs/unpdf
