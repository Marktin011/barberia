import { z } from 'zod';
import { isISODate, isValidTimezone } from '@/lib/time';

const nameRegex = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.\-]*$/u;
const isoDate = z.string().refine(isISODate, 'Fecha no válida');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no válida');
const optionalName = z.string().trim().max(80).refine((v) => v === '' || nameRegex.test(v), 'Usa solo letras');

export const adminBookingSchema = z.object({
  firstName: z.string().trim().min(1, 'Obligatorio').max(60).regex(nameRegex, 'Usa solo letras'),
  lastName: optionalName,
  phone: z.string().trim().min(6, 'Introduce un teléfono').max(25),
  email: z.string().trim().toLowerCase().max(254).refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Correo no válido').default(''),
  serviceId: z.uuid('Elige un servicio'),
  date: isoDate,
  time: hhmm,
  notes: z.string().trim().max(500).default(''),
  notifyCustomer: z.boolean(),
});

export const bookingUpdateSchema = z.object({
  id: z.uuid(),
  serviceId: z.uuid().optional(),
  date: isoDate.optional(),
  time: hhmm.optional(),
  status: z.enum(['confirmed', 'completed', 'no_show']).optional(),
  notes: z.string().trim().max(500).optional(),
  internalNotes: z.string().trim().max(1000).optional(),
  notifyCustomer: z.boolean().optional(),
});

export const blockSchema = z.object({
  kind: z.enum(['break', 'vacation', 'blocked']),
  title: z.string().trim().max(120).default(''),
  note: z.string().trim().max(500).default(''),
  allDay: z.boolean(),
  startDate: isoDate,
  endDate: isoDate,
  startTime: hhmm.optional(),
  endTime: hhmm.optional(),
});

export const serviceSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, 'Obligatorio').max(80),
  description: z.string().trim().max(300).default(''),
  durationMinutes: z.coerce.number().int().min(5, 'Mínimo 5 min').max(480, 'Máximo 8 h'),
  price: z.coerce.number().min(0, 'No puede ser negativo').max(10000),
  sortOrder: z.coerce.number().int().min(0).max(100000).default(0),
  isActive: z.boolean().default(true),
});

export const businessSchema = z.object({
  name: z.string().trim().min(1, 'Obligatorio').max(80),
  tagline: z.string().trim().max(160),
  description: z.string().trim().max(1200),
  address: z.string().trim().max(200),
  phone: z.string().trim().max(40),
  instagram: z.string().trim().max(80),
  logo_url: z.string().trim().max(500).refine((v) => v === '' || /^(https:\/\/|\/)/.test(v), 'Debe empezar por https:// o /'),
  privacy_url: z.string().trim().max(500).refine((v) => v === '' || /^(https:\/\/|\/)/.test(v), 'Debe empezar por https:// o /'),
  timezone: z.string().refine(isValidTimezone, 'Zona horaria no válida'),
});

export const rulesSchema = z.object({
  slot_interval_minutes: z.coerce.number().refine((n) => [5, 10, 15, 20, 30, 60].includes(n), 'Valor no válido'),
  min_notice_hours: z.coerce.number().min(0).max(168),
  max_advance_days: z.coerce.number().int().min(1).max(365),
  cancel_notice_hours: z.coerce.number().int().min(0).max(168),
  max_active_bookings: z.coerce.number().int().min(1).max(20),
});

export const hoursSchema = z.array(z.object({
  weekday: z.number().int().min(1).max(7),
  opens_min: z.number().int().min(0).max(1439),
  closes_min: z.number().int().min(1).max(1440),
}).refine((h) => h.closes_min > h.opens_min, 'La hora de cierre debe ser posterior a la de apertura')).max(28);

export const emailSettingsSchema = z.object({
  email_enabled: z.boolean(),
  email_send_reminders: z.boolean(),
  email_notify_barber: z.boolean(),
  barber_email: z.string().trim().toLowerCase().max(254).refine((v) => v === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), 'Correo no válido'),
});

export const whatsappSchema = z.object({
  whatsapp_enabled: z.boolean(),
  whatsapp_notify_barber: z.boolean(),
  whatsapp_send_reminders: z.boolean(),
  barber_phone: z.string().trim().max(25),
});
