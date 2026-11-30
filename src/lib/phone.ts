import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/mobile';

/** Devuelve el número en formato E.164 (+34612345678) o null si no es un móvil válido. */
export function normalizePhone(input: string, defaultCountry: CountryCode = 'ES'): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), defaultCountry);
  return parsed && parsed.isValid() ? parsed.number : null;
}

/** La Cloud API de WhatsApp espera el número sin el signo +. */
export const toWhatsAppId = (e164: string) => e164.replace(/^\+/, '');

export function formatPhone(e164: string): string {
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}
