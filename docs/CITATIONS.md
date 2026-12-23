# AI assistance references — 3.6.0

New AI-generated intake statements, proposed client fields, medical warnings and
draft open questions require references before they can be saved. Medical rows
and draft sections retain their existing document/legal citation requirements.

| Output | Required basis and reference |
| --- | --- |
| Intake summary | Separate client-reported statements with exact intake-record or client-message quotations; workflow-only citations are rejected. |
| Questions and next steps | Explicit uncertainty/suggestion labels, explanation of basis, and client-record or versioned application-workflow references. |
| AI-collected client fields | One or more references to supplied client-message quotation IDs for each proposed field; the server restores canonical text. Normalized/interpreted values are labeled for client review. |
| Client-confirmed details | Immutable field-specific quotations from the submitted confirmation, plus the original collection references retained separately. |
| Medical events and bills | Original PDF page and exact quotation; date/provider and invoice/amount checks remain enforced. |
| Medical warnings | Open-question label, basis, and exact document or review-workflow references. |
| Draft sections | Case evidence for facts, reviewed legal passages for law, and both for proposed analysis. |
| Draft open questions | Basis and exact evidence/legal/review-workflow references; approved exports retain them. |

An intake-record reference identifies what was entered, not a medically or legally
verified fact. Client confirmation proves which values the client submitted; it
does not independently verify those values. Workflow references identify
versioned application guidance, never case evidence, legal authority, or firm
policy. The workflow texts are in `traceability.ts` and `review-guidance.ts`.

## Interface and persistence

The intake overview displays inline numeric references with client-reported,
suggestion and open-question labels. Client review, staff transcripts and the
automation approval queue expose field references. Editing a review field hides
its old reference until confirmation records the corrected value. Original
collection references remain available to staff alongside the confirmed values.
The review questions themselves are predefined application text, labeled as
guided questions; unrestricted model replies are not displayed.

All references are stored with the existing tenant-scoped output/conversation
records. No schema migration is needed. Model-supplied source IDs, quotations,
URLs or supporting-message text cannot replace canonical source data. Unknown
quotation IDs fail closed, and unsuccessful client turns preserve prior progress.

Legacy records are not retroactively given supporting citations. Older intake
analyses show a source-missing notice and offer **Refresh cited summary**. Older
fields show **Source not recorded**. Legacy medical notices are explicitly
labeled. Drafts without cited open questions must be regenerated before approval
or export; even approved exports revalidate current sources and open questions.
Reference controls are small blue superscript buttons at the end of the supported
point or section. They open a source popover with exact excerpts, locators,
qualifications, and existing document/page links. Enter/Space opens the panel;
Escape or Close dismisses it and restores focus. Source numbers follow first
appearance within each brief/response and are reused for the same page, passage,
or message ID. Multiple excerpts for that target remain attached to their
original point; section-level references do not imply sentence-level support.
Missing or changed quotations still show a review-required notice.

The Attorney brief, Matter AI replies, shared assistance statements, field
references, and draft sections use this renderer. Source data, authenticated
URLs, backend access checks, and approval/export gates are unchanged.

## Verification and limits

85 tests pass in both portable SQLite and Cloudflare Miniflare D1/R2 environments.
They cover fabricated/missing/cross-conversation references, source-type misuse,
edited confirmations and retries, case isolation, legacy behavior, warning and
open-question references, approval/export rejection, and rendered reference labels.
TypeScript and the production build pass. Local Chrome QA observed the cited
intake overview, expanded quotations, and an eight-field guided client review
with original-message references. Saved Site version 8 was published successfully.
Hosted fictional API checks passed the full medical/legal workflow and cited
export, plus a separate guided conversation with an edited confirmation and
source retention in the staff transcript. See `docs/DEPLOYMENT.md`.

This verifies reference membership and quotation integrity. It does not prove
that every assertion or suggested action follows from the selected quotation.
The model can still misinterpret a valid source or associate a field with an
irrelevant passage; client review and medical/attorney review remain required.
There is no automatic semantic-entailment or good-law certification. Live-provider
responses in the tests are mocked. The existing hosted Gemini region restriction
and pending staff-auth setup are separate from this change.

## Inline reference update — November 27, 2026

Updated the current Attorney brief (Key point, Case summary, Next step), Matter AI
history, intake assistance, field references, draft sections, and open questions.
Numbering is scoped to each brief or response and follows its displayed order.
Identical page/passage/message targets reuse a number; their exact excerpts remain
local to the original point. No model output or stored attribution was changed.

Verification: all 122 D1/R2 tests passed; the portable suite passed 121 with its
one existing runtime-specific skip. Type checking and the production build passed.
New checks cover repeated targets across sections, distinct pages, response number
resets, multiple excerpts, unavailable/altered quotations, canonical authenticated
page links, and client-report/workflow labels. Browser checks on the production
build verified inline blue superscripts, source excerpts, Enter/Space opening,
Escape dismissal and focus restoration, and 320px/390px layouts without horizontal
overflow. The local preview used fictional records and the existing schema migration.
