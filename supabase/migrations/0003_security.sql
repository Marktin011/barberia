-- ============================================================================
-- Barber Booking · 0003 · Seguridad: RLS, privilegios y Realtime
-- Principio: el rol anónimo no puede leer ni escribir nada salvo el catálogo activo.
-- El barbero (usuario en admin_users) accede con su sesión; el servidor usa la clave secreta.
-- ============================================================================

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated, service_role;

alter table public.admin_users          enable row level security;
alter table public.business_settings    enable row level security;
alter table public.business_hours       enable row level security;
alter table public.services             enable row level security;
alter table public.customers            enable row level security;
alter table public.bookings             enable row level security;
alter table public.availability_blocks  enable row level security;
alter table public.external_events      enable row level security;
alter table public.calendar_connections enable row level security;
alter table public.notification_queue   enable row level security;
alter table public.notification_logs    enable row level security;
alter table public.webhook_events       enable row level security;
alter table public.rate_limits          enable row level security;

-- Cada usuario puede comprobar si él mismo es admin.
create policy admin_users_self on public.admin_users for select to authenticated
  using (user_id = (select auth.uid()));

-- Lectura y escritura completas para el barbero.
do $$
declare t text;
begin
  foreach t in array array['business_settings', 'business_hours', 'services', 'customers', 'bookings', 'availability_blocks']
  loop
    execute format('create policy admin_all on public.%I for all to authenticated
                    using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
  -- Solo lectura para el barbero (las escribe el servidor).
  foreach t in array array['external_events', 'notification_queue', 'notification_logs']
  loop
    execute format('create policy admin_read on public.%I for select to authenticated
                    using ((select public.is_admin()))', t);
  end loop;
end $$;

-- El catálogo activo es público.
create policy services_public_read on public.services for select to anon, authenticated using (is_active);

-- Tablas solo de servidor: sin políticas y sin privilegios para los roles de la API.
revoke all on public.calendar_connections, public.webhook_events, public.rate_limits from anon, authenticated;
-- Defensa en profundidad: el rol anónimo no necesita tocar nada más que el catálogo.
revoke all on public.admin_users, public.business_settings, public.business_hours, public.customers, public.bookings,
              public.availability_blocks, public.external_events, public.notification_queue, public.notification_logs from anon;
revoke all on public.customer_stats from anon;

-- Funciones RPC: solo la clave de servicio puede ejecutarlas.
do $$
declare f text;
begin
  foreach f in array array[
    'enqueue_notification(text, text, uuid, timestamptz, text)',
    'range_is_blocked(timestamptz, timestamptz)',
    'create_booking(uuid, timestamptz, text, text, text, text, text, text, text, timestamptz, uuid, boolean, boolean, boolean, boolean)',
    'cancel_booking(uuid, text, text, boolean, boolean)',
    'cancel_booking_by_token(text)',
    'update_booking(uuid, uuid, timestamptz, text, text, text, boolean, boolean)',
    'claim_notifications(integer)',
    'hit_rate_limit(text, integer, integer)',
    'replace_business_hours(jsonb)',
    'mark_booking_synced(uuid, timestamptz, text, text)',
    'set_updated_at()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Realtime: el panel se actualiza al instante (respeta RLS: solo el admin recibe eventos).
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['bookings', 'availability_blocks', 'external_events']
    loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
