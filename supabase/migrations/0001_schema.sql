-- ============================================================================
-- Barber Booking · 0001 · Esquema base
-- Zona horaria: todos los instantes se guardan en UTC (timestamptz).
-- ============================================================================
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ── Administradores (el barbero) ────────────────────────────────────────────
create table public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ── Ajustes del negocio (una única fila) ────────────────────────────────────
create table public.business_settings (
  id                      smallint primary key default 1 check (id = 1),
  name                    text not null default 'Mi Barbería' check (char_length(name) between 1 and 80),
  tagline                 text not null default 'Corte y barba con oficio.' check (char_length(tagline) <= 160),
  description             text not null default '' check (char_length(description) <= 1200),
  address                 text not null default '' check (char_length(address) <= 200),
  phone                   text not null default '' check (char_length(phone) <= 40),
  instagram               text not null default '' check (char_length(instagram) <= 80),
  logo_url                text not null default '' check (char_length(logo_url) <= 500),
  privacy_url             text not null default '' check (char_length(privacy_url) <= 500),
  timezone                text not null default 'Europe/Madrid',
  slot_interval_minutes   smallint not null default 15 check (slot_interval_minutes in (5, 10, 15, 20, 30, 60)),
  min_notice_minutes      integer  not null default 60 check (min_notice_minutes between 0 and 10080),
  max_advance_days        smallint not null default 60 check (max_advance_days between 1 and 365),
  cancel_notice_hours     smallint not null default 2 check (cancel_notice_hours between 0 and 168),
  max_active_bookings     smallint not null default 3 check (max_active_bookings between 1 and 20),
  whatsapp_enabled        boolean not null default false,
  whatsapp_notify_barber  boolean not null default true,
  whatsapp_send_reminders boolean not null default true,
  barber_phone            text not null default '' check (barber_phone = '' or barber_phone ~ '^\+[1-9][0-9]{6,14}$'),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
insert into public.business_settings (id) values (1) on conflict (id) do nothing;

-- ── Horario semanal (varios tramos por día = horario partido) ───────────────
-- weekday: 1 = lunes … 7 = domingo (ISO). Minutos desde las 00:00 hora local.
create table public.business_hours (
  id         uuid primary key default gen_random_uuid(),
  weekday    smallint not null check (weekday between 1 and 7),
  opens_min  smallint not null check (opens_min between 0 and 1439),
  closes_min smallint not null check (closes_min between 1 and 1440),
  check (closes_min > opens_min),
  constraint business_hours_no_overlap exclude using gist (weekday with =, int4range(opens_min, closes_min) with &&)
);

-- ── Catálogo de servicios ───────────────────────────────────────────────────
create table public.services (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 80),
  description      text not null default '' check (char_length(description) <= 300),
  duration_minutes smallint not null check (duration_minutes between 5 and 480),
  price_cents      integer not null check (price_cents >= 0),
  is_active        boolean not null default true,
  sort_order       integer not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ── Clientes ────────────────────────────────────────────────────────────────
create table public.customers (
  id                  uuid primary key default gen_random_uuid(),
  first_name          text not null check (char_length(first_name) between 1 and 60),
  last_name           text not null default '' check (char_length(last_name) <= 80),
  phone_e164          text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  notes               text not null default '' check (char_length(notes) <= 1000),
  is_blocked          boolean not null default false,
  whatsapp_consent_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ── Reservas ────────────────────────────────────────────────────────────────
-- Nunca se borran: la cancelación cambia el estado y conserva el historial.
-- Los campos service_* son una instantánea para que el historial no cambie si se edita el catálogo.
create table public.bookings (
  id                      uuid primary key default gen_random_uuid(),
  customer_id             uuid not null references public.customers(id) on delete restrict,
  service_id              uuid references public.services(id) on delete set null,
  service_name            text not null,
  service_price_cents     integer not null check (service_price_cents >= 0),
  duration_minutes        smallint not null check (duration_minutes between 5 and 480),
  start_at                timestamptz not null,
  end_at                  timestamptz not null,
  status                  text not null default 'confirmed' check (status in ('confirmed', 'completed', 'cancelled', 'no_show')),
  source                  text not null default 'web' check (source in ('web', 'admin')),
  notes                   text not null default '' check (char_length(notes) <= 500),
  internal_notes          text not null default '' check (char_length(internal_notes) <= 1000),
  -- Enlace de cancelación: se busca por hash; el token se guarda cifrado para poder reenviarlo por WhatsApp.
  cancel_token_hash       text not null unique,
  cancel_token_ciphertext text not null,
  cancel_token_expires_at timestamptz not null,
  cancelled_at            timestamptz,
  cancelled_by            text check (cancelled_by in ('customer', 'admin', 'system')),
  cancel_reason           text,
  -- Google Calendar
  google_event_id         text unique,
  google_event_etag       text,
  calendar_sync_status    text not null default 'pending' check (calendar_sync_status in ('pending', 'synced', 'failed', 'not_applicable')),
  calendar_sync_attempts  smallint not null default 0,
  calendar_sync_next_at   timestamptz not null default now(),
  calendar_sync_error     text,
  calendar_synced_at      timestamptz,
  created_by              uuid references auth.users(id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  check (end_at > start_at),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  -- Garantía definitiva contra solapamientos, incluso con peticiones simultáneas.
  constraint bookings_no_overlap exclude using gist (tstzrange(start_at, end_at, '[)') with &&) where (status <> 'cancelled')
);
create index bookings_start_idx        on public.bookings (start_at);
create index bookings_customer_idx     on public.bookings (customer_id, start_at desc);
create index bookings_status_start_idx on public.bookings (status, start_at);
create index bookings_sync_due_idx     on public.bookings (calendar_sync_next_at) where calendar_sync_status in ('pending', 'failed');

-- ── Bloqueos de agenda (descansos puntuales, vacaciones, huecos ocupados) ───
create table public.availability_blocks (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('break', 'vacation', 'blocked')),
  title      text not null default '' check (char_length(title) <= 120),
  note       text not null default '' check (char_length(note) <= 500),
  start_at   timestamptz not null,
  end_at     timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_at > start_at)
);
create index availability_blocks_range_idx on public.availability_blocks using gist (tstzrange(start_at, end_at, '[)'));

-- ── Eventos de Google Calendar que no son reservas de la app (ocupan agenda) ─
create table public.external_events (
  google_event_id text primary key,
  summary         text not null default '',
  start_at        timestamptz not null,
  end_at          timestamptz not null,
  all_day         boolean not null default false,
  transparency    text not null default 'opaque' check (transparency in ('opaque', 'transparent')),
  status          text not null default 'confirmed' check (status in ('confirmed', 'tentative')),
  etag            text,
  synced_at       timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_at > start_at)
);
create index external_events_range_idx on public.external_events using gist (tstzrange(start_at, end_at, '[)')) where transparency = 'opaque';

