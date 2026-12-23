# Single workspace automation mode

Implemented and verified locally on 2026-11-17.

The automation policy page now has one Assist / Supervised / Autonomous picker. Selecting a card saves immediately. The workflow override dropdowns, policy reason field, unsaved draft state, and save/discard controls have been removed. Staff and attorneys can read the selected mode; only administrators can change it.

The API retains `defaultMode` as the workspace-wide mode and `version` for optimistic concurrency. New policy writes accept only those two fields. Intake collection, ticket creation decisions, approval execution and queued intake/medical/draft processing all read that same mode. Older stored policies retain their selected workspace mode; their retired intake/processing overrides are ignored and omitted from API responses. The next successful policy write removes those fields from storage. No schema migration is required.

Policy changes remain audited with the authenticated actor, role, request ID, time, previous/new policy and a server-generated description of the selection and its scope. This description replaces the removed policy rationale field; it does not claim to be a staff-entered explanation. Human approval/rejection notes remain required. Pending approvals are never automatically released by changing modes.

Existing representation acceptance, medical verification, legal-source review, attorney draft approval, export, tenant isolation and production authentication gates remain in place. Provider choice and separately configured unattended scheduling remain separate controls. Manual staff intake and the pre-existing signed website webhook retain their existing behavior.

## Verification

- `npm run typecheck`: passed.
- `npm test`: 106 passed, zero skipped, using the local database/object-storage worker runtime.
- `npm run test:portable`: 105 passed, one runtime-specific test skipped.
- `npm run build`: passed; existing Vinext route-classification notice remains.
- `git diff --check`: passed.
- Browser: all three cards saved immediately; Supervised persisted after reload and was restored after testing. Two simultaneous administrator views produced the expected stale-version error and recovered through Refresh. Pending approval count stayed at two through mode changes. Staff controls were disabled. The page was inspected in the normal narrow view and the second tab's desktop layout; no browser warnings/errors were captured in the final desktop view.
- Regression coverage exercises all three modes against actual medical extraction, legacy overrides with conflicting values, rejected override/invalid API writes, policy audit data, intake acceptance before upload, medical review before drafting, approval conflicts and tenant isolation. Existing attorney-only approval/export and production access tests continue to pass.

The normal process restrictions prevented local sockets initially; preview and full runtime tests passed after allowing the local processes to open sockets. Live AI calls and production publication were not performed. Changes remain in the existing local working tree alongside the project's pre-existing work.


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
