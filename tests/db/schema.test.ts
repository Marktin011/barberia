/**
 * Pruebas de integración de la base de datos (Postgres real).
 * Se ejecutan solo si existe TEST_DATABASE_URL (apunta a una base de datos VACÍA de pruebas: se recrea el esquema).
 *   TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/barber_test npm run test:db
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DB_URL = process.env.TEST_DATABASE_URL;
const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8');

let pool: Pool;
let svc30 = '';
let svc60 = '';
let phoneCounter = 0;
const phone = () => `+34600${String(++phoneCounter).padStart(6, '0')}`;
const future = (days: number, hour = 10, minute = 0) => { const d = new Date(Date.now() + days * 86_400_000); d.setUTCHours(hour, minute, 0, 0); return d; };
const hash = (raw: string) => createHash('sha256').update(raw).digest('hex');

interface CreateArgs { service?: string; start?: Date; phone?: string; source?: 'web' | 'admin'; notify?: boolean; barber?: boolean; ignoreBlocks?: boolean; token?: string; tokenExpires?: Date; first?: string }
const create = (a: CreateArgs = {}) => {
  const start = a.start ?? future(5);
  return pool.query(
    `select * from public.create_booking(p_service_id => $1, p_start_at => $2, p_first_name => $3, p_last_name => 'Prueba', p_phone => $4,
       p_notes => '', p_source => $5, p_token_hash => $6, p_token_ciphertext => 'cipher', p_token_expires_at => $7,
       p_notify_customer => $8, p_notify_barber => $9, p_ignore_blocks => $10, p_consent => true)`,
    [a.service ?? svc30, start, a.first ?? 'Ana', a.phone ?? phone(), a.source ?? 'web', hash(a.token ?? randomUUID()), a.tokenExpires ?? start, a.notify ?? true, a.barber ?? true, a.ignoreBlocks ?? false],
  ).then((r) => r.rows[0] as { id: string; customer_id: string; start_at: Date; end_at: Date; status: string });
};
const rejects = async (p: Promise<unknown>, message: string | RegExp) => { await expect(p).rejects.toThrow(message); };

/** Ejecuta consultas con el rol de la API (anon/authenticated) y un usuario simulado, como haría PostgREST. */
async function asRole<T>(role: 'anon' | 'authenticated', sub: string | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query(`set local role ${role}`);
    if (sub) await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [sub]);
    return await fn(c);
  } finally { await c.query('rollback'); c.release(); }
}

