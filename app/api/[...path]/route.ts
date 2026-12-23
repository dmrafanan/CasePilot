import {env} from 'cloudflare:workers';
import {handleApi} from '../../../lib/casepilot/api';
import type {Env} from '../../../lib/casepilot/base';
export const dynamic='force-dynamic';
export const GET=(request:Request)=>handleApi(request,env as Env);
export const POST=GET;
export const PATCH=GET;
