// =========================================================
// إرسال الأخطاء إلى لوحة إدارة برايم فيو (pv_0088) من الصفحات العادية (منيو الزبائن).
// لا نرسل الضجيج المعتاد (انقطاع الإنترنت، إضافات المتصفح)، ولا أكثر من 10 أخطاء في الزيارة،
// ولا رابط الصفحة بمعاملاته (قد يحمل رمز بطاقة الولاء).
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const NOISE = /ResizeObserver loop|^Script error|Non-Error promise rejection|AbortError|aborted|Failed to fetch|NetworkError|Load failed|fetch failed|TimeoutError/i;

export function watchErrors(app, getCafe = () => null) {
  const sent = new Set();
  let count = 0;
  function report(e, source) {
    try {
      if (!navigator.onLine || count >= 10) return;
      const msg = String(e?.message ? `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message}` : e ?? '').trim().slice(0, 500);
      if (!msg || msg === '[object Object]' || NOISE.test(msg)) return;
      const stack = String(e?.stack || '').split('\n').slice(0, 8).join('\n').slice(0, 2000);
      const src = source || stack.match(/https?:\/\/[^\s)]+:\d+:\d+/)?.[0] || '';
      if (src && !src.startsWith(location.origin)) return;
      const key = `${msg}|${src}`;
      if (sent.has(key)) return;
      sent.add(key); count++;
      let cafe = null;
      try { cafe = getCafe() || null; } catch { cafe = null; }
      if (cafe && !/^[0-9a-f-]{36}$/i.test(cafe)) cafe = null;
      fetch(`${SUPABASE_URL}/rest/v1/rpc/pv_log_error`, {
        method: 'POST', keepalive: true,
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_app: app, p_message: msg, p_source: src || null, p_stack: stack || null, p_page: location.pathname, p_cafe: cafe }),
      }).catch(() => {});
    } catch { /* الإبلاغ لا يكسر الصفحة أبداً */ }
  }
  addEventListener('error', (e) => { if (e.error || e.message) report(e.error || e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : undefined); });
  addEventListener('unhandledrejection', (e) => report(e.reason));
  return report;
}
