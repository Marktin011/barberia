'use client';
import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; remove: (id: string) => void };
  }
}

/** Cloudflare Turnstile (anti-bots). Solo se monta si hay NEXT_PUBLIC_TURNSTILE_SITE_KEY. */
export function Turnstile({ siteKey, onToken, resetKey }: { siteKey: string; onToken: (token: string) => void; resetKey: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let widget: string | undefined;
    let cancelled = false;
    const render = () => {
      if (cancelled || !ref.current || !window.turnstile) return;
      widget = window.turnstile.render(ref.current, {
        sitekey: siteKey, theme: 'dark', callback: onToken,
        'expired-callback': () => onToken(''), 'error-callback': () => onToken(''),
      });
    };
    if (window.turnstile) render();
    else {
      let script = document.getElementById('cf-turnstile') as HTMLScriptElement | null;
      if (!script) {
        script = document.createElement('script');
        script.id = 'cf-turnstile';
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        document.head.appendChild(script);
      }
      script.addEventListener('load', render);
    }
    return () => { cancelled = true; if (widget) window.turnstile?.remove(widget); };
  }, [siteKey, onToken, resetKey]);
  return <div ref={ref} className="min-h-[65px]" />;
}
