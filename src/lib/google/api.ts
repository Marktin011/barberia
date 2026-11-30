const BASE = 'https://www.googleapis.com/calendar/v3';

export class GoogleApiError extends Error {
  constructor(public status: number, public reason: string, message: string) { super(message); this.name = 'GoogleApiError'; }
  get retryable(): boolean {
    return this.status >= 500 || this.status === 429 || (this.status === 403 && /rateLimit|quota/i.test(this.reason));
  }
}

export interface GoogleEvent {
  id: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  description?: string;
  etag?: string;
  updated?: string;
  eventType?: string;
  transparency?: 'opaque' | 'transparent';
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  extendedProperties?: { private?: Record<string, string> };
  reminders?: { useDefault: boolean; overrides?: { method: string; minutes: number }[] };
}
export type GoogleEventInput = Omit<GoogleEvent, 'etag' | 'updated'>;

export interface EventsPage { items?: GoogleEvent[]; nextPageToken?: string; nextSyncToken?: string }
export interface WatchResponse { id: string; resourceId: string; expiration?: string }
export type TokenProvider = (forceRefresh: boolean) => Promise<string>;

const enc = encodeURIComponent;

export class CalendarApi {
  constructor(
    private readonly calendarId: string,
    private readonly token: TokenProvider,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, path: string, opts: { query?: Record<string, string | undefined>; body?: unknown } = {}): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) qs.set(k, v);
    const url = `${BASE}${path}${qs.size ? `?${qs}` : ''}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await this.fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${await this.token(attempt > 0)}`, 'Content-Type': 'application/json' },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 && attempt === 0) continue; // token caducado: se refresca y se reintenta una vez
      if (res.status === 204) return undefined as T;
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string; errors?: { reason?: string }[] } };
      if (!res.ok) {
        throw new GoogleApiError(res.status, json.error?.errors?.[0]?.reason ?? json.error?.status ?? '', json.error?.message ?? `HTTP ${res.status}`);
      }
      return json as T;
    }
    throw new GoogleApiError(401, 'authError', 'Google rechazó las credenciales');
  }

  private events = () => `/calendars/${enc(this.calendarId)}/events`;

  insert(event: GoogleEventInput) { return this.call<GoogleEvent>('POST', this.events(), { query: { sendUpdates: 'none' }, body: event }); }
  patch(id: string, event: Partial<GoogleEventInput>) { return this.call<GoogleEvent>('PATCH', `${this.events()}/${enc(id)}`, { query: { sendUpdates: 'none' }, body: event }); }
  get(id: string) { return this.call<GoogleEvent>('GET', `${this.events()}/${enc(id)}`); }
  list(query: Record<string, string | undefined>) { return this.call<EventsPage>('GET', this.events(), { query }); }

  /** Borrar es idempotente: si el evento ya no existe, se considera hecho. */
  async remove(id: string): Promise<void> {
    try {
      await this.call('DELETE', `${this.events()}/${enc(id)}`, { query: { sendUpdates: 'none' } });
    } catch (e) {
      if (e instanceof GoogleApiError && (e.status === 404 || e.status === 410)) return;
      throw e;
    }
  }

  watch(body: { id: string; type: 'web_hook'; address: string; token: string; params?: { ttl: string } }) {
    return this.call<WatchResponse>('POST', `${this.events()}/watch`, { body });
  }
  async stopChannel(body: { id: string; resourceId: string }): Promise<void> {
    try { await this.call('POST', '/channels/stop', { body }); } catch (e) {
      if (e instanceof GoogleApiError && (e.status === 404 || e.status === 410)) return;
      throw e;
    }
  }
}
