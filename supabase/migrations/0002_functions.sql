-- ============================================================================
-- Barber Booking · 0002 · Funciones transaccionales
-- Todas se ejecutan SOLO con la clave de servicio (ver 0003). Los errores de negocio
-- se lanzan como excepciones con un código estable en el mensaje (slot_taken, …).
-- Bloqueo asesor global: con un único barbero serializa las escrituras de agenda sin coste apreciable.
-- ============================================================================

create or replace function public.enqueue_notification(
  p_kind text, p_recipient text, p_booking_id uuid, p_run_at timestamptz, p_dedupe_key text
) returns void language sql as $$
  insert into public.notification_queue (kind, recipient, booking_id, run_at, dedupe_key)
  values (p_kind, p_recipient, p_booking_id, p_run_at, p_dedupe_key)
  on conflict (dedupe_key) do nothing;
$$;

-- ¿El rango choca con un bloqueo manual o con un evento ocupado de Google?
create or replace function public.range_is_blocked(p_start timestamptz, p_end timestamptz)
returns boolean language sql stable as $$
  select exists (select 1 from public.availability_blocks b
                 where tstzrange(b.start_at, b.end_at, '[)') && tstzrange(p_start, p_end, '[)'))
      or exists (select 1 from public.external_events e
                 where e.transparency = 'opaque'
                   and tstzrange(e.start_at, e.end_at, '[)') && tstzrange(p_start, p_end, '[)'));
$$;

-- ── Crear reserva ───────────────────────────────────────────────────────────
create or replace function public.create_booking(
  p_service_id uuid,
  p_start_at timestamptz,
  p_first_name text,
  p_last_name text,
  p_phone text,
  p_notes text,
  p_source text,
  p_token_hash text,
  p_token_ciphertext text,
  p_token_expires_at timestamptz,
  p_created_by uuid default null,
  p_notify_customer boolean default true,
  p_notify_barber boolean default true,
  p_ignore_blocks boolean default false,
  p_consent boolean default false
) returns public.bookings
language plpgsql as $$
declare
  v_service  public.services;
  v_settings public.business_settings;
  v_customer public.customers;
  v_booking  public.bookings;
  v_end      timestamptz;
  v_active   integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('barber_booking_write', 0));

  select * into v_service from public.services where id = p_service_id and is_active;
  if not found then raise exception 'service_unavailable'; end if;
  select * into v_settings from public.business_settings where id = 1;

  if p_source not in ('web', 'admin') then raise exception 'invalid_source'; end if;
  if p_source = 'web' and p_start_at < now() then raise exception 'slot_in_past'; end if;

  v_end := p_start_at + make_interval(mins => v_service.duration_minutes);

  if not p_ignore_blocks and public.range_is_blocked(p_start_at, v_end) then
    raise exception 'slot_blocked';
  end if;

  insert into public.customers (first_name, last_name, phone_e164, whatsapp_consent_at)
  values (p_first_name, coalesce(p_last_name, ''), p_phone, case when p_consent then now() end)
  on conflict (phone_e164) do update
    set whatsapp_consent_at = coalesce(public.customers.whatsapp_consent_at, excluded.whatsapp_consent_at)
  returning * into v_customer;

  if p_source = 'web' then
    if v_customer.is_blocked then raise exception 'customer_blocked'; end if;
    select count(*) into v_active from public.bookings
     where customer_id = v_customer.id and status = 'confirmed' and start_at > now();
    if v_active >= v_settings.max_active_bookings then raise exception 'too_many_active_bookings'; end if;
  end if;

  begin
    insert into public.bookings (
      customer_id, service_id, service_name, service_price_cents, duration_minutes,
      start_at, end_at, status, source, notes,
      cancel_token_hash, cancel_token_ciphertext, cancel_token_expires_at, created_by)
    values (
      v_customer.id, v_service.id, v_service.name, v_service.price_cents, v_service.duration_minutes,
      p_start_at, v_end, 'confirmed', p_source, coalesce(p_notes, ''),
      p_token_hash, p_token_ciphertext, p_token_expires_at, p_created_by)
    returning * into v_booking;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  if p_notify_customer then
    perform public.enqueue_notification('booking_confirmation', 'customer', v_booking.id, now(),
                                        'booking_confirmation:' || v_booking.id);
    if v_booking.start_at - interval '24 hours' > now() then
      perform public.enqueue_notification('booking_reminder', 'customer', v_booking.id,
                                          v_booking.start_at - interval '24 hours',
                                          'booking_reminder:' || v_booking.id || ':' || extract(epoch from v_booking.start_at)::bigint);
    end if;
  end if;
  if p_notify_barber then
    perform public.enqueue_notification('barber_new_booking', 'barber', v_booking.id, now(),
                                        'barber_new_booking:' || v_booking.id);
  end if;

  return v_booking;
