// =========================================================
// PrimeView — خطوة الأمان في نماذج الدخول (Cloudflare Turnstile): تمنع المحاولات الآلية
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
  let id = null, tok = null, waiters = [], closeTimer = 0;
  const flush = (v) => { const w = waiters; waiters = []; w.forEach((f) => f(v)); };
  // البطاقة: عنوان وشرح بالعربية فوق مربع Cloudflare، ولا تظهر إلا إذا طُلبت نقرة
  const note = document.createElement('p');
  const title = document.createElement('b');
  const text = document.createElement('span');
  const box = document.createElement('div');
  note.className = 'captcha-note'; box.className = 'captcha-box';
  note.append(title, text);
  const say = (t, s) => { title.textContent = t; text.textContent = s; };
  function open() {
    clearTimeout(closeTimer);
    say('خطوة أمان سريعة', 'اضغط على المربع أدناه لنتأكد أن الدخول منك أنت، وسيكتمل تلقائياً بعدها.');
    host.classList.remove('is-done'); host.classList.add('is-open');
    host.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function done() {
    if (!host.classList.contains('is-open')) return;
    say('تم التأكيد', 'شكراً لك، نكمل الدخول الآن.');
    host.classList.add('is-done');
    closeTimer = setTimeout(() => host.classList.remove('is-open', 'is-done'), 1600);
  }
  async function prime() {
    if (id !== null) return;
    const ts = await loadScript();
    if (id !== null) return;
    host.replaceChildren(note, box);
    // المربع العريض يحتاج 300 بكسل على الأقل؛ في الجوالات الصغيرة نستعمل الحجم المصغّر
    const par = host.parentElement, cs = par ? getComputedStyle(par) : null;
    // عرض النموذج الداخلي + 28 (البطاقة تمتد 14 من كل جهة) − 20 (هامشها الداخلي)، كما في site.css
    const room = par ? par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 8 : 0;
    id = ts.render(box, {
      sitekey: TURNSTILE_SITEKEY,
      language: 'ar',
      theme: document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark',
      appearance: 'interaction-only',
      size: room >= 300 ? 'flexible' : 'compact',
      'refresh-expired': 'auto',
      // عند الاشتباه يظهر مربع للنقر: نُظهر البطاقة، والطلب ينتظر النقرة ثم يكمل وحده
      'before-interactive-callback': open,
      'after-interactive-callback': done,
      callback: (t) => { tok = t; done(); flush(t); },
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

export const CAPTCHA_FAIL = 'لم تكتمل خطوة الأمان. تأكّد من اتصالك بالإنترنت، ثم أعد تحميل الصفحة وحاول مجدداً.';
/** هل الخطأ من Supabase بسبب التحقق؟ */
export const isCaptchaError = (error) => !!error && /captcha/i.test(error.message || '');
