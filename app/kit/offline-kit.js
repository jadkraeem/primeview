// =========================================================
// الكاشير دون إنترنت (pv_0015)
// الطلب الجديد يحمل رقماً مرجعياً من الجهاز. إذا انقطع الإنترنت يُحفظ في «صندوق الصادر» على هذا الجهاز،
// ويُرسل تلقائياً بالرقم نفسه عند عودة الاتصال، فلا يتكرر مهما أُعيدت المحاولة (الخادم يُرجع الطلب السابق).
// يُحفظ أيضاً آخر نسخة من بيانات المقهى والمنيو ولوحة الطلبات لتفتح الشاشات دون إنترنت.
// =========================================================
import { sb } from '../core.js';

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const OUT = (cafeId) => `pv-outbox-${cafeId}`;

// ---------- نسخ محفوظة للعمل دون اتصال ----------
export const cacheGet = (key) => store.get(`pv-cache-${key}`, null);
export const cacheSet = (key, v) => store.set(`pv-cache-${key}`, v);
/** عند تسجيل الخروج: تُمسح النسخ المحفوظة (ويبقى صندوق الصادر كي لا يضيع طلب لم يُرسل) */
export function clearCaches() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('pv-cache-')).forEach((k) => localStorage.removeItem(k)); } catch { /* تجاهل */ }
}

/** خطأ شبكة (لا اتصال، أو انقطع أثناء الطلب)، وليس رفضاً من الخادم */
export function isNetError(error) {
  if (!navigator.onLine) return true;
  if (!error) return false;
  const m = String(error.message || error);
  if (/[؀-ۿ]/.test(m)) return false;   // رسائل الخادم عربية: رفض حقيقي
  return /fetch|network|load failed|timeout|timed out|offline|ERR_/i.test(m) || error.status === 0;
}

// ---------- صندوق الصادر ----------
const listeners = new Set();
/** يُنادى عند كل تغيّر في الصندوق أو حالة الاتصال */
export function onOutbox(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = (cafeId) => listeners.forEach((fn) => { try { fn(outbox(cafeId)); } catch { /* تجاهل */ } });

export const outbox = (cafeId) => store.get(OUT(cafeId), []);
function save(cafeId, list) {
  if (!store.set(OUT(cafeId), list)) throw new Error('ذاكرة الجهاز ممتلئة');
  emit(cafeId);
}
const patch = (cafeId, ref, fn) => save(cafeId, outbox(cafeId).map((x) => (x.ref === ref ? fn(x) : x)));
export const dropFromOutbox = (cafeId, ref) => save(cafeId, outbox(cafeId).filter((x) => x.ref !== ref));
export const markPrinted = (cafeId, ref) => patch(cafeId, ref, (x) => ({ ...x, printed: true }));

const newRef = () => (crypto.randomUUID ? crypto.randomUUID()
  : 'r' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12));

const call = (cafeId, it) => sb.rpc('staff_place_order_ref', { p_ref: it.ref, p_cafe: cafeId, p_printed: !!it.printed, ...it.args });

/**
 * إرسال طلب من نقطة البيع. args = { p_kind, p_table, p_name, p_note, p_lines }، view = ما يُعرض ويُطبع (أسماء وكميات).
 * يُرجع { data } عند النجاح، أو { error } عند رفض الخادم، أو { queued } إذا حُفظ على الجهاز.
 */
export async function placeOrder(cafeId, args, view) {
  const it = { ref: newRef(), at: Date.now(), args, view, printed: false };
  if (navigator.onLine) {
    const { data, error } = await call(cafeId, it);
    if (!error) return { data };
    if (!isNetError(error)) return { error };
  }
  save(cafeId, [...outbox(cafeId), it]);
  return { queued: it };
}

let flushing = false;
/** إرسال المحفوظ بالترتيب. onSent(order, item) لكل طلب يصل. يتوقف عند أول خطأ شبكة. */
export async function flushOutbox(cafeId, { onSent, onFailed } = {}) {
  if (flushing || !navigator.onLine) return;
  flushing = true;
  try {
    for (const it of outbox(cafeId)) {
      if (it.error) continue;   // رفضه الخادم: ينتظر قرار الكاشير
      const { data, error } = await call(cafeId, it);
      if (error && isNetError(error)) break;
      if (error) {
        const msg = /[؀-ۿ]/.test(error.message || '') ? error.message : 'رفض الخادم الطلب';
        patch(cafeId, it.ref, (x) => ({ ...x, error: msg }));
        onFailed?.(it, msg);
        continue;
      }
      dropFromOutbox(cafeId, it.ref);
      onSent?.(data, it);
    }
  } finally { flushing = false; }
}

/** إعادة محاولة طلب رفضه الخادم (بعد أن يصحّح الكاشير السبب، مثل فتح وردية أو توفّر الصنف) */
export function retryItem(cafeId, ref) { patch(cafeId, ref, (x) => { const { error, ...rest } = x; return rest; }); }

/** تشغيل الإرسال التلقائي: عند عودة الاتصال، وكل ١٥ ثانية، وعند العودة إلى الشاشة */
export function startOutbox(cafeId, handlers) {
  const go = () => flushOutbox(cafeId, handlers);
  const net = () => { emit(cafeId); go(); };
  window.addEventListener('online', net);
  window.addEventListener('offline', net);
  window.addEventListener('storage', (e) => { if (e.key === OUT(cafeId)) emit(cafeId); });   // تبويب آخر على الجهاز نفسه
  document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  const t = setInterval(go, 15000);
  go();
  return { flush: go, stop: () => clearInterval(t) };
}
