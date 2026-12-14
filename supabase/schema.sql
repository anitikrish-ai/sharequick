-- QuickSave Supabase PostgreSQL Schema, RLS, Share Links & Realtime
-- Run this inside your Supabase project's SQL Editor before or after adding deployment credentials.
-- Idempotent: safe to re-run on an existing QuickSave Supabase database.

create extension if not exists "pgcrypto" with schema extensions;

-- 1. Profiles & unique private Email-to-Save aliases
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  email_alias text unique not null default ('save+' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10) || '@save.quicksave.app'),
  created_at timestamptz not null default now()
);

-- 2. Folders / Collections
create table if not exists public.folders (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#2563eb',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- 3. Saved Items (strictly Links & Text)
create table if not exists public.saved_items (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  content text not null,
  url text,
  domain text,
  type text not null check (type in ('link', 'note')),
  language text,
  tags text[] not null default '{}',
  folder_id text,
  is_pinned boolean not null default false,
  is_favorite boolean not null default false,
  is_archived boolean not null default false,
  content_hash text not null,
  source text not null default 'web',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Migrate any older schema constraint/rows cleanly to link | note
do $$
begin
  update public.saved_items set type = 'note', language = null where type in ('code', 'snippet');
  alter table public.saved_items drop constraint if exists saved_items_type_check;
  alter table public.saved_items add constraint saved_items_type_check check (type in ('link', 'note'));
exception
  when undefined_table then null;
end $$;

-- 4. Public / Private Share Links (with optional bcrypt password hash & expiration)
create table if not exists public.share_links (
  id text primary key,
  slug text unique not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('item', 'folder')),
  target_id text not null,
  title text not null,
  password_hash text,
  expires_at timestamptz,
  is_revoked boolean not null default false,
  view_count integer not null default 0,
  created_at timestamptz not null default now()
);

-- 5. Email-to-Save Inbound Logs
create table if not exists public.email_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  from_email text not null,
  subject text not null,
  item_id text,
  received_at timestamptz not null default now()
);

create index if not exists idx_saved_items_user_updated on public.saved_items(user_id, updated_at desc);
create index if not exists idx_saved_items_user_hash on public.saved_items(user_id, content_hash);
create index if not exists idx_saved_items_user_type on public.saved_items(user_id, type);
create index if not exists idx_folders_user on public.folders(user_id);
create index if not exists idx_share_links_slug on public.share_links(slug);

-- Enable Row-Level Security
alter table public.profiles enable row level security;
alter table public.folders enable row level security;
alter table public.saved_items enable row level security;
alter table public.share_links enable row level security;
alter table public.email_logs enable row level security;

drop policy if exists "Users manage own profile" on public.profiles;
create policy "Users manage own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "Users manage own folders" on public.folders;
create policy "Users manage own folders" on public.folders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own saved items" on public.saved_items;
create policy "Users manage own saved items" on public.saved_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users manage own share links" on public.share_links;
create policy "Users manage own share links" on public.share_links
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users view own email logs" on public.email_logs;
create policy "Users view own email logs" on public.email_logs
  for select using (auth.uid() = user_id);

drop policy if exists "Users insert own email logs" on public.email_logs;
create policy "Users insert own email logs" on public.email_logs
  for insert with check (auth.uid() = user_id);

-- Auto-create profile when a new Supabase user registers
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
      split_part(coalesce(new.email, 'user'), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Rotate private Email-to-Save alias
create or replace function public.rotate_my_email_alias()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
  next_alias text;
begin
  if uid is null then
    raise exception 'Unauthorized';
  end if;
  next_alias := 'save+' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10) || '@save.quicksave.app';
  update public.profiles set email_alias = next_alias where id = uid;
  return next_alias;
end;
$$;

grant execute on function public.rotate_my_email_alias() to authenticated;

