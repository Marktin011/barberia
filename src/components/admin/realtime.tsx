'use client';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useToast } from '@/components/ui/toast';
import { browserDb } from '@/lib/supabase/browser';

interface BookingRow { service_name?: string; status?: string; source?: string }

/** Suscripción Realtime (respeta RLS: solo recibe eventos un administrador autenticado). Refresca los datos sin recargar. */
export function RealtimeRefresh() {
  const router = useRouter();
  const toast = useToast();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const db = browserDb();
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 400);
    };
    const channel = db.channel('admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        const row = payload.new as BookingRow;
        if (payload.eventType === 'INSERT' && row.source === 'web') toast(`Nueva reserva: ${row.service_name ?? 'cita'}`, 'success');
        if (payload.eventType === 'UPDATE' && row.status === 'cancelled' && (payload.old as BookingRow).status !== 'cancelled') toast('Se ha cancelado una cita', 'info');
        refresh();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'availability_blocks' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'external_events' }, refresh)
      .subscribe();
    return () => { if (timer.current) clearTimeout(timer.current); void db.removeChannel(channel); };
  }, [router, toast]);

  return null;
}
