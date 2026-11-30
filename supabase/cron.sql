-- ============================================================================
-- Tarea periódica con pg_cron + pg_net (gratis en Supabase, cada minuto).
-- Necesaria para: recordatorios 24 h antes, reintentos de WhatsApp/Google y sondeo de cambios en Google Calendar.
-- Antes: Database → Extensions → activa «pg_cron» y «pg_net».
-- Sustituye TU_DOMINIO y TU_CRON_SECRET (el mismo valor que la variable CRON_SECRET de Vercel).
-- ============================================================================
select vault.create_secret('TU_CRON_SECRET', 'barber_cron_secret');

select cron.schedule(
  'barber-booking-tick',
  '* * * * *',
  $$
  select net.http_get(
    url := 'https://TU_DOMINIO/api/cron/tick',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'barber_cron_secret')
    ),
    timeout_milliseconds := 30000
  );
  $$
);

-- Para pararla:  select cron.unschedule('barber-booking-tick');
-- Para ver ejecuciones:  select * from cron.job_run_details order by start_time desc limit 20;
