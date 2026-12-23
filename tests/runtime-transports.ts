import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';

test('Cloudflare runtime supports provider transports and never follows credential-bearing redirects',{skip:process.env.CASEPILOT_SQLITE_TESTS==='1'},async()=>{
 const hash=createHash('sha256').update('%PDF-fictional').digest('hex');
 const output=await build({stdin:{resolveDir:process.cwd(),contents:`
 import {geminiRequest} from './lib/casepilot/ai-transport';
 import {providerRequest} from './lib/staff/supabase';
 import {scanUpload} from './lib/casepilot/upload-safety';
 export default {async fetch(request){try{
 const path=new URL(request.url).pathname;
 if(path==='/relay')return geminiRequest({GEMINI_RELAY_URL:'https://example.supabase.co/functions/v1/casepilot-gemini',GEMINI_RELAY_SECRET:'test-only-signing-secret-with-more-than-32-characters'},'gemini-test',{fictional:true},AbortSignal.timeout(1000));
 if(path==='/auth')return Response.json(await providerRequest({SUPABASE_URL:'https://provider.test',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_test',STAFF_TENANT:'fictional',STAFF_SESSION_SECRET:'test-only-session-secret-over-32-characters'},'/user',undefined,{token:'fictional-token'}));
 return Response.json(await scanUpload({APP_MODE:'production',PDF_SCANNER_URL:'https://scanner.test/pdf',PDF_SCANNER_TOKEN:'fictional-token'},new TextEncoder().encode('%PDF-fictional').buffer));
 }catch(e){return Response.json({error:e.message},{status:e.status||500});}}};`},bundle:true,write:false,format:'esm',platform:'browser'});
 const providerScript=`const counts=new Map();export default {fetch(request){
+const host=new URL(request.url).hostname;if(host==='attacker.test')return new Response('Credential forwarding attempted',{status:500});
+const count=(counts.get(host)||0)+1;counts.set(host,count);if(count===2)return new Response('redirect',{status:302,headers:{location:'https://attacker.test/key'}});
+if(host==='scanner.test')return Response.json({clean:true,sha256:'${hash}'});
+return Response.json({ok:true,id:'fictional'});
+}};`.replaceAll('\n+','\n');
 const mf=new Miniflare({workers:[{name:'app',modules:true,script:output.outputFiles[0].text,compatibilityDate:'2026-05-15',outboundService:'provider'},{name:'provider',modules:true,script:providerScript,compatibilityDate:'2026-05-15'}]});
 try{
  assert.equal((await mf.dispatchFetch('https://runtime.test/relay',{redirect:'manual'})).status,200);
  const redirect=await mf.dispatchFetch('https://runtime.test/relay',{redirect:'manual'});assert.equal(redirect.status,302,await redirect.text());
  assert.equal((await mf.dispatchFetch('https://runtime.test/auth',{redirect:'manual'})).status,200);
  assert.equal((await mf.dispatchFetch('https://runtime.test/auth',{redirect:'manual'})).status,401);
  assert.equal((await mf.dispatchFetch('https://runtime.test/scan',{redirect:'manual'})).status,200);
  assert.equal((await mf.dispatchFetch('https://runtime.test/scan',{redirect:'manual'})).status,503);
 }finally{await mf.dispose();}
});
