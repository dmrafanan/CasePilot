# CasePilot demo releases

GitHub Actions checks pull requests to main. A push to main or manual run on main also deploys the tested build to the ccia-casepilot-demo Worker. This does not publish the ChatGPT Site.

Before the first push, enable Actions and create the cloudflare-demo environment restricted to main. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN as environment secrets. Scope the token to the intended account with Workers Scripts, D1 and Workers R2 Storage edit access. Enable workers.dev and R2 first. The script creates missing demo resources with the Worker name. Confirm the account and billing settings before enabling this environment.

Require the verify check before merging. Watch the first run for the workers.dev URL and confirmation of the release SHA, database, intake and draft resume. Each smoke test creates a synthetic draft. Re-run a failed deploy only while the commit still heads main.

Migrations run before publication. Keep them compatible with the previous Worker. A failed smoke test marks the run failed but does not roll back a published Worker or migrations. Revert the change on main for a fresh deployment, or restore a known compatible Worker version in Cloudflare and fix migrations forward.