end $$;

-- ── Cancelar reserva (conserva el registro) ─────────────────────────────────
create or replace function public.cancel_booking(
  p_booking_id uuid,
  p_by text,
  p_reason text default null,
  p_notify_customer boolean default true,
  p_notify_barber boolean default false
) returns public.bookings
language plpgsql as $$
declare v_b public.bookings;
begin
  perform pg_advisory_xact_lock(hashtextextended('barber_booking_write', 0));
  if p_by not in ('customer', 'admin', 'system') then raise exception 'invalid_actor'; end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found'; end if;
  if v_b.status = 'cancelled' then return v_b; end if;            -- idempotente
  if v_b.status in ('completed', 'no_show') then raise exception 'booking_not_cancellable'; end if;

  update public.bookings
     set status = 'cancelled', cancelled_at = now(), cancelled_by = p_by, cancel_reason = nullif(p_reason, ''),
         calendar_sync_status = 'pending', calendar_sync_attempts = 0, calendar_sync_next_at = now(), calendar_sync_error = null
   where id = p_booking_id
   returning * into v_b;

  -- Recordatorio y avisos todavía no enviados dejan de tener sentido.
  update public.notification_queue
     set status = 'cancelled', last_error = 'booking_cancelled'
   where booking_id = v_b.id and status = 'pending'
     and kind in ('booking_confirmation', 'booking_reminder', 'barber_new_booking');

  if p_notify_customer then
    perform public.enqueue_notification('booking_cancelled_customer', 'customer', v_b.id, now(),
                                        'booking_cancelled_customer:' || v_b.id);
  end if;
  if p_notify_barber then
    perform public.enqueue_notification('barber_cancellation', 'barber', v_b.id, now(),
                                        'barber_cancellation:' || v_b.id);
  end if;
  return v_b;
end $$;

-- ── Cancelar con el enlace del cliente ──────────────────────────────────────
create or replace function public.cancel_booking_by_token(p_token_hash text)
returns public.bookings
language plpgsql as $$
declare
  v_b public.bookings;
  v_notice smallint;
begin
  select * into v_b from public.bookings where cancel_token_hash = p_token_hash;
  if not found then raise exception 'invalid_token'; end if;
  if v_b.status = 'cancelled' then return v_b; end if;
  if v_b.status <> 'confirmed' then raise exception 'booking_not_cancellable'; end if;
  if now() >= v_b.cancel_token_expires_at then raise exception 'token_expired'; end if;
  select cancel_notice_hours into v_notice from public.business_settings where id = 1;
  if now() > v_b.start_at - make_interval(hours => v_notice) then raise exception 'too_late_to_cancel'; end if;
  return public.cancel_booking(v_b.id, 'customer', null, true, true);
end $$;

