import { AtSign, MapPin, Phone } from 'lucide-react';
import type { Metadata } from 'next';
import { BookingFlow } from '@/components/booking/booking-flow';
import { InstallButton } from '@/components/pwa/pwa';
import { SetupNotice } from '@/components/setup-notice';
import { loadPublicShop, loadSettings, type PublicShop } from '@/lib/data/shop';
import { isSupabaseConfigured } from '@/lib/env';
import { summarizeHours } from '@/lib/hours-summary';
import { normalizePhone } from '@/lib/phone';
import { todayIn } from '@/lib/time';

export const dynamic = 'force-dynamic';

async function getShop(): Promise<{ shop: PublicShop; whatsappEnabled: boolean; emailEnabled: boolean } | { error: string }> {
  if (!isSupabaseConfigured()) return { error: '' };
  try {
    const [shop, settings] = await Promise.all([loadPublicShop(), loadSettings()]);
    return { shop, whatsappEnabled: settings.whatsapp_enabled, emailEnabled: settings.email_enabled };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Error desconocido' };
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const r = await getShop();
  if ('error' in r) return { title: 'Reserva tu cita' };
  return { title: `${r.shop.name} · Reserva tu cita`, description: r.shop.tagline || undefined };
}

export default async function Home() {
  const r = await getShop();
  if ('error' in r) return <SetupNotice detail={r.error} />;
  const { shop, whatsappEnabled, emailEnabled } = r;
  const hours = summarizeHours(shop.hours);
  const maps = shop.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.address}`)}` : '';
  const ig = shop.instagram.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '');

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-carbon/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <a href="#" className="flex items-center gap-3">
            {shop.logoUrl
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={shop.logoUrl} alt="" className="size-9 rounded-full object-cover" />
              : <span aria-hidden className="grid size-9 place-items-center rounded-full border border-gold font-display text-lg text-gold">{shop.name.charAt(0).toUpperCase()}</span>}
            <span className="font-display text-xl">{shop.name}</span>
          </a>
          <a href="#reservar" className="btn btn-gold btn-sm">Reservar cita</a>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden">
          <div aria-hidden className="pole absolute inset-y-0 left-0 w-3 sm:left-6 sm:w-6" />
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_15%_-10%,rgb(197_161_90/0.10),transparent)]" aria-hidden />
          <div className="mx-auto max-w-6xl px-5 pb-20 pt-16 pl-9 sm:pl-24 sm:pt-24">
            <h1 className="rise max-w-4xl text-[clamp(3.25rem,10vw,8rem)] leading-[0.92] tracking-tight">{shop.name}</h1>
            {shop.tagline && <p className="rise mt-6 max-w-xl text-lg text-white/70 sm:text-xl" style={{ animationDelay: '120ms' }}>{shop.tagline}</p>}
            {shop.description && <p className="rise mt-4 max-w-xl text-white/55" style={{ animationDelay: '200ms' }}>{shop.description}</p>}
            <div className="rise mt-9 flex flex-wrap items-center gap-x-6 gap-y-3" style={{ animationDelay: '280ms' }}>
              <a href="#reservar" className="btn btn-gold px-7 py-3 text-base">Reservar cita</a>
              {maps && <a href={maps} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm text-white/70 hover:text-gold"><MapPin className="size-4" />{shop.address}</a>}
            </div>
          </div>
          <div className="rule" />
        </section>

        <section id="reservar" className="mx-auto max-w-6xl scroll-mt-16 px-5 py-20 sm:py-28">
          <h2 className="mb-12 max-w-2xl text-4xl sm:text-5xl">Reserva tu cita</h2>
          <BookingFlow services={shop.services.map(({ id, name, description, duration_minutes }) => ({ id, name, description, duration_minutes }))}
            timezone={shop.timezone} today={todayIn(shop.timezone)} maxAdvanceDays={shop.maxAdvanceDays} shopName={shop.name}
            privacyUrl={shop.privacyUrl || '/privacidad'} whatsappEnabled={whatsappEnabled} emailEnabled={emailEnabled}
            turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ''}
            shopWhatsapp={(normalizePhone(shop.phone) ?? '').replace('+', '')} />
        </section>

        <section className="border-t border-white/10">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-16 sm:grid-cols-2">
            <div>
              <h2 className="mb-6 text-3xl">Horario</h2>
              <dl className="space-y-3">
                {hours.map((h) => (
                  <div key={h.days} className="flex items-baseline gap-3">
                    <dt className="w-44 shrink-0 text-white/70">{h.days}</dt>
                    <dd className={h.value === 'Cerrado' ? 'text-mute' : 'tabular-nums'}>{h.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <h2 className="mb-6 text-3xl">Dónde estamos</h2>
              <div className="space-y-3 text-white/80">
                {shop.address && <p className="flex items-start gap-3"><MapPin className="mt-0.5 size-4 shrink-0 text-gold" />{shop.address}</p>}
                {shop.phone && <p className="flex items-center gap-3"><Phone className="size-4 text-gold" /><a href={`tel:${shop.phone.replace(/\s/g, '')}`} className="hover:text-gold">{shop.phone}</a></p>}
                {ig && <p className="flex items-center gap-3"><AtSign className="size-4 text-gold" /><a href={`https://instagram.com/${ig}`} target="_blank" rel="noreferrer" className="hover:text-gold">@{ig}</a></p>}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-sm text-mute">
          <p>© {new Date().getFullYear()} {shop.name}</p>
          <div className="flex items-center gap-5">
            <InstallButton className="btn btn-line btn-sm" />
            <a href={shop.privacyUrl || '/privacidad'} className="hover:text-white">Privacidad</a>
          </div>
        </div>
      </footer>
    </>
  );
}