-- Create public or password-protected share link
create or replace function public.create_my_share_link(
  p_target_type text,
  p_target_id text,
  p_title text,
  p_password text default null,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
  v_id text := gen_random_uuid()::text;
  v_slug text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_hash text := null;
  v_now timestamptz := now();
  v_exists boolean := false;
begin
  if uid is null then
    raise exception 'Unauthorized';
  end if;

  if p_target_type = 'item' then
    select exists(select 1 from public.saved_items where id = p_target_id and user_id = uid and deleted_at is null) into v_exists;
  elsif p_target_type = 'folder' then
    select exists(select 1 from public.folders where id = p_target_id and user_id = uid and deleted_at is null) into v_exists;
  else
    raise exception 'Invalid target type';
  end if;

  if not v_exists then
    raise exception 'Target item or folder not found';
  end if;

  if p_password is not null and length(trim(p_password)) > 0 then
    v_hash := crypt(p_password, gen_salt('bf'));
  end if;

  insert into public.share_links (
    id, slug, user_id, target_type, target_id, title, password_hash, expires_at, is_revoked, view_count, created_at
  ) values (
    v_id, v_slug, uid, p_target_type, p_target_id, coalesce(nullif(trim(p_title), ''), 'Shared Item'), v_hash, p_expires_at, false, 0, v_now
  );

  return jsonb_build_object(
    'id', v_id,
    'slug', v_slug,
    'targetType', p_target_type,
    'targetId', p_target_id,
    'title', coalesce(nullif(trim(p_title), ''), 'Shared Item'),
    'hasPassword', (v_hash is not null),
    'expiresAt', p_expires_at,
    'isRevoked', false,
    'viewCount', 0,
    'createdAt', v_now
  );
end;
$$;

grant execute on function public.create_my_share_link(text, text, text, text, timestamptz) to authenticated;

-- Publicly read & unlock share links without exposing private tables or password hashes
create or replace function public.get_public_share(
  p_slug text,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_share public.share_links%rowtype;
  v_folder jsonb := null;
  v_items jsonb := '[]'::jsonb;
begin
  select * into v_share from public.share_links where slug = p_slug limit 1;
  if not found then
    return jsonb_build_object('error', 'Shared link not found.', 'status', 404);
  end if;

  if v_share.is_revoked then
    return jsonb_build_object('error', 'This shared link has been revoked by its owner.', 'status', 410);
  end if;

  if v_share.expires_at is not null and v_share.expires_at < now() then
    return jsonb_build_object('error', 'This shared link has expired.', 'status', 410);
  end if;

  if v_share.password_hash is not null then
    if p_password is null or length(p_password) = 0 then
      return jsonb_build_object(
        'requiresPassword', true,
        'share', jsonb_build_object(
          'id', v_share.id,
          'slug', v_share.slug,
          'targetType', v_share.target_type,
          'targetId', v_share.target_id,
          'title', v_share.title,
          'hasPassword', true,
          'expiresAt', v_share.expires_at,
          'isRevoked', v_share.is_revoked,
          'viewCount', v_share.view_count,
          'createdAt', v_share.created_at
        )
      );
    end if;

    if crypt(p_password, v_share.password_hash) <> v_share.password_hash then
      return jsonb_build_object('error', 'Incorrect password.', 'status', 401);
    end if;
  end if;

  update public.share_links set view_count = view_count + 1 where id = v_share.id;
  v_share.view_count := v_share.view_count + 1;

  if v_share.target_type = 'item' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id,
      'userId', i.user_id,
      'title', i.title,
      'content', i.content,
      'url', i.url,
      'domain', i.domain,
      'type', i.type,
      'language', null,
      'tags', to_jsonb(i.tags),
      'folderId', i.folder_id,
      'isPinned', i.is_pinned,
      'isFavorite', i.is_favorite,
      'isArchived', i.is_archived,
      'contentHash', i.content_hash,
      'source', i.source,
      'createdAt', i.created_at,
      'updatedAt', i.updated_at,
      'deletedAt', i.deleted_at,
      'syncStatus', 'synced'
    )), '[]'::jsonb)
    into v_items
    from public.saved_items i
    where i.id = v_share.target_id and i.user_id = v_share.user_id and i.deleted_at is null;
  else
    select jsonb_build_object(
      'id', f.id,
      'userId', f.user_id,
      'name', f.name,
      'color', f.color,
      'createdAt', f.created_at,
      'updatedAt', f.updated_at,
      'deletedAt', f.deleted_at
    )
    into v_folder
    from public.folders f
    where f.id = v_share.target_id and f.user_id = v_share.user_id and f.deleted_at is null;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id,
      'userId', i.user_id,
      'title', i.title,
      'content', i.content,
      'url', i.url,
      'domain', i.domain,
      'type', i.type,
      'language', null,
      'tags', to_jsonb(i.tags),
      'folderId', i.folder_id,
      'isPinned', i.is_pinned,
      'isFavorite', i.is_favorite,
      'isArchived', i.is_archived,
      'contentHash', i.content_hash,
      'source', i.source,
      'createdAt', i.created_at,
      'updatedAt', i.updated_at,
      'deletedAt', i.deleted_at,
      'syncStatus', 'synced'
    ) order by i.is_pinned desc, i.updated_at desc), '[]'::jsonb)
    into v_items
    from public.saved_items i
    where i.folder_id = v_share.target_id and i.user_id = v_share.user_id and i.deleted_at is null;
  end if;

  return jsonb_build_object(
    'requiresPassword', false,
    'share', jsonb_build_object(
      'id', v_share.id,
      'slug', v_share.slug,
      'targetType', v_share.target_type,
      'targetId', v_share.target_id,
      'title', v_share.title,
      'hasPassword', (v_share.password_hash is not null),
      'expiresAt', v_share.expires_at,
      'isRevoked', v_share.is_revoked,
      'viewCount', v_share.view_count,
      'createdAt', v_share.created_at
    ),
    'folder', v_folder,
    'items', v_items
  );
end;
$$;

grant execute on function public.get_public_share(text, text) to anon, authenticated;

-- Wipe all data RPC for "Clear All Data & Existence"
create or replace function public.wipe_my_quicksave_data()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Unauthorized';
  end if;
  delete from public.email_logs where user_id = uid;
  delete from public.share_links where user_id = uid;
  delete from public.saved_items where user_id = uid;
  delete from public.folders where user_id = uid;
  delete from public.profiles where id = uid;
end;
$$;

grant execute on function public.wipe_my_quicksave_data() to authenticated;

-- Enable Realtime across devices safely
do $$
begin
  alter publication supabase_realtime add table public.saved_items;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.folders;
exception
  when duplicate_object then null;
end $$;
