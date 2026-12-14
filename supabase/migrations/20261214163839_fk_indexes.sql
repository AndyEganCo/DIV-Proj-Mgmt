-- Indexes for the project foreign keys the Supabase performance advisor flagged
create index if not exists imports_project_idx on public.imports (project_id);
create index if not exists locations_project_idx on public.locations (project_id);
create index if not exists lookups_project_idx on public.lookups (project_id);
