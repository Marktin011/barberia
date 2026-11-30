'use server';
import { redirect } from 'next/navigation';
import { BookingError, cancelByToken } from '@/lib/booking-service';

export async function cancelAction(formData: FormData) {
  const token = String(formData.get('token') ?? '');
  let target = `/cita/${encodeURIComponent(token)}`;
  try {
    await cancelByToken(token);
  } catch (e) {
    if (e instanceof BookingError) target += `?error=${e.code}`;
    else throw e;
  }
  redirect(target); // fuera del try: redirect() lanza una excepción interna de Next
}
