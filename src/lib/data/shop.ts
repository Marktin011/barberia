import 'server-only';
import { adminDb } from '@/lib/supabase/admin';
import type { BusinessHourRow, BusinessSettings, Service } from '@/types/db';

export async function loadSettings(): Promise<BusinessSettings> {
  const { data, error } = await adminDb().from('business_settings').select('*').eq('id', 1).single();
  if (error || !data) throw new Error(`No se pudieron cargar los ajustes: ${error?.message ?? 'sin datos'}`);
  return data as BusinessSettings;
}

export interface PublicShop {
  name: string; tagline: string; description: string; address: string; phone: string; instagram: string;
  logoUrl: string; privacyUrl: string; timezone: string; maxAdvanceDays: number;
  hours: BusinessHourRow[]; services: Service[];
}

/** Solo los campos que pueden ser públicos (nunca el teléfono del barbero ni flags internos). */
export async function loadPublicShop(): Promise<PublicShop> {
  const db = adminDb();
  const [settings, hours, services] = await Promise.all([
    loadSettings(),
    db.from('business_hours').select('*').order('weekday').order('opens_min'),
    db.from('services').select('*').eq('is_active', true).order('sort_order').order('name'),
  ]);
  if (hours.error) throw new Error(hours.error.message);
  if (services.error) throw new Error(services.error.message);
  return {
    name: settings.name, tagline: settings.tagline, description: settings.description, address: settings.address,
    phone: settings.phone, instagram: settings.instagram, logoUrl: settings.logo_url, privacyUrl: settings.privacy_url,
    timezone: settings.timezone, maxAdvanceDays: settings.max_advance_days,
    hours: (hours.data ?? []) as BusinessHourRow[], services: (services.data ?? []) as Service[],
  };
}
