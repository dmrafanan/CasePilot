# Automation policies

The employee sidebar includes **AI automation**. All staff can read policy and review pending ticket actions. Only administrators can change mode. In the fictional demo, select **Admin** from the Demo role menu to try policy settings.

The workspace mode is **Supervised** by default. The three-card **Assist / Supervised / Autonomous** picker is the only automation setting and governs both client intake and evidence/drafting processing. Selecting a card saves immediately; there are no workflow dropdowns, reason field, or save/discard controls. The selected card reflects the persisted policy, and failed or conflicting saves show an error with a refresh action.

| Workflow | Assist | Supervised | Autonomous within limits |
| --- | --- | --- | --- |
| Client conversation | Guided collection; client AI is disabled | Bounded AI collection if client consents | Bounded AI collection if client consents |
| Confirmed conversational inquiry | Employee approval before ticket creation | Routine ticket creation; general inquiries or explicitly uncertain details go to staff | Automatic ticket creation after client confirmation |
| Intake summary, medical extraction, draft processing | Employee explicitly runs worker in Operations | Console worker can process queued jobs | Console worker can process queued jobs |
| Staff acceptance / representation | Human decision | Human decision | Human decision |
| Medical verification and legal approval | Human review | Human review | Human review |
| External messaging / filing | No connector implemented | No connector implemented | No connector implemented |

Assist means employees initiate processing and review its output. It does not turn off internal AI suggestions. The workspace automation mode is independent of whether the provider is Live Gemini or Offline sample.

Supervised escalation is an explicit rule: `other` inquiries and descriptions/location/treatment containing “unsure”, “not sure”, “prefer to discuss”, or “unknown”. This rule is a limited portfolio starting point, not a comprehensive risk classifier or a confidence score. Staff must validate the escalation criteria against actual workflows before real operation.

## Employee approvals

Pending conversational ticket-creation actions appear under AI automation, with a notification on Today. Review confirmed fields and transcript, record a note of at least ten characters, then approve or reject **ticket creation**. Neither action accepts or declines representation. Rejected ticket creation leaves the client inquiry stored for direct staff follow-up; it does not send a message externally.

A policy change never releases already queued approvals automatically. Reviewers must load the current policy before deciding. Stale policy versions fail with a conflict. Decisions are claimed before execution so a second reviewer cannot race an approval with a rejection. An interrupted approval can be resumed by the original reviewer using the same note; refresh and re-enter the original note to resume. No automatic takeover or expiry is implemented for a stranded review claim.

## Controls and records

- Policy is persisted by tenant with optimistic version checks and administrator-only writes. `GET /automation/policy` returns `{policy: {defaultMode, version}, boundaries}`; `PATCH` accepts only `{defaultMode, version}`. Each change records the authenticated administrator, before/after mode and version, request ID, timestamp, and a server-generated explanation of its workspace-wide scope. The generated explanation describes the selection; it is not a staff-entered rationale.
- Legacy policy records remain readable: their existing `defaultMode` governs both workflows, and retired `intake`/`processing` fields have no effect. API reads omit those fields; the next successful change persists only `defaultMode`. New writes containing overrides are rejected. No database schema migration is needed. Historical audit records are retained.
- Policy changes and approval/rejection decisions are audited. Executed tickets have an `automation_decision` item with effective mode, version and employee identity when applicable.
- Jobs record effective processing mode, policy version and automatic/employee trigger. A changed policy blocks committing stale AI job output.
- Client AI replies that finish after a policy change are not saved; clients reload and retry.
- Worker runs requested by the employee are explicit authorized actions. Automatic console requests use `automatic: true` and are paused server-side in Assist mode.
- The policy controls conversational intake and queued processing. Manual staff intake remains an explicit employee action. The separately configured website HMAC webhook retains its existing behavior and is not governed by conversational approval policy.
- Autonomous is a permission boundary for available low-risk tools, not unrestricted authority. It adds no external delivery connector and bypasses no legal or medical gate.

## Deployment and verification

Apply `0002_sharp_micromax.sql` after the earlier migrations. Preserve the existing public demo audience. Real production continues to require the staff memberships and separate public intake configuration described in CLIENT_INTAKE.md.

The API suite covers all three workspace modes, legacy record normalization, rejection of retired override writes, actual medical processing, administrator authorization, tenant isolation, stale policy decisions, interrupted approval recovery, and policy changes during provider calls. Human representation decisions, medical review and attorney approval/export gates remain enforced. Unattended scheduling and external notifications remain separate integrations. See `AUTOMATION_SIMPLIFICATION.md` for this change’s local verification results.
