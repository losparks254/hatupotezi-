create table if not exists public.hatupotezi_workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.hatupotezi_workspaces enable row level security;
grant select, insert, update, delete on public.hatupotezi_workspaces to authenticated;

create table if not exists public.hatupotezi_mfa_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false
);

alter table public.hatupotezi_mfa_settings enable row level security;
revoke all on public.hatupotezi_mfa_settings from anon, authenticated;

create or replace function public.hatupotezi_mfa_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select enabled
    from public.hatupotezi_mfa_settings
    where user_id = (select auth.uid())
  ), false);
$$;

revoke all on function public.hatupotezi_mfa_required() from public;
grant execute on function public.hatupotezi_mfa_required() to authenticated;

create or replace function public.set_hatupotezi_mfa_enabled(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'authentication_required';
  end if;
  if (select auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'mfa_verification_required';
  end if;
  insert into public.hatupotezi_mfa_settings (user_id, enabled)
  values ((select auth.uid()), p_enabled)
  on conflict (user_id) do update set enabled = excluded.enabled;
end;
$$;

revoke all on function public.set_hatupotezi_mfa_enabled(boolean) from public;
grant execute on function public.set_hatupotezi_mfa_enabled(boolean) to authenticated;

drop policy if exists "Users can read their own workspace" on public.hatupotezi_workspaces;
create policy "Users can read their own workspace"
  on public.hatupotezi_workspaces for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and (not (select public.hatupotezi_mfa_required()) or (select auth.jwt()->>'aal') = 'aal2')
  );

drop policy if exists "Users can create their own workspace" on public.hatupotezi_workspaces;
create policy "Users can create their own workspace"
  on public.hatupotezi_workspaces for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and (not (select public.hatupotezi_mfa_required()) or (select auth.jwt()->>'aal') = 'aal2')
  );

drop policy if exists "Users can update their own workspace" on public.hatupotezi_workspaces;
create policy "Users can update their own workspace"
  on public.hatupotezi_workspaces for update
  to authenticated
  using (
    (select auth.uid()) = user_id
    and (not (select public.hatupotezi_mfa_required()) or (select auth.jwt()->>'aal') = 'aal2')
  )
  with check (
    (select auth.uid()) = user_id
    and (not (select public.hatupotezi_mfa_required()) or (select auth.jwt()->>'aal') = 'aal2')
  );

drop policy if exists "Users can delete their own workspace" on public.hatupotezi_workspaces;
create policy "Users can delete their own workspace"
  on public.hatupotezi_workspaces for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    and (not (select public.hatupotezi_mfa_required()) or (select auth.jwt()->>'aal') = 'aal2')
  );

create or replace function public.save_hatupotezi_workspace(
  p_data jsonb,
  p_expected_updated_at timestamptz
)
returns timestamptz
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_updated_at timestamptz := clock_timestamp();
begin
  if p_expected_updated_at is null then
    insert into public.hatupotezi_workspaces (user_id, data, updated_at)
    values (auth.uid(), p_data, v_updated_at)
    on conflict (user_id) do nothing;
    if not found then
      raise exception 'workspace_conflict';
    end if;
  else
    update public.hatupotezi_workspaces
    set data = p_data, updated_at = v_updated_at
    where user_id = auth.uid()
      and updated_at = p_expected_updated_at;
    if not found then
      raise exception 'workspace_conflict';
    end if;
  end if;
  return v_updated_at;
end;
$$;

revoke all on function public.save_hatupotezi_workspace(jsonb, timestamptz) from public;
grant execute on function public.save_hatupotezi_workspace(jsonb, timestamptz) to authenticated;
