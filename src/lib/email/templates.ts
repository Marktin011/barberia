import { formatLongDate, formatTime } from '@/lib/time';
import type { NotificationKind } from '@/types/db';

export interface EmailContext {
  shopName: string; customerName: string; customerFirstName: string; customerPhone: string; serviceName: string;
  startAt: string; timezone: string; shopAddress?: string; shopPhone?: string;
  /** Enlace personal para gestionar/cancelar (solo correos al cliente). */
  cancelUrl?: string; /** Enlace al panel (correos al barbero). */ panelUrl?: string; /** Web pública para reservar de nuevo. */ siteUrl?: string;
}
export interface RenderedEmail { subject: string; html: string; text: string }

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function layout(o: { shop: string; heading: string; intro: string; rows: [string, string][]; button?: { label: string; url: string }; note?: string }): string {
  const rows = o.rows.map(([k, v]) => `<tr><td style="padding:6px 16px 6px 0;color:#8a8a8a;font-size:14px;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;font-size:16px;color:#111">${esc(v)}</td></tr>`).join('');
  const button = o.button ? `<p style="margin:28px 0 0"><a href="${esc(o.button.url)}" style="display:inline-block;background:#c5a15a;color:#111;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:3px">${esc(o.button.label)}</a></p>` : '';
  const note = o.note ? `<p style="margin:24px 0 0;font-size:13px;color:#8a8a8a">${esc(o.note)}</p>` : '';
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f2efe8;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-top:4px solid #c5a15a">
<tr><td style="padding:28px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:20px;color:#111">${esc(o.shop)}</td></tr>
<tr><td style="padding:8px 32px 32px"><h1 style="margin:0 0 12px;font-family:Georgia,'Times New Roman',serif;font-weight:normal;font-size:28px;color:#111">${esc(o.heading)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5;color:#333">${esc(o.intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0">${rows}</table>${button}${note}</td></tr></table></td></tr></table></body></html>`;
}

/** Correos transaccionales en español. Los textos reproducen los de WhatsApp (recordatorio incluido). */
export function renderEmail(kind: NotificationKind, c: EmailContext): RenderedEmail {
  const date = formatLongDate(c.startAt, c.timezone);
  const time = formatTime(c.startAt, c.timezone);
  const details: [string, string][] = [['Servicio', c.serviceName], ['Día', date], ['Hora', time]];
  if (c.shopAddress) details.push(['Dirección', c.shopAddress]);
  if (c.shopPhone) details.push(['Teléfono', c.shopPhone]);
  const who: [string, string][] = [['Cliente', c.customerName], ['Teléfono', c.customerPhone], ...details.slice(0, 3)];
  const plain = (lines: string[]) => lines.filter(Boolean).join('\n');

  switch (kind) {
    case 'booking_confirmation': {
      const intro = `Hola, ${c.customerFirstName}. Tu cita en ${c.shopName} está confirmada.`;
      return { subject: `Cita confirmada en ${c.shopName}: ${date}, ${time}`,
        html: layout({ shop: c.shopName, heading: 'Tu cita está confirmada', intro, rows: details, ...(c.cancelUrl ? { button: { label: 'Gestionar o cancelar mi cita', url: c.cancelUrl } } : {}), note: 'Si no puedes venir, cancela desde el botón para liberar el hueco.' }),
        text: plain([intro, '', ...details.map(([k, v]) => `${k}: ${v}`), '', c.cancelUrl ? `Gestionar o cancelar tu cita: ${c.cancelUrl}` : '']) };
    }
    case 'booking_reminder': {
      const intro = `Hola, ${c.customerFirstName}. Te recordamos que mañana tienes una cita en ${c.shopName} a las ${time} para ${c.serviceName}. ¡Te esperamos!`;
      return { subject: `Recordatorio: mañana tienes cita en ${c.shopName} a las ${time}`,
        html: layout({ shop: c.shopName, heading: 'Te esperamos mañana', intro, rows: details, ...(c.cancelUrl ? { button: { label: 'Cancelar mi cita', url: c.cancelUrl } } : {}) }),
        text: plain([intro, '', c.cancelUrl ? `Si no puedes venir, cancela aquí: ${c.cancelUrl}` : '']) };
    }
    case 'booking_cancelled_customer': {
      const intro = `Hola, ${c.customerFirstName}. Tu cita en ${c.shopName} del ${date} a las ${time} (${c.serviceName}) ha sido cancelada.`;
      return { subject: `Cita cancelada en ${c.shopName}`,
        html: layout({ shop: c.shopName, heading: 'Tu cita ha sido cancelada', intro, rows: details.slice(0, 3), ...(c.siteUrl ? { button: { label: 'Reservar otra cita', url: c.siteUrl } } : {}) }),
        text: plain([intro, '', c.siteUrl ? `Reservar otra cita: ${c.siteUrl}` : '']) };
    }
    case 'barber_new_booking': {
      const intro = `${c.customerName} ha reservado ${c.serviceName} para el ${date} a las ${time}.`;
      return { subject: `Nueva reserva: ${c.customerName}, ${date} a las ${time}`,
        html: layout({ shop: c.shopName, heading: 'Nueva reserva', intro, rows: who, ...(c.panelUrl ? { button: { label: 'Abrir el calendario', url: c.panelUrl } } : {}) }),
        text: plain([intro, `Teléfono: ${c.customerPhone}`, c.panelUrl ? `Calendario: ${c.panelUrl}` : '']) };
    }
    case 'barber_cancellation': {
      const intro = `${c.customerName} ha cancelado ${c.serviceName} del ${date} a las ${time}. El horario vuelve a estar libre.`;
      return { subject: `Cita cancelada: ${c.customerName}, ${date} a las ${time}`,
        html: layout({ shop: c.shopName, heading: 'Cita cancelada', intro, rows: who, ...(c.panelUrl ? { button: { label: 'Abrir el calendario', url: c.panelUrl } } : {}) }),
        text: plain([intro, `Teléfono: ${c.customerPhone}`, c.panelUrl ? `Calendario: ${c.panelUrl}` : '']) };
    }
  }
}
