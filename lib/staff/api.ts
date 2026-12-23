import {z} from 'zod';
import {type Env, type Actor, parseJson, auditStmt, all} from '../casepilot/base';
import {acceptInvite, createInvite, memberFor, normalizeEmail, requireMember, revokeAccess, StaffError, tokenHash} from './access';
import {endSession, rateLimit, sessionIdentity, startSession} from './session';
import {authConfigured, providerRequest, requireAuthConfig, validPassword, verifiedIdentity, type ProviderSession, type ProviderUser} from './supabase';

const json = (data: unknown, status = 200, cookie?: string) => Response.json(data, {status, headers: {'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer', ...(cookie?{'Set-Cookie':cookie}:{})}});
const emailZ = z.string().trim().email().max(254).transform(normalizeEmail);
const loginError = () => new StaffError('We could not sign you in. Check your email and password, or use your invitation or password reset link.', 401);
const nameZ = z.string().trim().min(2).max(100);
function trustedOrigin(request: Request, env: Env) {
  const origin = new URL(request.url).origin;
  if (request.headers.get('origin') !== origin || request.headers.get('x-casepilot-action') !== '1') throw new StaffError('Use this website to manage your account.', 403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new StaffError('Send a JSON request.', 415);
  if (env.STAFF_SITE_ORIGIN && env.STAFF_SITE_ORIGIN !== origin) throw new StaffError('Staff sign-in is not configured for this website.', 503);
  return origin;
}
const auditActor = (member: {user_id:string; tenant:string; role:Actor['role']; display_name:string; email:string}, env: Env): Actor => ({id:member.user_id,tenant:member.tenant,role:member.role,name:member.display_name,email:member.email,employee:true,demo:env.APP_MODE!=='production',requestId:crypto.randomUUID()});

export async function staffApi(request: Request, env: Env, path: string[]) {
  if (request.method === 'GET' && path.length === 1) {
    const identity = await sessionIdentity(env.DB, env, request);
    const member = identity ? await memberFor(env.DB, identity, env) : null;
    return json({member, authReady: authConfigured(env)});
  }
  if (request.method === 'GET' && path[1] === 'team') {
    const admin = await requireMember(env.DB, await sessionIdentity(env.DB, env, request), env, true);
    return json({members:await all(env,'SELECT user_id,email,display_name,role,status,created_at FROM staff_members WHERE tenant=? ORDER BY created_at',admin.tenant),invites:await all(env,'SELECT id,email,role,created_at,expires_at,accepted_at,revoked_at FROM staff_invites WHERE tenant=? ORDER BY created_at DESC LIMIT 100',admin.tenant)});
  }
  if (request.method !== 'POST') throw new StaffError('Account endpoint not found.', 404);
  const origin = trustedOrigin(request, env);
  const data = z.record(z.string(),z.unknown()).parse(await parseJson(request, 8192));
  if (data.action === 'logout') return json({signedOut:true},200,await endSession(env.DB, env, request));
  requireAuthConfig(env);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  await rateLimit(env.DB,ip,'staff-auth-ip',30,15*60000);
  if (path[1] === 'team') {
    const admin = await requireMember(env.DB, await sessionIdentity(env.DB, env, request), env, true), a = auditActor(admin, env);
    if (data.action === 'invite') {
      const input = z.object({action:z.literal('invite'),email:emailZ,role:z.enum(['staff','attorney','admin'])}).strict().parse(data);
      const invitation = await createInvite(env.DB,admin,input.email,input.role);
      await auditStmt(env,a,'staff.invited',invitation.id,null,{email:invitation.email,role:invitation.role}).run();
      return json({url:origin+'/staff/accept#invite='+invitation.token,email:invitation.email,expiresAt:invitation.expiresAt,delivery:'link'},201);
    }
    if (data.action === 'cancel') {
      const input=z.object({action:z.literal('cancel'),id:z.string().uuid()}).strict().parse(data);
      await env.DB.batch([env.DB.prepare('UPDATE staff_invites SET revoked_at=? WHERE id=? AND tenant=? AND accepted_at IS NULL AND revoked_at IS NULL').bind(Date.now(),input.id,admin.tenant),auditStmt(env,a,'staff.invite_cancelled',input.id)]);
      return json({cancelled:true});
    }
    if (data.action === 'revoke') {
      const input=z.object({action:z.literal('revoke'),userId:z.string().min(1).max(100)}).strict().parse(data);
      await revokeAccess(env.DB,admin,input.userId);
      await auditStmt(env,a,'staff.revoked',input.userId).run();
      return json({revoked:true});
    }
    throw new StaffError('Unknown team action.');
  }
  if (data.action === 'recover') {
    const email=emailZ.parse(data.email);
    await rateLimit(env.DB,email,'staff-recover-email',3,3600000);
    if (!env.STAFF_SITE_ORIGIN) throw new StaffError('Password recovery is being configured.',503);
    // Do not reveal whether an email has an account or a CasePilot membership.
    const allowed=await env.DB.prepare("SELECT user_id FROM staff_members WHERE email=? AND tenant=? AND status='active'").bind(email,env.STAFF_TENANT).first();
    if (allowed || email===normalizeEmail(env.STAFF_ADMIN_EMAIL||'')) {
      try {await providerRequest(env,'/recover?redirect_to='+encodeURIComponent(origin+'/staff/reset'),{email});}
      catch(e) {if(e instanceof StaffError && [429,503].includes(e.status)) throw e;}
    }
    return json({message:'If this email has an eligible account, a password reset link will arrive shortly. Check your spam folder too.'});
  }
  if (data.action === 'reset') {
    const input=z.object({action:z.literal('reset'),password:z.string(),tokenHash:z.string().regex(/^[a-zA-Z0-9_-]{32,512}$/).optional(),type:z.enum(['recovery','invite']).default('recovery'),accessToken:z.string().min(20).max(8192).optional(),refreshToken:z.string().min(10).max(2048).optional(),name:nameZ.optional()}).strict().parse(data);
    const password=validPassword(input.password);
    let session: ProviderSession;
    if(input.tokenHash) session=await providerRequest<ProviderSession>(env,'/verify',{type:input.type,token_hash:input.tokenHash});
    else if(input.accessToken&&input.refreshToken) session={access_token:input.accessToken,refresh_token:input.refreshToken,expires_in:300};
    else throw new StaffError('Open the complete account link from your email.');
    const identity=verifiedIdentity(await providerRequest<ProviderUser>(env,'/user',undefined,{token:session.access_token}));
    const member=await requireMember(env.DB,identity,env);
    await providerRequest(env,'/user',{password},{token:session.access_token,method:'PUT'});
    await env.DB.batch([env.DB.prepare('DELETE FROM staff_auth_sessions WHERE user_id=?').bind(identity.userId),...(input.name?[env.DB.prepare('UPDATE staff_members SET display_name=?,updated_at=? WHERE user_id=?').bind(input.name,Date.now(),identity.userId)]:[]),auditStmt(env,auditActor(member,env),'staff.password_changed',identity.userId)]);
    // Password updates can rotate or invalidate provider tokens. Require a fresh password login.
    session=await providerRequest<ProviderSession>(env,'/token?grant_type=password',{email:identity.email,password});
    return json({signedIn:true},200,await startSession(env.DB,env,request,session,identity));
  }
  if(data.action!=='login'&&data.action!=='accept') throw new StaffError('Unknown account action.');
  const email=emailZ.parse(data.email);
  if(typeof data.password!=='string'||!data.password||data.password.length>1024) throw loginError();
  await rateLimit(env.DB,email,'staff-login-email',10,15*60000);
  let displayName='';
  if(data.action==='accept') {
    displayName=nameZ.parse(data.name);
    if(typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token)) throw new StaffError('Invalid invitation.',410);
    const invite=await env.DB.prepare('SELECT email FROM staff_invites WHERE token_hash=? AND tenant=? AND email=? AND expires_at>? AND accepted_at IS NULL AND revoked_at IS NULL').bind(await tokenHash(data.token),env.STAFF_TENANT,email,Date.now()).first();
    if(!invite) throw new StaffError('This invitation expired, was cancelled, was used, or belongs to another email.',410);
  }
  let session:ProviderSession;
  try {session=await providerRequest<ProviderSession>(env,'/token?grant_type=password',{email,password:data.password});}
  catch(e) {
    if(!(e instanceof StaffError)||e.status!==401) throw e;
    if(data.action!=='accept') throw loginError();
    const password=validPassword(data.password);
    // Possession of the private, email-bound invite permits first-time creation only.
    // The admin API never overwrites an existing account's password.
    try {await providerRequest(env,'/admin/users',{email,password,email_confirm:true},{admin:true});}
    catch(e) {if(e instanceof StaffError&&[429,503].includes(e.status)) throw e; throw loginError();}
    session=await providerRequest<ProviderSession>(env,'/token?grant_type=password',{email,password});
  }
  const identity=verifiedIdentity(await providerRequest<ProviderUser>(env,'/user',undefined,{token:session.access_token}));
  if(identity.email!==email) throw loginError();
  if(data.action==='accept') await acceptInvite(env.DB,identity,data.token,env.STAFF_TENANT!,displayName);
  const member=await memberFor(env.DB,identity,env);
  if(!member) throw loginError();
  await auditStmt(env,auditActor(member,env),data.action==='accept'?'staff.invite_accepted':'staff.signed_in',identity.userId).run();
  return json({signedIn:true},200,await startSession(env.DB,env,request,session,identity));
}
