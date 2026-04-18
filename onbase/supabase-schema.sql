-- Run this in your Supabase SQL editor

-- Concepts extracted from coaching sessions
create table coaching_nodes (
  id uuid default gen_random_uuid() primary key,
  label text not null,
  domain text not null check (domain in ('defense', 'offense', 'pitching', 'game-mgmt')),
  definition text,
  conditions jsonb default '[]',
  relations jsonb default '[]',
  exceptions jsonb default '[]',
  source_quote text,
  created_at timestamptz default now()
);

-- Conversation history for continuity across sessions
create table coaching_messages (
  id uuid default gen_random_uuid() primary key,
  session_id text not null,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz default now()
);

-- Indexes
create index on coaching_nodes (domain);
create index on coaching_messages (session_id);
create index on coaching_messages (created_at);

-- Enable RLS (disable for MVP if needed)
alter table coaching_nodes enable row level security;
alter table coaching_messages enable row level security;

-- Permissive policy for single-user MVP
create policy "allow all" on coaching_nodes for all using (true) with check (true);
create policy "allow all" on coaching_messages for all using (true) with check (true);
