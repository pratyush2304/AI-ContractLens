-- ContractLens AI Supabase Schema & RLS Migration
create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  plan_id text not null default 'pay-per-doc' check (plan_id in ('pay-per-doc', 'pro-monthly', 'agency-monthly')),
  credits_remaining integer not null default 5 check (credits_remaining >= 0),
  documents_analyzed_this_month integer not null default 0 check (documents_analyzed_this_month >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_email_idx on public.profiles (email);
alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create table if not exists public.analysis_history (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text not null,
  document_name text not null,
  file_type text not null,
  extraction_method text,
  perspective text,
  overall_risk_score integer not null,
  overall_risk_level text not null,
  word_count integer not null,
  provider_used text not null,
  clause_count integer not null default 0,
  analysis_json jsonb not null,
  analyzed_at timestamptz not null default now()
);

create index if not exists analysis_history_user_analyzed_idx
  on public.analysis_history (user_id, analyzed_at desc);

create index if not exists analysis_history_email_analyzed_idx
  on public.analysis_history (user_email, analyzed_at desc);

alter table public.analysis_history enable row level security;

create policy "Users can view own analysis history"
  on public.analysis_history
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can delete own analysis history"
  on public.analysis_history
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create table if not exists public.redeemed_orders (
  order_id text primary key,
  user_id uuid references auth.users(id) on delete set null,
  user_email text not null,
  plan_id text not null check (plan_id in ('pro-monthly', 'agency-monthly')),
  redeemed_at timestamptz not null default now()
);

create index if not exists redeemed_orders_user_id_idx on public.redeemed_orders (user_id);
alter table public.redeemed_orders enable row level security;

create table if not exists public.audit_logs (
  id text primary key,
  user_email text not null,
  user_role text not null,
  action text not null,
  detail text not null,
  risk_level text,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_created_at_idx on public.audit_logs (created_at desc);
alter table public.audit_logs enable row level security;

create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1));
  insert into public.profiles (id, email, name, role, plan_id, credits_remaining)
  values (new.id, lower(trim(new.email)), v_name, 'user', 'pay-per-doc', 5)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

create or replace function public.reserve_analysis_credit(p_user_id uuid, p_is_admin boolean default false)
returns table (
  allowed boolean,
  plan_id text,
  credits_remaining integer,
  documents_analyzed_this_month integer
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.profiles%rowtype;
begin
  update public.profiles
  set
    credits_remaining = case
      when public.profiles.plan_id = 'agency-monthly' or p_is_admin then public.profiles.credits_remaining
      else public.profiles.credits_remaining - 1
    end,
    documents_analyzed_this_month = public.profiles.documents_analyzed_this_month + 1,
    updated_at = now()
  where id = p_user_id
    and (
      public.profiles.plan_id = 'agency-monthly'
      or p_is_admin
      or public.profiles.credits_remaining > 0
    )
  returning * into v_row;

  if found then
    return query select true, v_row.plan_id, v_row.credits_remaining, v_row.documents_analyzed_this_month;
    return;
  end if;

  select * into v_row from public.profiles where id = p_user_id;
  if found then
    return query select false, v_row.plan_id, v_row.credits_remaining, v_row.documents_analyzed_this_month;
  else
    return query select false, 'pay-per-doc'::text, 0, 0;
  end if;
end;
$$;

revoke all on function public.reserve_analysis_credit(uuid, boolean) from public, anon, authenticated;
grant execute on function public.reserve_analysis_credit(uuid, boolean) to service_role;

create or replace function public.refund_analysis_credit(p_user_id uuid, p_is_admin boolean default false)
returns table (
  plan_id text,
  credits_remaining integer,
  documents_analyzed_this_month integer
)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.profiles%rowtype;
begin
  update public.profiles
  set
    credits_remaining = case
      when public.profiles.plan_id = 'agency-monthly' or p_is_admin then public.profiles.credits_remaining
      else public.profiles.credits_remaining + 1
    end,
    documents_analyzed_this_month = greatest(0, public.profiles.documents_analyzed_this_month - 1),
    updated_at = now()
  where id = p_user_id
  returning * into v_row;

  if found then
    return query select v_row.plan_id, v_row.credits_remaining, v_row.documents_analyzed_this_month;
  end if;
end;
$$;

revoke all on function public.refund_analysis_credit(uuid, boolean) from public, anon, authenticated;
grant execute on function public.refund_analysis_credit(uuid, boolean) to service_role;
