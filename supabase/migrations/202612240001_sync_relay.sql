-- Arzan Poosh authenticated sync relay foundation.
-- Apply only to a dedicated Supabase project after reviewing data location, retention and pricing.
-- No production credentials or real shop data belong in this repository.

create table if not exists public.arzan_sync_devices (
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  label text not null default '',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (owner_id, device_id)
);

create table if not exists public.arzan_sync_operations (
  server_cursor bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  operation_id text not null,
  device_id text not null,
  device_sequence bigint not null check (device_sequence > 0),
  schema_version integer not null check (schema_version > 0),
  operation_format text not null,
  client_created_at timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  unique (owner_id, operation_id),
  unique (owner_id, device_id, device_sequence),
  foreign key (owner_id, device_id)
    references public.arzan_sync_devices(owner_id, device_id)
    on delete restrict
);

create index if not exists arzan_sync_operations_owner_cursor_idx
  on public.arzan_sync_operations(owner_id, server_cursor);

alter table public.arzan_sync_devices enable row level security;
alter table public.arzan_sync_operations enable row level security;

-- Clients may access the relay only through the authenticated RPCs below.
revoke all on public.arzan_sync_devices from anon, authenticated;
revoke all on public.arzan_sync_operations from anon, authenticated;
revoke all on sequence public.arzan_sync_operations_server_cursor_seq from anon, authenticated;

create or replace function public.arzan_sync_register_device(
  p_device_id text,
  p_label text default ''
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if p_device_id is null or length(p_device_id) < 8 or length(p_device_id) > 160 then
    raise exception 'invalid_device_id' using errcode = '22023';
  end if;
  insert into public.arzan_sync_devices(owner_id, device_id, label, last_seen_at, revoked_at)
  values (v_user, p_device_id, left(coalesce(p_label, ''), 100), now(), null)
  on conflict (owner_id, device_id) do update
    set label = excluded.label, last_seen_at = now()
    where public.arzan_sync_devices.revoked_at is null;
  if not exists (
    select 1 from public.arzan_sync_devices
    where owner_id = v_user and device_id = p_device_id and revoked_at is null
  ) then raise exception 'device_revoked' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true, 'device_id', p_device_id);
end;
$$;

create or replace function public.arzan_sync_push_batch(
  p_device_id text,
  p_operations jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_item jsonb;
  v_count integer := 0;
  v_inserted integer := 0;
  v_operation_id text;
  v_sequence bigint;
  v_schema integer;
  v_format text;
  v_payload jsonb;
  v_created timestamptz;
  v_existing public.arzan_sync_operations%rowtype;
  v_cursor bigint;
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if not exists (
    select 1 from public.arzan_sync_devices
    where owner_id = v_user and device_id = p_device_id and revoked_at is null
  ) then raise exception 'device_not_registered_or_revoked' using errcode = '42501'; end if;
  if jsonb_typeof(p_operations) <> 'array' then raise exception 'operations_must_be_array' using errcode = '22023'; end if;
  if jsonb_array_length(p_operations) > 100 then raise exception 'batch_too_large' using errcode = '22023'; end if;

  for v_item in select value from jsonb_array_elements(p_operations)
  loop
    v_count := v_count + 1;
    v_operation_id := v_item->>'operationId';
    v_sequence := (v_item->>'sequence')::bigint;
    v_schema := coalesce((v_item->>'schemaVersion')::integer, 0);
    v_format := v_item->>'format';
    v_payload := v_item->'delta';
    v_created := nullif(v_item->>'createdAt', '')::timestamptz;

    if v_operation_id is null or length(v_operation_id) > 180
       or v_sequence is null or v_sequence < 1
       or v_schema < 1 or v_format is null or v_payload is null then
      raise exception 'invalid_operation_envelope' using errcode = '22023';
    end if;
    if (v_item->>'deviceId') is distinct from p_device_id then
      raise exception 'device_id_mismatch' using errcode = '22023';
    end if;

    insert into public.arzan_sync_operations(
      owner_id, operation_id, device_id, device_sequence,
      schema_version, operation_format, client_created_at, payload
    ) values (
      v_user, v_operation_id, p_device_id, v_sequence,
      v_schema, v_format, v_created, v_payload
    ) on conflict do nothing;

    if found then
      v_inserted := v_inserted + 1;
    else
      select * into v_existing
      from public.arzan_sync_operations
      where owner_id = v_user
        and (operation_id = v_operation_id
          or (device_id = p_device_id and device_sequence = v_sequence))
      limit 1;
      if not found
        or v_existing.operation_id <> v_operation_id
        or v_existing.device_id <> p_device_id
        or v_existing.device_sequence <> v_sequence
        or v_existing.schema_version <> v_schema
        or v_existing.operation_format <> v_format
        or v_existing.payload <> v_payload then
        raise exception 'idempotency_key_payload_mismatch' using errcode = '23505';
      end if;
    end if;
  end loop;

  update public.arzan_sync_devices set last_seen_at = now()
    where owner_id = v_user and device_id = p_device_id;
  select coalesce(max(server_cursor), 0) into v_cursor
    from public.arzan_sync_operations where owner_id = v_user;
  return jsonb_build_object('ok', true, 'received', v_count, 'inserted', v_inserted, 'server_cursor', v_cursor);
end;
$$;

create or replace function public.arzan_sync_pull_batch(
  p_after_cursor bigint default 0,
  p_limit integer default 100
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_rows jsonb;
  v_next bigint;
  v_has_more boolean;
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if p_after_cursor is null or p_after_cursor < 0 then raise exception 'invalid_cursor' using errcode = '22023'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then raise exception 'invalid_limit' using errcode = '22023'; end if;

  with page as (
    select server_cursor, operation_id, device_id, device_sequence,
           schema_version, operation_format, client_created_at, payload, received_at
    from public.arzan_sync_operations
    where owner_id = v_user and server_cursor > p_after_cursor
    order by server_cursor
    limit p_limit
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by server_cursor), '[]'::jsonb),
         coalesce(max(server_cursor), p_after_cursor)
    into v_rows, v_next from page;

  select exists(
    select 1 from public.arzan_sync_operations
    where owner_id = v_user and server_cursor > v_next
  ) into v_has_more;

  return jsonb_build_object(
    'ok', true, 'operations', v_rows,
    'next_cursor', v_next, 'has_more', v_has_more
  );
end;
$$;

create or replace function public.arzan_sync_revoke_device(p_device_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_user uuid := auth.uid(); v_rows integer;
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  update public.arzan_sync_devices set revoked_at = now()
    where owner_id = v_user and device_id = p_device_id and revoked_at is null;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'revoked', v_rows = 1);
end;
$$;

revoke all on function public.arzan_sync_register_device(text, text) from public, anon;
revoke all on function public.arzan_sync_push_batch(text, jsonb) from public, anon;
revoke all on function public.arzan_sync_pull_batch(bigint, integer) from public, anon;
revoke all on function public.arzan_sync_revoke_device(text) from public, anon;
grant execute on function public.arzan_sync_register_device(text, text) to authenticated;
grant execute on function public.arzan_sync_push_batch(text, jsonb) to authenticated;
grant execute on function public.arzan_sync_pull_batch(bigint, integer) to authenticated;
grant execute on function public.arzan_sync_revoke_device(text) to authenticated;
