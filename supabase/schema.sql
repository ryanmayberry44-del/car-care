-- Car Care database schema. Paste into Supabase > SQL Editor > New query > Run.
-- Safe to run more than once.

create extension if not exists pgcrypto;

create table if not exists vehicles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  year int, make text, model text, trim text, engine text, vin text,
  purchase_date date,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  vehicle_id uuid not null references vehicles on delete cascade,
  name text not null,
  interval_miles int,      -- repeat every N miles
  interval_months int,     -- repeat every N months
  first_miles int,         -- optional different first interval
  first_months int,
  base_miles int,          -- counted from here until a service is logged
  base_date date,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists odometer (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  vehicle_id uuid not null references vehicles on delete cascade,
  date date not null default current_date,
  miles int not null,
  created_at timestamptz not null default now()
);

create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  vehicle_id uuid not null references vehicles on delete cascade,
  date date not null,
  miles int,
  cost numeric(10,2),
  shop text,
  notes text,
  item_ids uuid[] not null default '{}',
  photo_path text,
  created_at timestamptz not null default now()
);

create table if not exists push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

-- Used only by the reminder job (service key): what was already sent.
create table if not exists notify_log (
  user_id uuid not null references auth.users on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Private settings for the reminder job. No policies, so only the service key can read it.
create table if not exists app_secrets (key text primary key, value text not null);

-- The push public key (created by the reminder job) is readable by signed-in users.
create or replace function vapid_public_key() returns text
language sql stable security definer set search_path = public as $$
  select value from app_secrets where key = 'vapid_public_key'
$$;
revoke execute on function vapid_public_key() from public, anon;
grant execute on function vapid_public_key() to authenticated;

create index if not exists items_vehicle on items(vehicle_id);
create index if not exists odometer_vehicle on odometer(vehicle_id, date);
create index if not exists services_vehicle on services(vehicle_id, date);

-- Row level security: each signed-in user sees only their own rows.
do $$
declare t text;
begin
  foreach t in array array['vehicles','items','odometer','services','push_subs'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists own on %I', t);
    execute format('create policy own on %I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
alter table notify_log enable row level security;
alter table app_secrets enable row level security;

-- Receipt photos: private bucket, files stored under <user id>/...
insert into storage.buckets (id, name, public)
values ('receipts', 'receipts', false)
on conflict (id) do nothing;

drop policy if exists "receipts own" on storage.objects;
create policy "receipts own" on storage.objects for all to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);

-- Explicit API grants (RLS above still limits rows to their owner).
grant select, insert, update, delete on vehicles, items, odometer, services, push_subs to authenticated;
grant all on all tables in schema public to service_role;
