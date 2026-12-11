// =========================================================
// لوحة إدارة PrimeView — الإعدادات العامة
// تنبيه: هذا الملف علني. المفتاح «publishable» عام، والحماية الحقيقية في القاعدة:
// صلاحيات المدير تعمل فقط لمن في pv_admins وبعد رمز التحقق (aal2).
// =========================================================
export { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, MEDIA_BUCKET, TURNSTILE_SITEKEY } from '../../../js/config.js';

/** الموقع العام للشركة: الروابط النسبية للصور (assets/…) تُحسب منه */
export const SITE_URL = 'https://jadkraeem.github.io/primeview/';
export const PRIMECASH_URL = 'https://jadkraeem.github.io/primecash/';
export const THEME_KEY = 'pv-theme';
