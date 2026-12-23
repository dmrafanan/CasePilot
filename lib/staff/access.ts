// Membership is keyed by the verified identity provider's stable user ID, never by a
// browser-supplied role or an email alone. This module also runs against SQLite
// in security tests; the runtime supplies the trusted identity and D1 binding.
export type Identity = { userId: string; email: string; provider?: "supabase" };
export type Member = { user_id: string; tenant: string; display_name: string; email: string; role: "admin" | "staff" | "attorney"; status: "active" | "revoked" };
export type StaffConfig = { STAFF_ADMIN_EMAIL?: string; STAFF_TENANT?: string };
export class StaffError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const tokenHash = async (token: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map(n => n.toString(16).padStart(2, "0")).join("");

export async function memberFor(db: D1Database, identity: Identity | null, config: StaffConfig): Promise<Member | null> {
  if (!identity || !config.STAFF_TENANT) return null;
  let member = await db.prepare("SELECT user_id,tenant,display_name,email,role,status FROM staff_members WHERE user_id=?").bind(identity.userId).first<Member>();
  if (member) return member.status === "active" && member.tenant === config.STAFF_TENANT ? member : null;
  const bootstrap = normalizeEmail(config.STAFF_ADMIN_EMAIL || "");
  if (bootstrap && normalizeEmail(identity.email) === bootstrap) {
    // The unique email and user ID bind bootstrap once; revocation never regrants it.
    await db.prepare("INSERT OR IGNORE INTO staff_members(user_id,tenant,display_name,email,role,status,provider,created_at,updated_at) VALUES(?,?,?,?,'admin','active','supabase',?,?)")
      .bind(identity.userId, config.STAFF_TENANT, identity.email, bootstrap, Date.now(), Date.now()).run();
    member = await db.prepare("SELECT user_id,tenant,display_name,email,role,status FROM staff_members WHERE user_id=?").bind(identity.userId).first<Member>();
    return member?.status === "active" && member.tenant === config.STAFF_TENANT ? member : null;
  }
  return null;
}

export async function requireMember(db: D1Database, identity: Identity | null, config: StaffConfig, admin = false) {
  const member = await memberFor(db, identity, config);
  if (!member || (admin && member.role !== "admin")) throw new StaffError(admin ? "Administrator access is required." : "An active agent account is required. Ask your administrator for an invitation.", 403);
  return member;
}

export async function createInvite(db: D1Database, admin: Member, emailInput: unknown, roleInput: unknown, now = Date.now()) {
  if (admin.role !== "admin" || admin.status !== "active") throw new StaffError("Administrator access is required.", 403);
  if (typeof emailInput !== "string" || emailInput.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(emailInput.trim())) throw new StaffError("Enter a valid email address.");
  if (roleInput !== "staff" && roleInput !== "attorney" && roleInput !== "admin") throw new StaffError("Choose staff, attorney, or administrator.");
  const email = normalizeEmail(emailInput);
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, "0")).join("");
  const hash = await tokenHash(token), id = crypto.randomUUID(), expiresAt = now + 48 * 60 * 60 * 1000;
  const results = await db.batch([
    db.prepare(`INSERT INTO staff_invites(id,tenant,email,role,token_hash,invited_by,created_at,expires_at,delivery)
      SELECT ?,?,?,?,?,?,?,?,'link' WHERE
      NOT EXISTS(SELECT 1 FROM staff_members WHERE email=? AND status='active') AND
      (SELECT COUNT(*) FROM staff_invites WHERE invited_by=? AND created_at>?)<20`)
      .bind(id, admin.tenant, email, roleInput, hash, admin.user_id, now, expiresAt, email, admin.user_id, now - 3600000),
    db.prepare("UPDATE staff_invites SET revoked_at=? WHERE email=? AND id<>? AND accepted_at IS NULL AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM staff_invites WHERE id=?)")
      .bind(now, email, id, id),
  ]);
  if (!results[0].meta.changes) throw new StaffError("This email already has active access, or you have reached the limit of 20 invitations per hour.", 409);
  return { id, email, role: roleInput, token, expiresAt };
}

export async function acceptInvite(db: D1Database, identity: Identity | null, token: unknown, tenant: string, displayName: string, now = Date.now()) {
  if (!identity) throw new StaffError("Sign in with your invited email before accepting.", 401);
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw new StaffError("This invitation is invalid or no longer available.", 410);
  const hash = await tokenHash(token), email = normalizeEmail(identity.email);
  // D1 batches are transactional. Consume first and only grant membership for
  // this transaction's claim. A second request cannot reuse the invitation.
  const claim = crypto.randomUUID();
  const results = await db.batch([
    db.prepare(`UPDATE staff_invites SET accepted_at=?,accepted_by=?,accept_claim=?
      WHERE token_hash=? AND email=? AND tenant=? AND expires_at>? AND accepted_at IS NULL AND revoked_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM staff_members WHERE email=? AND user_id<>?)
      AND NOT EXISTS(SELECT 1 FROM staff_members WHERE user_id=? AND email<>?)`)
      .bind(now, identity.userId, claim, hash, email, tenant, now, email, identity.userId, identity.userId, email),
    db.prepare(`INSERT INTO staff_members(user_id,tenant,display_name,email,role,status,provider,created_at,updated_at)
      SELECT ?,tenant,?,email,role,'active',?,?,? FROM staff_invites WHERE accept_claim=?
      ON CONFLICT(user_id) DO UPDATE SET role=excluded.role,status='active',display_name=excluded.display_name,provider=excluded.provider,updated_at=excluded.updated_at`)
      .bind(identity.userId, displayName, "supabase", now, now, claim),
  ]);
  if (!results[0].meta.changes || !results[1].meta.changes) throw new StaffError("This invitation has expired, was cancelled, was already used, or belongs to another email. Sign in with the invited email or ask for a new invitation.", 410);
}

export async function revokeAccess(db: D1Database, admin: Member, userId: unknown, now = Date.now()) {
  if (admin.role !== "admin" || admin.status !== "active") throw new StaffError("Administrator access is required.", 403);
  if (typeof userId !== "string" || userId === admin.user_id) throw new StaffError("You cannot revoke your own access.");
  const target = await db.prepare("SELECT user_id FROM staff_members WHERE user_id=? AND tenant=?").bind(userId, admin.tenant).first();
  if (!target) throw new StaffError("Staff member not found.", 404);
  await db.batch([
    db.prepare("UPDATE staff_members SET status='revoked',updated_at=? WHERE user_id=? AND tenant=?").bind(now, userId, admin.tenant),
    db.prepare("DELETE FROM staff_auth_sessions WHERE user_id=?").bind(userId),
    db.prepare("UPDATE staff_invites SET revoked_at=? WHERE email=(SELECT email FROM staff_members WHERE user_id=?) AND accepted_at IS NULL AND revoked_at IS NULL").bind(now, userId),
  ]);
}
