// Idempotent schema, applied automatically on startup (see migrate.ts).
export const SCHEMA_SQL = /* sql */ `
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  username text not null unique,
  display_name text not null,
  bio text not null default '',
  avatar_blob_id uuid,
  storage_quota_bytes bigint not null default 1073741824,
  theme text not null default 'dark' check (theme in ('dark','light')),
  language text not null default 'ar' check (language in ('ar','en')),
  default_file_visibility text not null default 'private' check (default_file_visibility in ('private','public')),
  is_public_profile boolean not null default true,
  token_version int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_resets_user_idx on password_resets(user_id);

-- Blob storage (chunked bytea in Postgres)
create table if not exists blobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  size_bytes bigint not null default 0,
  chunk_size int not null,
  chunk_count int not null default 0,
  sha256 text,
  kind text not null default 'file',
  complete boolean not null default false,
  backend text not null default 'pg' check (backend in ('pg','s3')),
  created_at timestamptz not null default now()
);
create index if not exists blobs_owner_idx on blobs(owner_id);

create table if not exists file_blobs (
  id uuid not null references blobs(id) on delete cascade,
  owner_id uuid not null,
  chunk_index int not null,
  data bytea not null,
  primary key (id, chunk_index)
);
create index if not exists file_blobs_owner_idx on file_blobs(owner_id);

create table if not exists folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  parent_id uuid references folders(id) on delete cascade,
  name text not null,
  color text not null default '#3b82f6',
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists folders_user_idx on folders(user_id);
create index if not exists folders_parent_idx on folders(parent_id);

create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  folder_id uuid references folders(id) on delete set null,
  name text not null,
  original_name text not null,
  mime_type text not null default 'application/octet-stream',
  category text not null check (category in ('image','video','audio','gif','pdf','archive','document','project','other')),
  size_bytes bigint not null default 0,
  blob_id uuid references blobs(id) on delete set null,
  thumb_blob_id uuid references blobs(id) on delete set null,
  sha256_hash text,
  width int,
  height int,
  duration_seconds numeric,
  bitrate int,
  fps numeric,
  is_favorite boolean not null default false,
  is_public boolean not null default false,
  notes text not null default '',
  is_deleted boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists files_user_idx on files(user_id);
create index if not exists files_folder_idx on files(folder_id);
create index if not exists files_user_category_idx on files(user_id, category);
create index if not exists files_user_hash_idx on files(user_id, sha256_hash);
create index if not exists files_user_deleted_idx on files(user_id, is_deleted);

create table if not exists tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  color text not null default '#8b5cf6',
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists file_tags (
  file_id uuid not null references files(id) on delete cascade,
  tag_id uuid not null references tags(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  primary key (file_id, tag_id)
);
create index if not exists file_tags_user_idx on file_tags(user_id);
create index if not exists file_tags_tag_idx on file_tags(tag_id);

create table if not exists albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  description text not null default '',
  cover_file_id uuid references files(id) on delete set null,
  is_public boolean not null default false,
  share_token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists albums_user_idx on albums(user_id);

create table if not exists album_items (
  album_id uuid not null references albums(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  position int not null default 0,
  primary key (album_id, file_id)
);

create table if not exists playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null,
  description text not null default '',
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists playlists_user_idx on playlists(user_id);

create table if not exists playlist_items (
  playlist_id uuid not null references playlists(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  position int not null default 0,
  primary key (playlist_id, file_id)
);

create table if not exists share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  token text not null unique,
  is_active boolean not null default true,
  allow_download boolean not null default true,
  expires_at timestamptz,
  view_count int not null default 0,
  download_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists share_links_user_idx on share_links(user_id);
create index if not exists share_links_file_idx on share_links(file_id);

create table if not exists media_renditions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  quality_label text not null,
  format text not null default 'mp4',
  width int,
  height int,
  size_bytes bigint,
  blob_id uuid references blobs(id) on delete set null,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed','canceled')),
  progress int not null default 0,
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists renditions_user_idx on media_renditions(user_id);
create index if not exists renditions_file_idx on media_renditions(file_id);

create table if not exists export_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  job_type text not null check (job_type in ('video_quality','format_export','zip_export','video_custom','video_edit','slides_video')),
  source_file_ids uuid[] not null default '{}',
  source_folder_id uuid,
  source_album_id uuid,
  rendition_id uuid references media_renditions(id) on delete set null,
  target_format text,
  target_quality text,
  options jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','processing','completed','failed','canceled')),
  progress int not null default 0,
  output_name text,
  output_mime text,
  output_size_bytes bigint,
  output_blob_id uuid references blobs(id) on delete set null,
  error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create index if not exists export_jobs_user_idx on export_jobs(user_id, created_at desc);

create table if not exists activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  action text not null,
  target_type text,
  target_id uuid,
  target_name text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists activity_user_idx on activity_logs(user_id, created_at desc);

create table if not exists ideas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  title text not null default '',
  content text not null default '',
  color text not null default 'default',
  category text not null default 'general',
  tags text[] not null default '{}',
  checklist jsonb not null default '[]',
  attached_file_ids uuid[] not null default '{}',
  is_pinned boolean not null default false,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ideas_user_idx on ideas(user_id, updated_at desc);

create table if not exists studio_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('doc','slides')),
  title text not null default '',
  content_json jsonb not null default '{}',
  is_locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists studio_projects_user_idx on studio_projects(user_id, kind, updated_at desc);
`;
