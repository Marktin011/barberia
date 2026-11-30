import { formatLongDate, formatTime } from '@/lib/time';
import { formatPhone } from '@/lib/phone';
import type { NotificationKind } from '@/types/db';

/** Código de idioma con el que se crean las plantillas en Meta (español genérico). */
export const TEMPLATE_LANGUAGE = 'es';

export interface TemplateDef {
  name: string;
  category: 'UTILITY';
  /** Texto exacto que hay que registrar en WhatsApp Manager. {{n}} son las variables, en este orden. */
  body: string;
  /** Ejemplos de variables (Meta los exige al enviar la plantilla a revisión). */
  example: string[];
  /** Botón de URL dinámica: la URL registrada termina en /cita/{{1}} y la variable es el token del cliente. */
  button?: { text: string; path: string };
}

export const TEMPLATES: Record<NotificationKind, TemplateDef> = {
  booking_confirmation: {
    name: 'reserva_confirmada', category: 'UTILITY',
    body: 'Hola {{1}}, tu cita en {{2}} está confirmada: {{3}} el {{4}} a las {{5}}. Si necesitas cambiarla o cancelarla, usa el botón de abajo.',
    example: ['Marcos', 'Barbería Norte', 'Corte clásico', 'viernes 27 de noviembre', '17:30'],
    button: { text: 'Gestionar cita', path: '/cita/{{1}}' },
  },
  booking_reminder: {
    name: 'recordatorio_cita', category: 'UTILITY',
    body: 'Hola, {{1}}. Te recordamos que mañana tienes una cita en {{2}} a las {{3}} para {{4}}. ¡Te esperamos!',
    example: ['Marcos', 'Barbería Norte', '17:30', 'Corte clásico'],
    button: { text: 'Gestionar cita', path: '/cita/{{1}}' },
  },
  booking_cancelled_customer: {
    name: 'cita_cancelada', category: 'UTILITY',
    body: 'Hola, {{1}}. Tu cita en {{2}} del {{3}} a las {{4}} ({{5}}) ha sido cancelada. Cuando quieras, puedes reservar otra desde nuestra web.',
    example: ['Marcos', 'Barbería Norte', 'viernes 27 de noviembre', '17:30', 'Corte clásico'],
  },
  barber_new_booking: {
    name: 'aviso_nueva_reserva', category: 'UTILITY',
    body: 'Nueva reserva: {{1}} ({{2}}) ha reservado {{3}} para el {{4}} a las {{5}}.',
    example: ['Marcos Pérez', '+34 612 34 56 78', 'Corte clásico', 'viernes 27 de noviembre', '17:30'],
  },
  barber_cancellation: {
    name: 'aviso_cita_cancelada', category: 'UTILITY',
    body: 'Cita cancelada: {{1}} ({{2}}) ha cancelado {{3}} del {{4}} a las {{5}}. El horario vuelve a estar libre.',
    example: ['Marcos Pérez', '+34 612 34 56 78', 'Corte clásico', 'viernes 27 de noviembre', '17:30'],
  },
};

export interface MessageContext {
  shopName: string;
  customerFirstName: string;
  customerFullName: string;
  customerPhoneE164: string;
  serviceName: string;
  startAt: string;
  timezone: string;
  cancelToken?: string;
}
export interface RenderedMessage { template: string; language: string; body: string[]; buttonUrlParam?: string }

/** WhatsApp rechaza variables vacías, con saltos de línea, tabulaciones o 4+ espacios seguidos. */
export const cleanParam = (value: string) => (value.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim() || '—').slice(0, 120);

export function renderMessage(kind: NotificationKind, c: MessageContext): RenderedMessage {
  const date = formatLongDate(c.startAt, c.timezone);
  const time = formatTime(c.startAt, c.timezone);
  const def = TEMPLATES[kind];
  let body: string[];
  switch (kind) {
    case 'booking_confirmation': body = [c.customerFirstName, c.shopName, c.serviceName, date, time]; break;
    case 'booking_reminder': body = [c.customerFirstName, c.shopName, time, c.serviceName]; break;
    case 'booking_cancelled_customer': body = [c.customerFirstName, c.shopName, date, time, c.serviceName]; break;
    case 'barber_new_booking':
    case 'barber_cancellation': body = [c.customerFullName, formatPhone(c.customerPhoneE164), c.serviceName, date, time]; break;
  }
  return {
    template: def.name,
    language: TEMPLATE_LANGUAGE,
    body: body.map(cleanParam),
    ...(def.button && c.cancelToken ? { buttonUrlParam: c.cancelToken } : {}),
  };
}
