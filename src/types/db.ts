export type BookingStatus = 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type BlockKind = 'break' | 'vacation' | 'blocked';
export type SyncStatus = 'pending' | 'synced' | 'failed' | 'not_applicable';
export type NotificationKind =
  | 'booking_confirmation' | 'booking_reminder' | 'booking_cancelled_customer' | 'barber_new_booking' | 'barber_cancellation';

export interface BusinessSettings {
  id: 1; name: string; tagline: string; description: string; address: string; phone: string; instagram: string;
  logo_url: string; privacy_url: string; timezone: string; slot_interval_minutes: number; min_notice_minutes: number;
  max_advance_days: number; cancel_notice_hours: number; max_active_bookings: number;
  whatsapp_enabled: boolean; whatsapp_notify_barber: boolean; whatsapp_send_reminders: boolean; barber_phone: string;
  email_enabled: boolean; email_send_reminders: boolean; email_notify_barber: boolean; barber_email: string;
}
export interface BusinessHourRow { id: string; weekday: number; opens_min: number; closes_min: number }
export interface Service {
  id: string; name: string; description: string; duration_minutes: number; price_cents: number; is_active: boolean; sort_order: number;
}
export interface Customer {
  id: string; first_name: string; last_name: string; phone_e164: string; email: string | null; notes: string; is_blocked: boolean;
  whatsapp_consent_at: string | null; created_at: string;
}
export interface Booking {
  id: string; customer_id: string; service_id: string | null; service_name: string; service_price_cents: number;
  duration_minutes: number; start_at: string; end_at: string; status: BookingStatus; source: 'web' | 'admin';
  notes: string; internal_notes: string; cancel_token_hash: string; cancel_token_ciphertext: string;
  cancel_token_expires_at: string; cancelled_at: string | null; cancelled_by: 'customer' | 'admin' | 'system' | null;
  cancel_reason: string | null; google_event_id: string | null; google_event_etag: string | null;
  calendar_sync_status: SyncStatus; calendar_sync_attempts: number; calendar_sync_next_at: string;
  calendar_sync_error: string | null; calendar_synced_at: string | null; created_at: string; updated_at: string;
}
export interface BookingWithCustomer extends Booking { customer: Customer }
export interface AvailabilityBlock {
  id: string; kind: BlockKind; title: string; note: string; start_at: string; end_at: string;
}
export interface ExternalEvent {
  google_event_id: string; summary: string; start_at: string; end_at: string; all_day: boolean;
  transparency: 'opaque' | 'transparent'; status: 'confirmed' | 'tentative'; etag: string | null; synced_at: string;
}
export interface CalendarConnection {
  id: 1; account_email: string; calendar_id: string; refresh_token_ciphertext: string; access_token_ciphertext: string | null;
  access_token_expires_at: string | null; scope: string; status: 'active' | 'error' | 'revoked'; sync_token: string | null;
  sync_lock_until: string | null; resync_requested: boolean; last_sync_at: string | null; last_full_sync_at: string | null;
  last_error: string | null; consecutive_failures: number; watch_channel_id: string | null; watch_resource_id: string | null;
  watch_token_hash: string | null; watch_expires_at: string | null; watch_error: string | null;
}
export interface NotificationQueueRow {
  id: string; kind: NotificationKind; recipient: 'customer' | 'barber'; booking_id: string; dedupe_key: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled'; run_at: string; attempts: number; max_attempts: number;
  locked_at: string | null; last_error: string | null; sent_at: string | null; created_at: string;
}
export interface NotificationLog {
  id: string; queue_id: string | null; booking_id: string | null; kind: string; recipient: string; to_phone: string;
  template_name: string; channel: 'whatsapp' | 'email'; status: 'sent' | 'delivered' | 'read' | 'failed'; provider_message_id: string | null;
  error_code: string | null; error_message: string | null; attempt: number; created_at: string;
}
export interface CustomerStats {
  customer_id: string; total_bookings: number; visits: number; cancelled_bookings: number;
  last_visit_at: string | null; next_booking_at: string | null;
}
