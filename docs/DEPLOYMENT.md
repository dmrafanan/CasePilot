# Deployment record — November 15, 2026

This record supersedes earlier statements that publication was blocked.

- Published URL: https://ccia-casepilot.frutos3.chatgpt.site
- Client route: https://ccia-casepilot.frutos3.chatgpt.site/intake
- Saved version: 6
- Source commit: f55c07cfdf331cd6747912d90c90b1a2374cbdb8
- Deployment: appgdep_6af919fd6d188191b4bf5ad14f7e285e
- Deployment result: succeeded; environment revision 4.
- Public fictional demo audience preserved. No real-client production access was enabled.

## Verified

The source was copied without secrets or runtime data to a temporary checkout, committed and pushed through the source helper. The original project's protected Git metadata was left unchanged. The source commit above is available from the Site's repository; original local changes remain present.

All 62 portable SQLite/API tests, TypeScript and the production build passed. The hosted schema migrations applied successfully, as verified by successful conversation, automation policy and approval operations.

Browser QA completed a fictional guided conversation, reviewed and submitted its details, observed the ticket in the employee inbox, and inspected the automation settings as staff and simulated admin. The demo tab remains on AI automation settings.

Hosted API checks passed Assist ticket approval and automatic-worker pause, Supervised exception queueing, Autonomous ticket creation, and restoration of the default to Supervised in the test workspace.

The hosted offline sample workflow passed intake, two PDF uploads, three encounters, four unique invoices totaling $3,485, medical review, two selected legal authorities, simulated attorney review, drafting, approval and export.

## Remaining provider/infrastructure limit

The live Gemini native-tool schema was corrected: unsupported additionalProperties was removed from function-declaration parameters, and the no-argument tool omits its empty parameter schema. Local provider requests passed both the direct save tool and the requirements-then-save sequence. Server-side argument validation remains strict.

Hosted Gemini calls still return HTTP 400 because the provider region is unsupported. This was confirmed through a fixed, sanitized error category; it is not an extraction or client-data validation error. Refreshing the hosted provider credential did not resolve it. Live calls fail visibly and leave saved progress unchanged; no silent offline fallback occurs.

Live AI on the hosted Site requires a provider-supported deployment path/region or a supported alternative provider. Guided intake and offline samples work. This remains a fictional portfolio demo; real client deployment still requires the operational controls described in the README and CLIENT_INTAKE.md.


## Individual staff logins — version 3.5.0 (saved Site version 7)

- Published November 15, 2026: https://ccia-casepilot.frutos3.chatgpt.site/staff
- Source commit: f84e457a8021f0ec16f579b8ef6da339a0acabec
- Deployment: appgdep_6af99f11dd508191bc307c0486f3bbeb
- Result: succeeded, environment revision 5; public audience preserved.
- Original local Git metadata and prior local changes preserved; publication used
  the reconciled temporary checkout at `/private/tmp/ccia-staff-logins`.
- All 73 portable tests and all 73 Miniflare D1/R2 tests passed. TypeScript and the
  production build passed. Browser QA observed the staff login and its disabled,
  setup-pending state; no actual employee password was entered.
- Separate Supabase project `kcfovdqevomhehiftvvv` created. Its public Auth settings
  verified email enabled, signup disabled, anonymous sign-in disabled, and email
  confirmation required. Dashboard Site URL and redirect allowlist configured.
- The server URL, public API key, random session encryption secret, first-admin
  email and team tenant are configured in Sites. `SUPABASE_SECRET_KEY` still needs
  private entry. The login fails closed until it is supplied and redeployed.
- Hosted checks passed: `/staff` returned HTTP 200, `/api/staff` correctly reported
  `authReady:false`, `/api/employee/cases` returned 401 anonymously, and the public
  demo remained accessible. The Sites database overview confirmed all four new
  staff tables.
- First-admin account invitation, email delivery, password selection and actual
  hosted sign-in remain pending. No other employee accounts were invented.
- Existing hosted Gemini region restriction remains unchanged by this release.

Full setup: `docs/STAFF_LOGIN.md`.


## AI assistance references — version 3.6.0 (saved Site version 8)

- Published November 15, 2026: https://ccia-casepilot.frutos3.chatgpt.site
- Source commit: `1e7662e094bde43be9113ae0374ef566a5d5cf95`.
- Deployment: `appgdep_6af9aee500fc8191a185c7f751b2281e`.
- Result: succeeded, environment revision 5; public audience preserved.
- Publication used the reconciled temporary checkout at
  `/private/tmp/ccia-citations-publish/.sites-checkout`. Existing local work and
  original local Git history were preserved.
