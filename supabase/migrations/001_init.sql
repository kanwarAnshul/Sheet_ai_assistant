-- SheetKrova Phase 1 Database Schema & Row Level Security
-- Source of truth: PRD & TRD (pages 7-8)
-- Run this in the Supabase SQL Editor.

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  name text,
  role text not null default 'member' check (role in ('member','admin'))
);

create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references files on delete cascade,
  number int not null,
  storage_path text not null,
  created_at timestamptz not null default now(),
  unique (file_id, number)
);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references files on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  request text not null,
  status text not null default 'running' check (status in
    ('running','waiting','review','applied','rejected','failed')),
  operations jsonb not null default '[]',
  error text,
  created_at timestamptz not null default now()
);

create table if not exists task_steps (
  id bigint generated always as identity primary key,
  task_id uuid not null references tasks on delete cascade,
  step int not null,
  tool text not null,
  input jsonb,
  result jsonb
);

create table if not exists workflows (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles on delete cascade,
  name text not null,
  operations jsonb not null
);

-- Data API privileges (needed when the project is created without
-- "Grant API access to new tables automatically")
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

-- Enable Row Level Security on every table
alter table profiles enable row level security;
alter table files enable row level security;
alter table versions enable row level security;
alter table tasks enable row level security;
alter table task_steps enable row level security;
alter table workflows enable row level security;

-- Read-only policies for authenticated users.
-- All writes go through the Express API (service role key with ownership checks).
drop policy if exists read_self on profiles;
create policy read_self on profiles for select using (id = auth.uid());

drop policy if exists own_files on files;
create policy own_files on files for select using (owner_id = auth.uid());

drop policy if exists own_versions on versions;
create policy own_versions on versions for select using (
  exists (select 1 from files f where f.id = file_id and f.owner_id = auth.uid())
);

drop policy if exists own_tasks on tasks;
create policy own_tasks on tasks for select using (user_id = auth.uid());

drop policy if exists own_steps on task_steps;
create policy own_steps on task_steps for select using (
  exists (select 1 from tasks t where t.id = task_id and t.user_id = auth.uid())
);

drop policy if exists own_workflows on workflows;
create policy own_workflows on workflows for select using (owner_id = auth.uid());

-- Storage setup (also configurable in Supabase Dashboard -> Storage):
-- Create a PRIVATE bucket named 'sheetagent-files'.
-- No public read/write policies are added because the API accesses Storage with the service role key
-- after verifying the user's JWT and file ownership.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sheetagent-files',
  'sheetagent-files',
  false,
  10485760,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'application/csv',
    'text/plain'
  ]
)
on conflict (id) do nothing;
