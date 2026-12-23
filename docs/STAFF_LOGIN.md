# Individual CasePilot staff accounts — 3.5.0

Employees sign in at `/staff` with their own email and password. `/staff/team` is
administrator-only and creates private invitations, cancels them, and revokes
staff access. Roles are Staff, Attorney, and Administrator. An administrator does
not automatically receive attorney approval permissions.

The existing `/` and `/intake` remain public fictional demos, isolated per browser.
They do not feed the signed-in employee workspace. Signed-in employees share the
configured `STAFF_TENANT`. Manual staff intake and sample matters can demonstrate
the entire workflow there. Configuring real client intake is a separate step;
when explicitly enabled in production, its tenant must match the intended firm.
This release does not add employee-to-client chat replies.

## Hosted configuration

A separate Supabase project, **CasePilot CCIA** (`kcfovdqevomhehiftvvv`, Singapore),
was created in the owner's existing organization on November 15, 2026. It is
independent of Harbor. Public signup was disabled in its dashboard. Email auth and
email confirmation were enabled; anonymous auth was disabled. The default Site
URL and the sole allowed redirect are
`https://ccia-casepilot.frutos3.chatgpt.site/staff/reset`.

Configure these server-only values through Sites, then deploy:

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | `https://kcfovdqevomhehiftvvv.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Public API key used only by the server adapter |
| `SUPABASE_SECRET_KEY` | Backend key, never client code or source control |
| `STAFF_SESSION_SECRET` | Independent random secret of at least 32 characters |
| `STAFF_ADMIN_EMAIL` | `sabidorafanan@gmail.com` |
| `STAFF_TENANT` | `casepilot:staff-evaluation` |
| `STAFF_SITE_ORIGIN` | `https://ccia-casepilot.frutos3.chatgpt.site` |

Leave `APP_MODE=demo`, `PUBLIC_DEMO=true`, and the existing demo secret intact.
Employee identities are real logins, but case content and legal approvals remain
fictional evaluation work. A verified login is not proof of an attorney's license.
The employee API never accepts the demo role selector as authority.

Without complete auth configuration, staff access fails closed and the login
page reports setup pending. Public demonstrations continue separately.

## First administrator

1. Finish the backend key configuration privately. An ignored local `.dev.vars`
   may be used to transfer a key into Sites without pasting it into chat.
2. Invite `sabidorafanan@gmail.com` through the separate project's Supabase Users
   dashboard or server-side Auth invite API. Do not choose the owner's password.
3. The owner opens the email account link and chooses their name and password on
   `/staff/reset`. The default Supabase confirmation link is supported; the app
   removes provider tokens from the address bar immediately and verifies the
   user with Supabase before granting any membership.
4. The confirmed configured email binds once to its stable Supabase user ID as
   administrator. A revoked or already bound email cannot bootstrap a new user.
5. Use Team access to invite employees as Staff, Attorney, or Administrator.

Team invitations are returned as private links. They are not emailed
automatically. Share them only with their intended recipient. The email-bound,
single-use token expires after 48 hours; only its SHA-256 hash is stored. A new
invitation cancels earlier pending invitations for that email. New users choose
a password of 15–128 characters. Existing users must use their existing password;
the admin API never overwrites it. Recovery uses Supabase email delivery.

For recovery email templates, either keep Supabase's default confirmation URL or
use `https://ccia-casepilot.frutos3.chatgpt.site/staff/reset#token_hash={{ .TokenHash }}&type=recovery`.
For invite templates use the same path with `type=invite`. Disable email link
tracking. Default Supabase mail is limited to organization-team addresses and
provider quotas; configure custom SMTP before relying on other staff recovery.

## Sessions, roles, and accountability

The browser receives a random HttpOnly, SameSite=Lax, Secure, host-only session
cookie. Only its hash is stored. Provider access and refresh tokens are encrypted
with AES-GCM in D1 and bound to the session hash. Sessions have an absolute
eight-hour lifetime and refresh under a database lease. Each employee API call
verifies the current Supabase user and active D1 membership. Provider metadata,
browser role headers, ChatGPT identity headers, demo cookies, and client cookies
cannot authenticate to `/api/employee/*` or team management.

Revocation removes application sessions and pending invitations immediately.
Password updates invalidate previous application sessions. Logout invalidates
the local session even during a provider outage. Staff auth mutations enforce
same-origin JSON requests, custom action headers, bounded bodies, and durable
network/email rate limits. Passwords are neither stored nor logged by CasePilot.
MFA is not implemented or claimed.

Approvals store account ID, name, email, role, time, and review note. Activity
shows reviewer names with account IDs retained in the audit record and export.
Display names are user-provided labels, not verified legal qualifications.

## Verification

Both the 73-test portable suite and the 73-test Miniflare D1/R2 suite pass,
including 11 staff auth checks covering login,
cookie encryption, invitation integrity, roles, same-firm sharing, public-demo
isolation, named attorney approvals, password changes, revocation, and logout.
Both use a mocked Supabase service and real PDF parsing; the portable suite uses
in-memory SQLite and the normal suite uses isolated Miniflare D1/R2 bindings.
TypeScript passes. Actual first-admin sign-in, email delivery, and hosted auth
remain pending until the backend key and owner-chosen password are configured.
The new schema is `0003_amazing_ma_gnuci.sql`, after the three existing migrations.
