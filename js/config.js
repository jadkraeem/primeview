// =========================================================
// PrimeView — الإعدادات العامة
// تنبيه: هذا الملف علني. لا تضع فيه أي مفتاح سري أبداً.
// المفتاح هنا "publishable" (عام)، والحماية الحقيقية من سياسات RLS.
// =========================================================
export const SUPABASE_URL = 'https://wsgpvqwapdpmpqsdjbks.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_NRLTHP1jIdH_DYL7-jtOCw_XXe8s4Tf';
export const MEDIA_BUCKET = 'pv-media';
// مفتاح الموقع لأداة Cloudflare Turnstile (عام، ليس سراً). فارغ = التحقق متوقف.
// المفتاح السري يوضع في لوحة Supabase فقط (Authentication → Attack Protection)، ولا يُكتب هنا أبداً.
// مؤجّلة إلى نهاية المشروع بطلب المالك (2026-12-11). لإعادتها: ضع المفتاح '0x4AAAAAAGp_uMWXvumnvIGe' هنا.
export const TURNSTILE_SITEKEY = '';

/** يقرأ محتوى الموقع من قاعدة البيانات (بدون مكتبة، حتى يبقى الموقع خفيفاً) */
export async function fetchSiteContent(timeoutMs = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/pv_content?id=eq.1&select=data`, {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: 'application/json' },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows?.[0]?.data && typeof rows[0].data === 'object' ? rows[0].data : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** المحتوى المحفوظ يغطّي الافتراضي قسماً قسماً */
export function mergeContent(defaults, saved) {
  const out = structuredClone(defaults);
  if (!saved) return out;
  for (const [k, v] of Object.entries(saved)) {
    if (!(k in out)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = { ...out[k], ...v };
    } else if (v !== null && v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

/** يرسل طلب «صمّم باقتك». السيرفر يعيد حساب السعر بنفسه (pv_submit_order) ولا يثق بأي رقم من المتصفح. */
export async function submitOrder({ name, phone, business, selection, note }) {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/pv_submit_order`, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ p_name: name, p_phone: phone, p_business: business, p_selection: selection, p_note: note }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: body?.message || 'تعذّر إرسال الطلب' };
    return { ok: true, order: body };
  } catch {
    return { ok: false, error: 'تعذّر الاتصال. تأكد من الإنترنت وجرّب مرة ثانية.' };
  }
}
