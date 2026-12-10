// =========================================================
// PrimeView — التحقق من أن المستخدم إنسان (Cloudflare Turnstile) في نماذج الدخول
// المربع غير مرئي عادةً، ولا يطلب نقرة إلا عند الاشتباه.
// الرمز يُرسل مع طلب الدخول إلى Supabase، والتحقق الحقيقي يتم على الخادم بالمفتاح السري.
// إذا كان TURNSTILE_SITEKEY فارغاً فالتحقق متوقف ويعيد token() قيمة undefined.
// =========================================================
import { TURNSTILE_SITEKEY } from './config.js';

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading = null;

function loadScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SRC; s.async = true;
      s.onload = () => resolve(window.turnstile);
      s.onerror = () => { loading = null; reject(new Error('turnstile')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** يربط مربع تحقق بعنصر داخل النموذج. host: عنصر فارغ يظهر فيه المربع عند الحاجة فقط */
export function captcha(host) {
  if (!TURNSTILE_SITEKEY) return { enabled: false, prime() {}, token: async () => undefined, reset() {} };
  let id = null, tok = null, waiters = [];
  const flush = (v) => { const w = waiters; waiters = []; w.forEach((f) => f(v)); };
  async function prime() {
    if (id !== null) return;
    const ts = await loadScript();
    if (id !== null) return;
    id = ts.render(host, {
      sitekey: TURNSTILE_SITEKEY,
      language: 'ar',
      theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
      appearance: 'interaction-only',
      size: 'flexible',
      'refresh-expired': 'auto',
      // عند الاشتباه يظهر مربع للنقر: نُظهره للمستخدم، والطلب ينتظر نقرته ثم يكمل وحده
      'before-interactive-callback': () => host.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      callback: (t) => { tok = t; flush(t); },
      'expired-callback': () => { tok = null; },
      'error-callback': () => { tok = null; flush(null); return true; },
    });
  }
  // ينتظر الرمز؛ يعيد null إذا تعذّر التحقق خلال المهلة
  async function token(ms = 90000) {
    try { await prime(); } catch { return null; }
    if (tok) return tok;
    return new Promise((resolve) => {
      const t = setTimeout(() => { waiters = waiters.filter((f) => f !== done); resolve(null); }, ms);
      const done = (v) => { clearTimeout(t); resolve(v); };
      waiters.push(done);
    });
  }
  // الرمز يُستعمل مرة واحدة: بعد كل محاولة نطلب رمزاً جديداً
  function reset() { tok = null; if (id !== null && window.turnstile) window.turnstile.reset(id); }
  return { enabled: true, prime: () => prime().catch(() => {}), token, reset };
}

export const CAPTCHA_FAIL = 'تعذّر التحقق من أنك لست برنامجاً آلياً. تأكد من الإنترنت، ثم حدّث الصفحة وحاول مرة أخرى.';
/** هل الخطأ من Supabase بسبب التحقق؟ */
export const isCaptchaError = (error) => !!error && /captcha/i.test(error.message || '');
