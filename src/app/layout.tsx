import type { Metadata, Viewport } from 'next';
import { ServiceWorkerRegister } from '@/components/pwa/pwa';
import { ToastProvider } from '@/components/ui/toast';
import { bodoni, hanken } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Reserva tu cita', template: '%s' },
  description: 'Reserva tu cita online en segundos.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'Barbería', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  themeColor: '#111111',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${bodoni.variable} ${hanken.variable}`}>
      <body>
        <ToastProvider>{children}</ToastProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