describe.skipIf(!DB_URL)('esquema, restricciones y funciones (Postgres)', () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString: DB_URL, max: 30 });
    const c = await pool.connect();
    try {
      await c.query('drop schema if exists public cascade; drop schema if exists auth cascade; drop schema if exists extensions cascade; create schema public;');
      for (const f of ['tests/db/stub.sql', 'supabase/migrations/0001_schema.sql', 'supabase/migrations/0002_functions.sql', 'supabase/migrations/0003_security.sql', 'supabase/migrations/0004_grants.sql', 'supabase/migrations/0005_email.sql', 'supabase/seed.sql']) {
        await c.query(read(f));
      }
    } finally { c.release(); }
    svc30 = (await pool.query(`select id from services where name = 'Corte de pelo'`)).rows[0].id;
    svc60 = (await pool.query(`select id from services where name = 'Corte + barba'`)).rows[0].id;
  });
  afterAll(async () => { await pool?.end(); });
  beforeEach(async () => {
    await pool.query('truncate bookings, customers, notification_queue, notification_logs, availability_blocks, external_events, rate_limits restart identity cascade');
    await pool.query('update business_settings set max_active_bookings = 3, cancel_notice_hours = 2');
    await pool.query('update services set is_active = true');
  });

  describe('restricciones', () => {
    it('la semilla carga los 3 servicios iniciales y el horario partido', async () => {
      expect((await pool.query('select count(*)::int n from services')).rows[0].n).toBe(3);
      expect((await pool.query('select count(*)::int n from business_hours')).rows[0].n).toBe(11);
    });
    it('rechaza teléfonos que no estén en formato E.164', async () => {
      await rejects(pool.query(`insert into customers (first_name, phone_e164) values ('A', '612345678')`), /customers_phone_e164_check/);
    });
    it('rechaza tramos horarios solapados el mismo día', async () => {
      await rejects(pool.query(`insert into business_hours (weekday, opens_min, closes_min) values (1, 600, 700)`), /business_hours_no_overlap/);
    });
    it('rechaza dos reservas solapadas aunque se salte la función (restricción EXCLUDE), pero permite solapar con canceladas', async () => {
      const { rows: [c] } = await pool.query(`insert into customers (first_name, phone_e164) values ('A', '+34600999001') returning id`);
      const ins = (start: string, end: string, status = 'confirmed') => pool.query(
        `insert into bookings (customer_id, service_name, service_price_cents, duration_minutes, start_at, end_at, status, cancelled_at, cancel_token_hash, cancel_token_ciphertext, cancel_token_expires_at)
         values ($1, 's', 100, 30, $2, $3, $4, case when $4 = 'cancelled' then now() end, $5, 'c', $3)`, [c.id, start, end, status, randomUUID()]);
      await ins('2030-01-01T10:00:00Z', '2030-01-01T10:30:00Z');
      await rejects(ins('2030-01-01T10:15:00Z', '2030-01-01T10:45:00Z'), /bookings_no_overlap/);
      await ins('2030-01-01T10:30:00Z', '2030-01-01T11:00:00Z');            // contigua: permitida
      await ins('2030-01-01T10:00:00Z', '2030-01-01T10:30:00Z', 'cancelled'); // cancelada: no ocupa
    });
  });

  describe('create_booking', () => {
    it('crea cliente, reserva y los avisos (confirmación, recordatorio 24 h antes y aviso al barbero)', async () => {
      const start = future(5, 10);
      const b = await create({ start });
      expect(b.status).toBe('confirmed');
      expect(new Date(b.end_at).getTime() - new Date(b.start_at).getTime()).toBe(30 * 60_000);
      const { rows } = await pool.query('select kind, recipient, status, run_at from notification_queue where booking_id = $1 order by kind', [b.id]);
      expect(rows.map((r) => r.kind)).toEqual(['barber_new_booking', 'booking_confirmation', 'booking_reminder']);
      const reminder = rows.find((r) => r.kind === 'booking_reminder');
      expect(new Date(reminder.run_at).getTime()).toBe(start.getTime() - 24 * 3_600_000);
    });
    it('si faltan menos de 24 h no programa recordatorio', async () => {
      const b = await create({ start: new Date(Date.now() + 3 * 3_600_000) });
      const { rows } = await pool.query('select kind from notification_queue where booking_id = $1', [b.id]);
      expect(rows.map((r) => r.kind).sort()).toEqual(['barber_new_booking', 'booking_confirmation']);
    });
    it('guarda el correo del cliente (normalizado), lo actualiza si cambia y valida el formato', async () => {
      const p = phone();
      const book = (email: string | null, days: number) => pool.query(
        `select * from public.create_booking(p_service_id => $1, p_start_at => $2, p_first_name => 'Ana', p_last_name => 'X', p_phone => $3, p_notes => '',
           p_source => 'web', p_token_hash => $4, p_token_ciphertext => 'c', p_token_expires_at => $2, p_email => $5)`, [svc30, future(days, 10), p, hash(randomUUID()), email]);
      await book('  Ana@Correo.COM ', 5);
      expect((await pool.query('select email from customers where phone_e164 = $1', [p])).rows[0].email).toBe('ana@correo.com');
      await book(null, 6); // sin correo nuevo: se conserva el anterior
      expect((await pool.query('select email from customers where phone_e164 = $1', [p])).rows[0].email).toBe('ana@correo.com');
      await book('nuevo@correo.com', 7);
      expect((await pool.query('select email from customers where phone_e164 = $1', [p])).rows[0].email).toBe('nuevo@correo.com');
      await rejects(book('esto-no-es-un-correo', 8), /customers_email_check/);
    });
    it('los ajustes de correo vienen desactivados por defecto', async () => {
      const { rows: [s] } = await pool.query('select email_enabled, email_send_reminders, email_notify_barber, barber_email from business_settings');
      expect(s).toEqual({ email_enabled: false, email_send_reminders: true, email_notify_barber: true, barber_email: '' });
    });
    it('reutiliza el cliente si el teléfono ya existe', async () => {
      const p = phone();
      await create({ phone: p, start: future(5, 10) });
      await create({ phone: p, start: future(6, 10) });
      expect((await pool.query('select count(*)::int n from customers')).rows[0].n).toBe(1);
    });
    it('impide solapamientos y permite citas contiguas', async () => {
      await create({ start: future(5, 10, 0) });
      await rejects(create({ start: future(5, 10, 15) }), 'slot_taken');
      await rejects(create({ start: future(5, 9, 45) }), 'slot_taken');
      await create({ start: future(5, 10, 30) });
      await create({ start: future(5, 9, 30) });
    });
    it('respeta bloqueos manuales y eventos ocupados de Google (no los «libres»)', async () => {
      await pool.query(`insert into availability_blocks (kind, start_at, end_at) values ('vacation', $1, $2)`, [future(7, 0), future(9, 0)]);
      await rejects(create({ start: future(8, 12) }), 'slot_blocked');
      await pool.query(`insert into external_events (google_event_id, start_at, end_at, transparency) values ('e1', $1, $2, 'opaque'), ('e2', $3, $4, 'transparent')`,
        [future(10, 12), future(10, 13), future(11, 12), future(11, 13)]);
      await rejects(create({ start: future(10, 12, 30) }), 'slot_blocked');
      await create({ start: future(11, 12, 30) }); // evento «libre»: no bloquea
    });
    it('el barbero puede citar sobre un bloqueo (ignore_blocks) pero nunca sobre otra cita', async () => {
      await pool.query(`insert into availability_blocks (kind, start_at, end_at) values ('blocked', $1, $2)`, [future(7, 0), future(8, 0)]);
      const b = await create({ start: future(7, 12), source: 'admin', ignoreBlocks: true });
      expect(b.status).toBe('confirmed');
      await rejects(create({ start: future(7, 12, 10), source: 'admin', ignoreBlocks: true }), 'slot_taken');
    });
    it('rechaza horas pasadas en la web (pero no en el panel), servicios inactivos y clientes bloqueados', async () => {
      await rejects(create({ start: new Date(Date.now() - 3_600_000) }), 'slot_in_past');
      await create({ start: new Date(Date.now() - 86_400_000), source: 'admin', ignoreBlocks: true });
      await pool.query('update services set is_active = false where id = $1', [svc60]);
      await rejects(create({ service: svc60, start: future(6, 10) }), 'service_unavailable');
      const p = phone();
      await create({ phone: p, start: future(6, 12) });
      await pool.query('update customers set is_blocked = true where phone_e164 = $1', [p]);
      await rejects(create({ phone: p, start: future(7, 12) }), 'customer_blocked');
    });
    it('limita las citas futuras activas por teléfono (anti-fraude)', async () => {
      const p = phone();
      for (let i = 0; i < 3; i++) await create({ phone: p, start: future(5 + i, 10) });
      await rejects(create({ phone: p, start: future(9, 10) }), 'too_many_active_bookings');
      await create({ phone: p, start: future(9, 10), source: 'admin', ignoreBlocks: true }); // el panel no tiene límite
    });
    it('SOLO UNA de 15 reservas simultáneas para el mismo hueco tiene éxito', async () => {
      const start = future(12, 11);
      const results = await Promise.allSettled(Array.from({ length: 15 }, () => create({ start })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      for (const r of results.filter((r) => r.status === 'rejected')) expect((r as PromiseRejectedResult).reason.message).toBe('slot_taken');
      expect((await pool.query(`select count(*)::int n from bookings where status <> 'cancelled'`)).rows[0].n).toBe(1);
    });
    it('con huecos distintos que se solapan entre sí, gana exactamente uno', async () => {
      const results = await Promise.allSettled([future(13, 10, 0), future(13, 10, 15), future(13, 10, 20), future(13, 9, 50)].map((start) => create({ start })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    });
    it('reservas simultáneas en huecos distintos tienen éxito todas', async () => {
      const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => create({ start: future(14, 8 + Math.floor(i / 2), (i % 2) * 30) })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    });
  });

  describe('cancelación', () => {
    it('cancela conservando el historial, libera el hueco y gestiona los avisos', async () => {
      const b = await create({ start: future(5, 10) });
      const { rows: [c] } = await pool.query(`select * from public.cancel_booking($1, 'customer', null, true, true)`, [b.id]);
      expect(c.status).toBe('cancelled');
      expect(c.cancelled_by).toBe('customer');
      expect(c.cancelled_at).not.toBeNull();
      expect(c.calendar_sync_status).toBe('pending'); // hay que borrar el evento de Google
      const { rows } = await pool.query('select kind, status from notification_queue where booking_id = $1 order by kind', [b.id]);
      const by = Object.fromEntries(rows.map((r) => [r.kind, r.status]));
      expect(by.booking_reminder).toBe('cancelled');       // recordatorio pendiente cancelado
      expect(by.booking_confirmation).toBe('cancelled');   // y confirmación aún no enviada
      expect(by.booking_cancelled_customer).toBe('pending'); // confirma la cancelación al cliente
      expect(by.barber_cancellation).toBe('pending');      // avisa al barbero
      expect((await pool.query('select count(*)::int n from bookings')).rows[0].n).toBe(1); // no se borra
      await create({ start: future(5, 10) });              // el horario vuelve a estar libre
    });
    it('es idempotente (no duplica avisos) y no cancela citas ya completadas', async () => {
      const b = await create({ start: future(5, 10) });
      await pool.query(`select public.cancel_booking($1, 'admin', null, true, false)`, [b.id]);
      await pool.query(`select public.cancel_booking($1, 'admin', null, true, false)`, [b.id]);
      expect((await pool.query(`select count(*)::int n from notification_queue where kind = 'booking_cancelled_customer'`)).rows[0].n).toBe(1);
      const done = await create({ start: future(6, 10) });
      await pool.query(`update bookings set status = 'completed' where id = $1`, [done.id]);
      await rejects(pool.query(`select public.cancel_booking($1, 'admin')`, [done.id]), 'booking_not_cancellable');
    });
    it('por enlace: token inválido, caducado, fuera de plazo y correcto', async () => {
      await rejects(pool.query('select public.cancel_booking_by_token($1)', [hash('no-existe')]), 'invalid_token');
      await create({ start: future(5), token: 'caducado', tokenExpires: new Date(Date.now() - 1000) });
      await rejects(pool.query('select public.cancel_booking_by_token($1)', [hash('caducado')]), 'token_expired');
      await create({ start: new Date(Date.now() + 3_600_000), token: 'tarde' }); // faltan 1 h < 2 h de plazo
      await rejects(pool.query('select public.cancel_booking_by_token($1)', [hash('tarde')]), 'too_late_to_cancel');
      const b = await create({ start: future(6), token: 'bueno' });
      const { rows: [c] } = await pool.query('select * from public.cancel_booking_by_token($1)', [hash('bueno')]);
      expect(c.id).toBe(b.id);
      expect(c.cancelled_by).toBe('customer');
      const kinds = (await pool.query(`select kind from notification_queue where booking_id = $1 and status = 'pending'`, [b.id])).rows.map((r) => r.kind).sort();
      expect(kinds).toEqual(['barber_cancellation', 'booking_cancelled_customer']);
    });
  });

  describe('update_booking', () => {
    it('mueve la cita sin permitir solapamientos y reprograma el recordatorio', async () => {
      const a = await create({ start: future(5, 10, 0) });
      await create({ start: future(5, 11, 0) });
      await rejects(pool.query('select public.update_booking($1, p_start_at => $2)', [a.id, future(5, 10, 45)]), 'slot_taken');
      const { rows: [moved] } = await pool.query('select * from public.update_booking($1, p_start_at => $2, p_notify_customer => true)', [a.id, future(5, 10, 30)]);
      expect(new Date(moved.start_at).getTime()).toBe(future(5, 10, 30).getTime());
      expect(moved.calendar_sync_status).toBe('pending');
      const { rows } = await pool.query(`select kind, status, run_at from notification_queue where booking_id = $1 and kind = 'booking_reminder' order by created_at`, [a.id]);
      expect(rows.map((r) => r.status)).toEqual(['cancelled', 'pending']);
      expect(new Date(rows[1].run_at).getTime()).toBe(future(5, 10, 30).getTime() - 24 * 3_600_000);
    });
    it('cambiar a otro servicio actualiza duración y precio; completar cancela el recordatorio; no edita canceladas', async () => {
      const a = await create({ start: future(5, 10) });
      const { rows: [u] } = await pool.query('select * from public.update_booking($1, p_service_id => $2)', [a.id, svc60]);
      expect(u.duration_minutes).toBe(60);
      expect(u.service_name).toBe('Corte + barba');
      await pool.query(`select public.update_booking($1, p_status => 'completed')`, [a.id]);
      expect((await pool.query(`select status from notification_queue where booking_id = $1 and kind = 'booking_reminder'`, [a.id])).rows[0].status).toBe('cancelled');
      const c = await create({ start: future(6, 10) });
      await pool.query(`select public.cancel_booking($1, 'admin')`, [c.id]);
      await rejects(pool.query('select public.update_booking($1, p_notes => $2)', [c.id, 'x']), 'booking_cancelled');
    });
  });

  describe('cola de notificaciones', () => {
    it('dos workers simultáneos nunca reclaman la misma notificación', async () => {
      for (let i = 0; i < 6; i++) await create({ start: new Date(Date.now() + (3 + i) * 3_600_000 + i * 60_000) }); // 12 avisos debidos
      const [a, b] = await Promise.all([pool.query('select id from public.claim_notifications(7)'), pool.query('select id from public.claim_notifications(7)')]);
      const ids = [...a.rows, ...b.rows].map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toHaveLength(12);
      expect((await pool.query(`select count(*)::int n from notification_queue where status = 'processing' and attempts = 1`)).rows[0].n).toBe(12);
    });
    it('recupera notificaciones atascadas de un worker caído y no adelanta las futuras', async () => {
      await create({ start: future(5, 10) }); // recordatorio a +4 días: aún no toca
      expect((await pool.query('select count(*)::int n from public.claim_notifications(50)')).rows[0].n).toBe(2); // confirmación + barbero
      expect((await pool.query('select count(*)::int n from public.claim_notifications(50)')).rows[0].n).toBe(0);
      await pool.query(`update notification_queue set locked_at = now() - interval '11 minutes' where status = 'processing'`);
      const { rows } = await pool.query('select attempts from public.claim_notifications(50)');
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.attempts === 2)).toBe(true);
    });
    it('la clave de deduplicación impide mensajes repetidos', async () => {
      const b = await create({ start: future(5, 10) });
      await pool.query(`select public.enqueue_notification('booking_confirmation', 'customer', $1::uuid, now(), $2)`, [b.id, `booking_confirmation:${b.id}`]);
      expect((await pool.query(`select count(*)::int n from notification_queue where kind = 'booking_confirmation'`)).rows[0].n).toBe(1);
    });
  });

  describe('utilidades', () => {
    it('límite de peticiones: permite N y bloquea después; la ventana se reinicia', async () => {
      const hit = async () => (await pool.query(`select public.hit_rate_limit('k', 3, 60) ok`)).rows[0].ok;
      expect([await hit(), await hit(), await hit(), await hit()]).toEqual([true, true, true, false]);
      await pool.query(`update rate_limits set window_start = now() - interval '2 minutes' where key = 'k'`);
      expect(await hit()).toBe(true);
    });
    it('replace_business_hours es atómica: si falla, se conserva el horario anterior', async () => {
      await rejects(pool.query(`select public.replace_business_hours('[{"weekday":1,"opens_min":600,"closes_min":700},{"weekday":1,"opens_min":650,"closes_min":720}]'::jsonb)`), /business_hours_no_overlap/);
      expect((await pool.query('select count(*)::int n from business_hours')).rows[0].n).toBe(11);
    });
    it('mark_booking_synced usa concurrencia optimista (no marca como sincronizada una reserva que cambió)', async () => {
      const b = await create({ start: future(5, 10) });
      // Se usa el texto (microsegundos completos), igual que la aplicación: un Date de JS perdería precisión.
      const snap = (await pool.query('select updated_at::text as ts from bookings where id = $1', [b.id])).rows[0].ts;
      await pool.query(`update bookings set notes = 'cambio concurrente' where id = $1`, [b.id]); // cambia updated_at
      await pool.query(`select public.mark_booking_synced($1, $2, 'evt1', 'etag1')`, [b.id, snap]);
      let row = (await pool.query('select google_event_id, calendar_sync_status s, updated_at::text as ts from bookings where id = $1', [b.id])).rows[0];
      expect(row.google_event_id).toBe('evt1');   // el ID del evento se guarda siempre
      expect(row.s).toBe('pending');              // pero sigue pendiente de reenviar
      await pool.query(`select public.mark_booking_synced($1, $2, 'evt1', 'etag2')`, [b.id, row.ts]);
      row = (await pool.query('select calendar_sync_status s from bookings where id = $1', [b.id])).rows[0];
      expect(row.s).toBe('synced');
    });
    it('customer_stats cuenta visitas y próxima cita', async () => {
      const p = phone();
      await create({ phone: p, start: new Date(Date.now() - 3 * 86_400_000), source: 'admin', ignoreBlocks: true });
      await create({ phone: p, start: future(5, 10) });
      const { rows: [s] } = await pool.query('select visits::int, total_bookings::int, next_booking_at from customer_stats');
      expect(s.visits).toBe(1);
      expect(s.total_bookings).toBe(2);
      expect(s.next_booking_at).not.toBeNull();
    });
  });

  describe('seguridad (RLS y privilegios)', () => {
    it('el rol anónimo no puede leer reservas, clientes ni ajustes, solo el catálogo activo', async () => {
      await create({ start: future(5, 10) });
      await asRole('anon', null, async (c) => {
        await rejects(c.query('select * from bookings'), /permission denied/);
      });
      await asRole('anon', null, async (c) => { await rejects(c.query('select * from customers'), /permission denied/); });
      await asRole('anon', null, async (c) => { await rejects(c.query('select * from business_settings'), /permission denied/); });
      await pool.query('update services set is_active = false where id = $1', [svc60]);
      await asRole('anon', null, async (c) => {
        const { rows } = await c.query('select name from services');
        expect(rows).toHaveLength(2);
        expect(rows.map((r) => r.name)).not.toContain('Corte + barba');
      });
    });
    it('un usuario autenticado que NO es admin no ve ni modifica nada', async () => {
      await create({ start: future(5, 10) });
      const stranger = randomUUID();
      await asRole('authenticated', stranger, async (c) => {
        expect((await c.query('select count(*)::int n from bookings')).rows[0].n).toBe(0);
        expect((await c.query('select count(*)::int n from customers')).rows[0].n).toBe(0);
        await rejects(c.query(`update business_settings set name = 'hack'`).then((r) => { if (r.rowCount === 0) throw new Error('0 filas'); }), '0 filas');
      });
      await asRole('authenticated', stranger, async (c) => {
        await rejects(c.query(`insert into availability_blocks (kind, start_at, end_at) values ('blocked', now(), now() + interval '1 hour')`), /row-level security/);
      });
    });
    it('el administrador (en admin_users) sí accede, pero no a los secretos ni a las funciones internas', async () => {
      await create({ start: future(5, 10) });
      const admin = randomUUID();
      await pool.query(`insert into auth.users (id, email) values ($1, 'barbero@test.es')`, [admin]);
      await pool.query('insert into admin_users (user_id) values ($1)', [admin]);
      await asRole('authenticated', admin, async (c) => {
        expect((await c.query('select count(*)::int n from bookings')).rows[0].n).toBe(1);
        expect((await c.query('select count(*)::int n from customer_stats')).rows[0].n).toBe(1);
        expect((await c.query(`update services set price_cents = 1600 where id = $1`, [svc30])).rowCount).toBe(1);
      });
      await asRole('authenticated', admin, async (c) => { await rejects(c.query('select * from calendar_connections'), /permission denied/); });
      await asRole('authenticated', admin, async (c) => { await rejects(c.query('select * from webhook_events'), /permission denied/); });
      await asRole('authenticated', admin, async (c) => { await rejects(c.query(`select public.cancel_booking(gen_random_uuid(), 'admin')`), /permission denied/); });
      await asRole('anon', null, async (c) => {
        await rejects(c.query(`select public.create_booking(gen_random_uuid(), now(), 'a', 'b', '+34600000000', '', 'web', 'h', 'c', now())`), /permission denied/);
      });
    });
    it('is_admin() es falso para anónimos y desconocidos', async () => {
      await asRole('anon', null, async (c) => expect((await c.query('select public.is_admin() a')).rows[0].a).toBe(false));
      await asRole('authenticated', randomUUID(), async (c) => expect((await c.query('select public.is_admin() a')).rows[0].a).toBe(false));
    });
  });
});
