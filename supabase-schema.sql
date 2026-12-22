create table if not exists public.hatupotezi_workspaces (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.hatupotezi_workspaces enable row level security;
grant select, insert, update, delete on public.hatupotezi_workspaces to authenticated;

drop policy if exists "Users can read their own workspace" on public.hatupotezi_workspaces;
create policy "Users can read their own workspace"
  on public.hatupotezi_workspaces for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can create their own workspace" on public.hatupotezi_workspaces;
create policy "Users can create their own workspace"
  on public.hatupotezi_workspaces for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own workspace" on public.hatupotezi_workspaces;
create policy "Users can update their own workspace"
  on public.hatupotezi_workspaces for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete their own workspace" on public.hatupotezi_workspaces;
create policy "Users can delete their own workspace"
  on public.hatupotezi_workspaces for delete
  to authenticated
  using ((select auth.uid()) = user_id);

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