- All 85 portable SQLite tests and all 85 Cloudflare D1/R2 tests passed.
  TypeScript, production build and diff whitespace checks passed.
- Local Chrome QA observed separate client-reported/suggestion/question labels,
  expanded an exact intake quotation, and completed eight guided answers to
  inspect original-message references in the client review form.
- Hosted fictional checks passed cited intake analysis, two PDF uploads, three
  treatment events, four unique invoices totaling $3,485, source-linked medical
  warnings, two reviewed legal authorities, cited draft open questions, simulated
  attorney approval and source-linked export.
- A separate hosted guided conversation passed original-message field references,
  corrected client confirmation, and retention of both original and corrected
  sources in the staff transcript.
- Hosted smoke case: `4e3499fc-54db-4bc9-adae-01e5aeeec5c5`. This is fictional
  test data in an isolated anonymous workspace.
- Invalid/missing references, cross-conversation references, legacy handling,
  changed confirmation values and altered open-issue citations are covered by
  automated tests. Provider responses are mocked in these tests; no successful
  hosted live-Gemini generation is claimed.
- Existing hosted Gemini region restriction and pending first-admin setup remain
  separate outstanding items. Reference validation establishes source/quotation
  integrity, not semantic correctness or current law.

Coverage and legacy behavior: `docs/CITATIONS.md`.


## Live automation simplification — November 21, 2026 (Asia/Manila)

- Live URL: https://ccia-casepilot.frutos3.chatgpt.site
- Saved Site version: **12**.
- Source commit: `fdcd7dd12186687c55a3f087ea16edcb7340c8cf`.
- Deployment: `appgdep_6b0088dc501481919a4192b6dc17708e`.
- Result: **succeeded**, environment revision 6. Existing public demo audience preserved.
- Published from current hosted commit `d97a8876318656daaeb27d14e2d25152da6e6432` in `/private/tmp/ccia-automation-live-update/.sites-checkout`. Only the automation change and related tests/documentation were applied to that source; the original working tree and Git history were preserved.
- Full D1/R2 suite: **99 passed**, no failures or skips. Portable suite: **98 passed**, one runtime-specific test skipped. Type checking, production build and diff whitespace checks passed.
- Live browser verification found exactly three automation cards and zero Workflow Overrides/reason/save/discard controls. Staff cards were disabled. Demo Admin saved Assist (policy v1), Autonomous (v2), then Supervised (v3) immediately. Reload retained Supervised and the removed controls remained absent. Existing approval queue and human-decision boundary notice remained visible.
- Live verification screenshot: `outputs/automation-live-update/live-automation.jpg`.
- No deployment blocker remained. No live provider call or staff-account sign-in was attempted as part of this bounded update.

## Inline numeric citations — November 27, 2026 (Asia/Manila)

- Published to the existing site: https://ccia-casepilot.frutos3.chatgpt.site
- Saved Site version: **23**; source commit: `41b31e88f4d0e0723582fb960d3d9117d806a5c6`.
- Deployment: `appgdep_6b08b77a45188191bdec5fabb6d65616`; succeeded, environment revision 6.
- Based on current hosted commit `e1e69c13222437061cbb9340875c8f403af5be88`, with only citation rendering, focused tests and citation documentation changed. Existing audience and access controls were preserved. Original workspace changes and Git history remain intact.
- All 122 D1/R2 tests passed; portable suite passed 121 with one runtime-specific skip. Type checking, production build and diff whitespace checks passed.
- Local production-build browser checks verified 320px and 390px layouts without horizontal overflow, Enter/Space activation, Escape dismissal and focus restoration.
- Published browser checks observed a live-generated Attorney brief with Key point, Case summary and Next step, compact inline references, exact source excerpts, page numbers, source version and canonical document/page links. Expanded Matter AI history reused reference [1] for the same page in separate sections. Intake assistance retained client-reported and workflow labels.
- The browser's PDF new-tab/download handling did not provide a usable PDF preview, so visual PDF-page verification is not claimed.
- The hosted fictional offline workflow also passed intake, two medical PDFs, three encounters, four unique invoices, two reviewed legal authorities, simulated attorney approval, and cited export after publication.
