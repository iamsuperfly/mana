-- Mana pre-funded judge wallet pool.
--
-- The mana-fund Edge Function claims one ready sender and recipient pair
-- from this table so the first screen is ready in seconds instead of
-- waiting on Friendbot, trustlines and issuer funding. Refill runs in
-- the background behind a single lease row.
--
-- Testnet only. Rows hold test wallet secrets, so row level security is
-- on with no policies: only the service role used by the Edge Function
-- can read or write. Nothing here is reachable with the anon key.

create extension if not exists pgcrypto;

create table if not exists public.mana_judge_pool (
  id uuid primary key default gen_random_uuid(),
  sender_public text not null unique,
  sender_secret text not null,
  recipient_public text not null unique,
  recipient_secret text not null,
  status text not null default 'ready'
    check (status in ('ready', 'claimed')),
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists mana_judge_pool_ready_idx
  on public.mana_judge_pool (status, created_at);

-- One row, id 1. locked_until is the refill lease: a refill claims it
-- for 180 seconds so two refills cannot race and overfill the pool.
create table if not exists public.mana_judge_pool_lock (
  id integer primary key check (id = 1),
  locked_until timestamptz not null default now()
);

insert into public.mana_judge_pool_lock (id)
values (1)
on conflict (id) do nothing;

alter table public.mana_judge_pool enable row level security;
alter table public.mana_judge_pool_lock enable row level security;

revoke all on public.mana_judge_pool from public, anon, authenticated;
revoke all on public.mana_judge_pool_lock from public, anon, authenticated;
grant select, insert, update, delete on public.mana_judge_pool to service_role;
grant select, update on public.mana_judge_pool_lock to service_role;

-- Claim the oldest ready pair. The row is marked claimed in the same
-- statement, and skip locked means two judges never get the same pair.
-- ready_left tells the Edge Function whether to refill in the background.
create or replace function public.claim_mana_judge_pair()
returns table (
  sender_public text,
  sender_secret text,
  recipient_public text,
  recipient_secret text,
  ready_left bigint
)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  picked uuid;
begin
  select id into picked from public.mana_judge_pool
   where status = 'ready' order by created_at limit 1 for update skip locked;
  if picked is null then
    return query select null::text, null::text, null::text, null::text,
      (select count(*) from public.mana_judge_pool where status = 'ready');
    return;
  end if;
  update public.mana_judge_pool
     set status = 'claimed', claimed_at = now()
   where id = picked;
  return query
    select p.sender_public, p.sender_secret,
           p.recipient_public, p.recipient_secret,
           (select count(*) from public.mana_judge_pool where status = 'ready')
      from public.mana_judge_pool p
     where p.id = picked;
end;
$function$;

-- Take the refill lease. True only for the caller that wins it.
create or replace function public.claim_mana_judge_refill()
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare ok boolean;
begin
  update public.mana_judge_pool_lock
     set locked_until = now() + interval '180 seconds'
   where id = 1 and locked_until <= now()
  returning true into ok;
  return coalesce(ok, false);
end;
$function$;

-- Release the refill lease when a refill finishes or fails.
create or replace function public.release_mana_judge_refill()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  update public.mana_judge_pool_lock set locked_until = now() where id = 1;
end;
$function$;

revoke execute on function public.claim_mana_judge_pair() from public, anon, authenticated;
revoke execute on function public.claim_mana_judge_refill() from public, anon, authenticated;
revoke execute on function public.release_mana_judge_refill() from public, anon, authenticated;
grant execute on function public.claim_mana_judge_pair() to service_role;
grant execute on function public.claim_mana_judge_refill() to service_role;
grant execute on function public.release_mana_judge_refill() to service_role;
