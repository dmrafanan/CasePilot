# CasePilot UI / UX redesign

Implemented directly in the existing CCIA repository. Existing in-progress work was retained. No deployment, external message, or filing was performed.

## Design system

The shared interface uses navy navigation, cool ivory surfaces, restrained gold accents, DM Sans for application text, and Libre Caslon Display for the client and sign-in experiences. Shared buttons, cards, inputs, status badges, notices, source references, dialogs, and tables now follow the same spacing, typography, and interaction rules.

`app/globals.css` retains the existing component foundations in readable form. `app/redesign.css` supplies the shared tokens, refined components, and responsive layouts. No new dependencies were added.

## Experiences covered

- Client intake: editorial introduction, guided/AI mode selection, three-stage progress, eight guided details, editable confirmation, retained source references, submission state, and reference number. A demo-only fictional sample answer action makes the full flow easy to explore.
- Mock sign-in: consistent role cards for intake staff, reviewing attorney, and administrator. Invited staff access, recovery, invitation acceptance, and reset forms share the visual system.
- Employee overview: live workload counts, a direct approval action, client inquiries, follow-ups, searchable/filterable work queue, and clear overdue states. No invented performance trends or activity counts.
- Cases and tickets: client/incident search, status filtering, explicit empty results, case progress, evidence tasks, medical records, source inspection, legal research, drafts, notes, corrections, ownership, deadlines, and audit history.
- AI inbox: conversation filters, transcript, simulated follow-up, and client context. Wide screens use three columns; phones switch between the conversation list and selected thread. Review actions open the matching approval.
- Automation: Assist, Supervised, and Autonomous cards that immediately persist one workspace-wide intake and evidence processing mode; no workflow overrides or separate save/discard form; versioned policy and audit history. Role restrictions remain enforced by the server.
- Approval queue: selectable inquiry list, confirmed client details, original source references and transcript, required decision note, and a direct link to the created matter. Ticket creation remains distinct from accepting representation.
- Settings: real browser-saved comfortable/compact spacing and reduced-motion preferences, account context, role permissions, team access entry point, and AI control entry point.
- Operations and administration: consistent presentation for job status, integrations, production-readiness checks, recovery, retention, team members, and invitations.

## Interaction improvements

- Phone navigation uses a drawer with focus trapping, Escape dismissal, inert background, and focus restoration.
- Review, source, and correction dialogs trap keyboard focus and return it to their triggers, including browsers that do not focus clicked buttons.
- Navigation, selected filters, and mode choices expose accessible state. Inputs have labels; notices expose status/alert semantics.
- Reduced motion follows the device setting or the saved browser preference.
- Tables preserve their columns in locally scrollable containers; the work queue is keyboard-focusable.
- Selected view, matter, and matter section survive a page reload through URL parameters.
- Navigation returns to the top of the new view. Out-of-order matter requests cannot replace the currently selected case.

## Functional regression fixed

The synthetic starter draft previously used the same global item ID across isolated mock browser workspaces. A later workspace could fail to create its starter draft. The ID now includes a stable hash of its workspace identity. A regression test creates two independent mock sessions against the same database and requires a reviewable starter draft in each.

## Validation

- `npm run typecheck` — passed.
- `npm test` — 105 passed, zero skipped, including the worker runtime test.
- `npm run test:portable` — 104 passed, one runtime-specific test skipped.
- `npm run build` — passed. Vinext emits its existing route-classification notice.
- `git diff --check` — passed.
- `node scripts/smoke.mjs --legal` against the local server — passed: inquiry and duplicate prevention, staff acceptance, PDF processing, three treatment encounters, four unique invoices totaling $3,485, document review, evidence retrieval, two reviewed legal authorities, working draft, attorney approval, and export.
- Browser verification — mock staff/admin/attorney login and role switching; all eight guided intake steps and confirmed submission; inbox and saved simulated reply; approval and matter creation; all three automation modes saved and Supervised restored; preferences; source dialog and focus restoration; attorney approval/export availability; operations; no captured browser errors.
- Responsive inspection included a 320 CSS-pixel phone layout, the normal narrow preview, intermediate layouts, and the 1,600 CSS-pixel desktop inbox with three columns. Scrollable tables retain their full data.

Live AI provider calls, real staff email delivery, and production deployment were outside this local UI validation. Existing configuration and access gates remain applicable.

## Visual preview

- `outputs/ui-redesign/workspace-mobile.jpg` — normal phone-width workspace viewport.
- `outputs/ui-redesign/workspace-full.jpg` — full responsive workspace capture.
