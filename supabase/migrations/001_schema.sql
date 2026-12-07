-- To Po-CaSa · esquema, seguridad por filas (RLS) y tiempo real.
-- Roles: 'Jefe de departamento', 'Topógrafo', 'Dibujante', 'Solo consulta'.

create schema if not exists private;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,20}$'),
  nombre text not null,
  rol text not null default 'Solo consulta'
    check (rol in ('Jefe de departamento','Topógrafo','Dibujante','Solo consulta')),
  activo boolean not null default false,
  pendiente boolean not null default true,
  created_at timestamptz not null default now()
);

-- Una fila por registro del sistema (proyecto, salida, equipo, libreta, plano, documento, persona, costo, catalogo).
create table public.entities (
  kind text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (kind, id)
);

create table public.bitacora (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid(),
  user_name text,
  modulo text not null,
  texto text not null,
  created_at timestamptz not null default now()
);
create index bitacora_created_idx on public.bitacora (created_at desc);

alter table public.profiles enable row level security;
alter table public.entities enable row level security;
alter table public.bitacora enable row level security;

-- Funciones de apoyo (esquema privado, no expuesto por la API).
create or replace function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select rol from public.profiles
  where id = (select auth.uid()) and activo and not pendiente
$$;

create or replace function private.can_read(k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.my_role()
    when 'Jefe de departamento' then true
    when 'Solo consulta' then true
    when 'Topógrafo' then k <> 'costo'
    when 'Dibujante' then k <> 'costo'
    else false end
$$;

create or replace function private.can_write(k text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.my_role()
    when 'Jefe de departamento' then true
    when 'Topógrafo' then k in ('proyecto','salida','equipo','libreta')
    when 'Dibujante' then k in ('plano','documento')
    else false end
$$;

grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

-- Permisos de tabla: nada para anon; el usuario autenticado pasa por RLS.
revoke all on public.profiles, public.entities, public.bitacora from anon;
revoke update on public.profiles from authenticated;
grant update (nombre, rol, activo, pendiente) on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated;
revoke update, delete on public.bitacora from authenticated;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.my_role()) = 'Jefe de departamento');
create policy profiles_update on public.profiles for update to authenticated
  using ((select private.my_role()) = 'Jefe de departamento')
  with check ((select private.my_role()) = 'Jefe de departamento');

-- entities
create policy entities_select on public.entities for select to authenticated
  using ((select private.can_read(kind)));
create policy entities_insert on public.entities for insert to authenticated
  with check ((select private.can_write(kind)));
create policy entities_update on public.entities for update to authenticated
  using ((select private.can_write(kind))) with check ((select private.can_write(kind)));
create policy entities_delete on public.entities for delete to authenticated
  using ((select private.can_write(kind)));

-- bitacora
create policy bitacora_select on public.bitacora for select to authenticated
  using ((select private.my_role()) is not null);
create policy bitacora_insert on public.bitacora for insert to authenticated
  with check ((select private.my_role()) is not null);

-- La bitácora no se puede falsificar: usuario y nombre salen de la sesión.
create or replace function private.bitacora_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid();
  new.user_name := (select username from public.profiles where id = auth.uid());
  new.created_at := now();
  return new;
end $$;
create trigger bitacora_fill before insert on public.bitacora
  for each row execute function private.bitacora_fill();

create or replace function private.entities_touch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
create trigger entities_touch before insert or update on public.entities
  for each row execute function private.entities_touch();

-- Nunca dejar el sistema sin un jefe activo.
create or replace function private.keep_one_boss() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.rol = 'Jefe de departamento' and old.activo
     and (new.rol <> 'Jefe de departamento' or not new.activo)
     and not exists (select 1 from public.profiles
                     where id <> old.id and rol = 'Jefe de departamento' and activo and not pendiente) then
    raise exception 'Debe quedar al menos un jefe activo';
  end if;
  return new;
end $$;
create trigger keep_one_boss before update on public.profiles
  for each row execute function private.keep_one_boss();

-- Tiempo real: los demás usuarios ven los cambios al instante.
alter publication supabase_realtime add table public.entities, public.bitacora, public.profiles;
