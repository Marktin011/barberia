import type { Metadata } from 'next';
import { CalendarClient } from '@/components/admin/calendar/calendar-client';
import { requireAdmin } from '@/lib/auth';
import { loadAdminSettings, loadCalendar, type CalView } from '@/lib/data/admin';
import { isISODate, todayIn } from '@/lib/time';

export const metadata: Metadata = { title: 'Calendario' };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ view?: string; date?: string }> }) {
  const { sb } = await requireAdmin();
  const sp = await searchParams;
  const explicit = sp.view === 'day' || sp.view === 'week' || sp.view === 'month';
  const view: CalView = explicit ? (sp.view as CalView) : 'week';
  const { settings } = await loadAdminSettings(sb);
  const focus = sp.date && isISODate(sp.date) ? sp.date : todayIn(settings.timezone);
  const data = await loadCalendar(sb, view, focus);
  return <CalendarClient view={view} viewIsDefault={!explicit} focus={focus} {...data} />;
}
