import type {Env, Actor} from '../casepilot/base';
import {StaffError, requireMember} from './access';
import {sessionIdentity} from './session';

export async function employeeActor(request: Request, env: Env): Promise<Actor> {
  const identity = await sessionIdentity(env.DB, env, request);
  if (!identity) throw new StaffError('Sign in with your staff email and password.', 401);
  const member = await requireMember(env.DB, identity, env);
  return {id: member.user_id, tenant: member.tenant, role: member.role, demo: env.APP_MODE !== 'production', employee: true, name: member.display_name, email: member.email, requestId: crypto.randomUUID()};
}