-- ── Conexión con Google Calendar (una fila; solo accesible desde el servidor) ─
create table public.calendar_connections (
  id                      smallint primary key default 1 check (id = 1),
  provider                text not null default 'google' check (provider = 'google'),
  account_email           text not null default '',
  calendar_id             text not null default 'primary',
  refresh_token_ciphertext text not null,
  access_token_ciphertext  text,
  access_token_expires_at  timestamptz,
  scope                   text not null default '',
  status                  text not null default 'active' check (status in ('active', 'error', 'revoked')),
  sync_token              text,
  sync_lock_until         timestamptz,
  resync_requested        boolean not null default false,
  last_sync_at            timestamptz,
  last_full_sync_at       timestamptz,
  last_error              text,
  consecutive_failures    smallint not null default 0,
  watch_channel_id        text,
  watch_resource_id       text,
  watch_token_hash        text,
  watch_expires_at        timestamptz,
  watch_error             text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ── Cola de notificaciones (patrón outbox) ──────────────────────────────────
create table public.notification_queue (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('booking_confirmation', 'booking_reminder', 'booking_cancelled_customer', 'barber_new_booking', 'barber_cancellation')),
  recipient   text not null check (recipient in ('customer', 'barber')),
  booking_id  uuid not null references public.bookings(id) on delete cascade,
  dedupe_key  text not null unique,
  status      text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed', 'cancelled')),
  run_at      timestamptz not null default now(),
  attempts    smallint not null default 0,
  max_attempts smallint not null default 5,
  locked_at   timestamptz,
  last_error  text,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index notification_queue_due_idx     on public.notification_queue (run_at) where status in ('pending', 'processing');
create index notification_queue_booking_idx on public.notification_queue (booking_id);

-- ── Registro de mensajes enviados / fallidos ────────────────────────────────
create table public.notification_logs (
  id                  uuid primary key default gen_random_uuid(),
  queue_id            uuid references public.notification_queue(id) on delete set null,
  booking_id          uuid references public.bookings(id) on delete set null,
  kind                text not null,
  recipient           text not null,
  to_phone            text not null,
  template_name       text not null,
  status              text not null check (status in ('sent', 'delivered', 'read', 'failed')),
  provider_message_id text,
  error_code          text,
  error_message       text,
  attempt             smallint not null default 1,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index notification_logs_message_idx on public.notification_logs (provider_message_id) where provider_message_id is not null;
create index notification_logs_created_idx on public.notification_logs (created_at desc);
create index notification_logs_booking_idx on public.notification_logs (booking_id);

-- ── Webhooks recibidos (idempotencia y auditoría) ───────────────────────────
create table public.webhook_events (
  id           uuid primary key default gen_random_uuid(),
  provider     text not null check (provider in ('google_calendar', 'whatsapp')),
  event_key    text not null,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  error        text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_key)
);
create index webhook_events_received_idx on public.webhook_events (received_at);

-- ── Límite de peticiones (ventana fija, atómico) ────────────────────────────
create table public.rate_limits (
  key          text primary key,
  window_start timestamptz not null default now(),
  hits         integer not null default 0
);

-- ── Estadísticas por cliente ────────────────────────────────────────────────
create view public.customer_stats with (security_invoker = true) as
select c.id as customer_id,
       count(b.id) filter (where b.status <> 'cancelled')                                      as total_bookings,
       count(b.id) filter (where b.status in ('confirmed', 'completed') and b.start_at <= now()) as visits,
       count(b.id) filter (where b.status = 'cancelled')                                        as cancelled_bookings,
       max(b.start_at) filter (where b.status in ('confirmed', 'completed') and b.start_at <= now()) as last_visit_at,
       min(b.start_at) filter (where b.status = 'confirmed' and b.start_at > now())              as next_booking_at
from public.customers c
left join public.bookings b on b.customer_id = c.id
group by c.id;

-- ── updated_at automático ───────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['business_settings', 'services', 'customers', 'bookings', 'availability_blocks',
                           'external_events', 'calendar_connections', 'notification_queue', 'notification_logs']
  loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;
