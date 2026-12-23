-- Run against the separate CasePilot project only. No client records stored here.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists casepilot_private;
revoke all on schema casepilot_private from public, anon, authenticated;
create table if not exists casepilot_private.gateway_requests (
 nonce text primary key,
 created_at timestamptz not null default now()
);
alter table casepilot_private.gateway_requests enable row level security;
revoke all on casepilot_private.gateway_requests from public, anon, authenticated;
create index if not exists gateway_request_created on casepilot_private.gateway_requests(created_at);
