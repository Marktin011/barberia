-- ============================================================================
-- Barber Booking · 0004 · Privilegios explícitos para la API de datos
-- Los proyectos nuevos de Supabase ya no conceden por defecto acceso a las tablas nuevas de «public»
-- a los roles de la API: sin esto aparece «permission denied for table …».
-- Es idempotente: se puede ejecutar más de una vez. RLS (0003) sigue decidiendo QUÉ filas ve cada rol.
-- ============================================================================
grant usage on schema public to anon, authenticated, service_role;

-- El barbero (rol «authenticated»): RLS limita a administradores; aquí solo se abre el acceso a la tabla.
grant select, insert, update, delete on
  public.business_settings, public.business_hours, public.services, public.customers,
  public.bookings, public.availability_blocks to authenticated;
grant select on
  public.admin_users, public.external_events, public.notification_queue, public.notification_logs,
  public.customer_stats to authenticated;

-- Público (sin sesión): solo el catálogo de servicios activos (la política RLS filtra las filas).
grant select on public.services to anon;

-- Servidor (clave secreta): acceso total; salta RLS.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Las tablas de secretos siguen cerradas a la API de usuarios.
revoke all on public.calendar_connections, public.webhook_events, public.rate_limits from anon, authenticated;
