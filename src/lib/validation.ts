import { z } from 'zod';

const nameRegex = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.\-]*$/u;
const personName = (max: number) =>
  z.string().trim().min(1, 'Obligatorio').max(max, `Máximo ${max} caracteres`)
    .regex(nameRegex, 'Usa solo letras, espacios, guiones o apóstrofos');

export const publicBookingSchema = z.object({
  serviceId: z.uuid('Servicio no válido'),
  startAt: z.iso.datetime({ message: 'Fecha y hora no válidas' }),
  firstName: personName(60),
  lastName: personName(80),
  phone: z.string().trim().min(6, 'Introduce tu teléfono').max(25, 'Teléfono demasiado largo'),
  email: z.string().trim().toLowerCase().max(254, 'Correo demasiado largo').pipe(z.email('Introduce un correo válido')),
  notes: z.string().trim().max(300, 'Máximo 300 caracteres').optional().default(''),
  consent: z.literal(true, { error: 'Debes aceptar para poder reservar' }),
  website: z.string().max(0).optional(), // honeypot: los humanos no lo ven ni lo rellenan
  turnstileToken: z.string().max(4096).optional(),
});
export type PublicBookingInput = z.infer<typeof publicBookingSchema>;

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
