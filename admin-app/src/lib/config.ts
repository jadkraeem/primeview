// =========================================================
// لوحة إدارة PrimeView — الإعدادات العامة
// تنبيه: هذا الملف علني. المفتاح «publishable» عام، والحماية الحقيقية في القاعدة:
// صلاحيات المدير تعمل فقط لمن في pv_admins وبعد رمز التحقق (aal2).
// =========================================================
export { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, MEDIA_BUCKET, TURNSTILE_SITEKEY } from '../../../js/config.js';

/** الموقع العام للشركة: الروابط النسبية للصور (assets/…) تُحسب منه */
export const SITE_URL = 'https://jadkraeem.github.io/primeview/';
export const PRIMECASH_URL = 'https://jadkraeem.github.io/primecash/';
/** المفتاح العام لإشعارات الجوال (الخاص لا يقرؤه إلا الخادم) */
export const PUSH_PUBLIC_KEY = 'BJkgyGnat5kLS6Y7TSGOqDEG2c7FNNylm2vHOeM8ycZV6KBmJPyN6pC38DBE06T-ifA_4O8R-kiBnPXySAfcXaM';
export const THEME_KEY = 'pv-theme';