-- ── Editar / reprogramar / cambiar estado (panel del barbero) ───────────────
create or replace function public.update_booking(
  p_booking_id uuid,
  p_service_id uuid default null,
  p_start_at timestamptz default null,
  p_status text default null,
  p_notes text default null,
  p_internal_notes text default null,
  p_notify_customer boolean default false,
  p_ignore_blocks boolean default true
) returns public.bookings
language plpgsql as $$
declare
  v_b       public.bookings;
  v_service public.services;
  v_start   timestamptz;
  v_end     timestamptz;
  v_dur     smallint;
  v_moved   boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('barber_booking_write', 0));
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found'; end if;
  if v_b.status = 'cancelled' then raise exception 'booking_cancelled'; end if;
  if p_status is not null and p_status not in ('confirmed', 'completed', 'no_show') then raise exception 'invalid_status'; end if;

  v_start := coalesce(p_start_at, v_b.start_at);
  v_dur   := v_b.duration_minutes;
  if p_service_id is not null and p_service_id is distinct from v_b.service_id then
    select * into v_service from public.services where id = p_service_id;
    if not found then raise exception 'service_unavailable'; end if;
    v_dur := v_service.duration_minutes;
  end if;
  v_end   := v_start + make_interval(mins => v_dur);
  v_moved := v_start <> v_b.start_at or v_end <> v_b.end_at;

  if v_moved and not p_ignore_blocks and public.range_is_blocked(v_start, v_end) then
    raise exception 'slot_blocked';
  end if;

  begin
    update public.bookings set
      service_id          = coalesce(v_service.id, service_id),
      service_name        = coalesce(v_service.name, service_name),
      service_price_cents = coalesce(v_service.price_cents, service_price_cents),
      duration_minutes    = v_dur,
      start_at            = v_start,
      end_at              = v_end,
      status              = coalesce(p_status, status),
      notes               = coalesce(p_notes, notes),
      internal_notes      = coalesce(p_internal_notes, internal_notes),
      cancel_token_expires_at = case when v_moved then v_start else cancel_token_expires_at end,
      calendar_sync_status = 'pending', calendar_sync_attempts = 0,
      calendar_sync_next_at = now(), calendar_sync_error = null
    where id = p_booking_id
    returning * into v_b;
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;

  if v_moved or v_b.status <> 'confirmed' then
    update public.notification_queue set status = 'cancelled', last_error = 'rescheduled_or_closed'
     where booking_id = v_b.id and status = 'pending' and kind = 'booking_reminder';
  end if;
  if v_moved and v_b.status = 'confirmed' then
    if v_b.start_at - interval '24 hours' > now() then
      perform public.enqueue_notification('booking_reminder', 'customer', v_b.id, v_b.start_at - interval '24 hours',
                                          'booking_reminder:' || v_b.id || ':' || extract(epoch from v_b.start_at)::bigint);
    end if;
    if p_notify_customer then
      perform public.enqueue_notification('booking_confirmation', 'customer', v_b.id, now(),
                                          'booking_confirmation:' || v_b.id || ':' || extract(epoch from v_b.start_at)::bigint);
    end if;
  end if;
  return v_b;
end $$;

-- ── Reclamar notificaciones (varios workers a la vez sin duplicar) ──────────
create or replace function public.claim_notifications(p_limit integer default 10)
returns setof public.notification_queue
language plpgsql as $$
begin
  return query
  with due as (
    select id from public.notification_queue
     where (status = 'pending' and run_at <= now())
        or (status = 'processing' and locked_at < now() - interval '10 minutes')   -- worker caído
     order by run_at
     limit p_limit
     for update skip locked)
  update public.notification_queue q
     set status = 'processing', locked_at = now(), attempts = q.attempts + 1
    from due
   where q.id = due.id
  returning q.*;
end $$;

-- ── Límite de peticiones: true = permitido ──────────────────────────────────
create or replace function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql as $$
declare v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits         = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;

-- ── Sustituir el horario semanal de forma atómica ───────────────────────────
create or replace function public.replace_business_hours(p_hours jsonb)
returns void language plpgsql as $$
begin
  delete from public.business_hours where true;
  insert into public.business_hours (weekday, opens_min, closes_min)
  select (h ->> 'weekday')::smallint, (h ->> 'opens_min')::smallint, (h ->> 'closes_min')::smallint
    from jsonb_array_elements(p_hours) h;
end $$;

-- ── Marcar sincronización con Google (control de concurrencia optimista) ────
-- Si la reserva cambió mientras se sincronizaba (updated_at distinto), NO se marca como sincronizada
-- y el siguiente ciclo la volverá a enviar. El ID del evento se guarda siempre.
create or replace function public.mark_booking_synced(p_booking_id uuid, p_snapshot timestamptz, p_event_id text, p_etag text)
returns void language sql as $$
  update public.bookings set
    google_event_id        = coalesce(p_event_id, google_event_id),
    google_event_etag      = p_etag,
    calendar_synced_at     = now(),
    calendar_sync_status   = case when updated_at = p_snapshot then 'synced' else calendar_sync_status end,
    calendar_sync_attempts = case when updated_at = p_snapshot then 0 else calendar_sync_attempts end,
    calendar_sync_error    = case when updated_at = p_snapshot then null else calendar_sync_error end
  where id = p_booking_id;
$$;
