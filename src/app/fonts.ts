import localFont from 'next/font/local';

// Fuentes autoalojadas (sin peticiones a Google Fonts: mejor rendimiento y cumplimiento RGPD).
export const bodoni = localFont({
  src: '../fonts/bodoni-moda-latin-wght-normal.woff2',
  variable: '--font-bodoni',
  display: 'swap',
  weight: '400 900',
});
export const hanken = localFont({
  src: '../fonts/hanken-grotesk-latin-wght-normal.woff2',
  variable: '--font-hanken',
  display: 'swap',
  weight: '100 900',
});
