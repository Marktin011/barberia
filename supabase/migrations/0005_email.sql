-- ============================================================================
-- Barber Booking · 0005 · Avisos por correo electrónico (Resend)
-- Idempotente. Ejecutar DESPUÉS de 0001–0004.
-- ============================================================================
alter table public.customers
  add column if not exists email text check (email is null or (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

alter table public.business_settings
  add column if not exists email_enabled        boolean not null default false,
  add column if not exists email_send_reminders boolean not null default true,
  add column if not exists email_notify_barber  boolean not null default true,
  add column if not exists barber_email         text    not null default '' check (barber_email = '' or barber_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');

alter table public.notification_logs
  add column if not exists channel text not null default 'whatsapp' check (channel in ('whatsapp', 'email'));

-- create_booking ahora recibe el correo del cliente (parámetro nuevo al final).
drop function if exists public.create_booking(uuid, timestamptz, text, text, text, text, text, text, text, timestamptz, uuid, boolean, boolean, boolean, boolean);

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
  p_consent boolean default false,
  p_email text default null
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

  insert into public.customers (first_name, last_name, phone_e164, email, whatsapp_consent_at)
  values (p_first_name, coalesce(p_last_name, ''), p_phone, nullif(lower(trim(p_email)), ''), case when p_consent then now() end)
  on conflict (phone_e164) do update
    set email = coalesce(excluded.email, public.customers.email),
        whatsapp_consent_at = coalesce(public.customers.whatsapp_consent_at, excluded.whatsapp_consent_at)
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

revoke all on function public.create_booking(uuid, timestamptz, text, text, text, text, text, text, text, timestamptz, uuid, boolean, boolean, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.create_booking(uuid, timestamptz, text, text, text, text, text, text, text, timestamptz, uuid, boolean, boolean, boolean, boolean, text) to service_role;
