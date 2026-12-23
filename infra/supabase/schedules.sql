-- Apply only after the worker is deployed, its token is approved/configured in
-- Vault, and an authenticated invocation plus D1 readback has succeeded.
-- Upsert by stable names; no secrets appear in stored cron command text.
select cron.schedule('casepilot-worker','* * * * *',$job$
 select net.http_post(
  url:='https://ccia-casepilot.frutos3.chatgpt.site/api/service/worker',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='casepilot_operations_token')),
  body:='{"action":"tick"}'::jsonb,timeout_milliseconds:=55000);
$job$);
select cron.schedule('casepilot-recovery','17 * * * *',$job$
 select net.http_post(
  url:='https://ccia-casepilot.frutos3.chatgpt.site/api/service/worker',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='casepilot_operations_token')),
  body:='{"action":"snapshot"}'::jsonb,timeout_milliseconds:=55000);
$job$);
select cron.schedule('casepilot-monitor','*/5 * * * *',$job$
 select net.http_post(
  url:='https://ccia-casepilot.frutos3.chatgpt.site/api/service/worker',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='casepilot_operations_token')),
  body:='{"action":"monitor"}'::jsonb,timeout_milliseconds:=15000);
$job$);
