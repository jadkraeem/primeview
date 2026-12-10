// =========================================================
// تطبيق PrimeView — «شاشة الصالة» للكرسون وعامل الأراكيل (يدخل برمز من «الرواتب»)
// ترى فقط نداءات الطاولات التي تخصّك، مع صوت، وزر «تم» كبير.
// عامل الصالة ليس عضواً في الفريق: لا يصل إلى الطلبات ولا الحسابات ولا أي أداة أخرى.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, registerSW } from './core.js';
import { applyToolsBrand, withBusy } from './kit/kit.js';
import { soundButton } from './kit/orders-kit.js';
import { callsFeed, callHTML, tickCalls, callDone, CALL } from './kit/calls-kit.js';
import { tableText } from './kit/tables-kit.js';

const KIND = { waiter: 'كرسون', charcoal: 'أراكيل', hall: 'كرسون وأراكيل' };
let me = null, feed = null, data = { calls: [] };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { toPin(); return; }
  const { data: h, error } = await sb.rpc('hall_me');
  if (error || !h) {
    // صاحب حساب بالبريد فتح الصفحة بالخطأ: إلى أدواته دون تسجيل خروج
    const { data: cafes } = await sb.rpc('my_cafes');
    if (cafes?.length) { location.replace('./'); return; }
    toPin(true); return;
  }
  me = h;
  applyToolsBrand(me);
  $('#app').innerHTML = `<div class="main-area">
    <header class="topbar"><div class="topbar-in">
      <span class="brand" style="font-size:20px">${esc(me.name)}</span>
      <span class="spacer"></span>
      <span class="conn" id="conn" title="الاتصال اللحظي بالنداءات"></span>
      <button class="btn btn-sm" id="sound-btn" type="button"></button>
      <button class="btn btn-sm theme-btn" id="themeBtn" type="button" aria-label="تبديل الوضع الليلي والنهاري"><span class="sun">☀️</span><span class="moon">🌙</span></button>
      <button class="btn btn-sm btn-ghost" id="logout" type="button">خروج ⎋</button>
    </div></header>
    <main class="page hall-page">
      <div class="page-head"><h2>🛎️ نداءات الطاولات</h2><span class="muted">${esc(me.member_name)} · ${esc(KIND[me.kind] || '')}</span></div>
      <div data-open><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>
      <div data-done></div>
    </main></div>`;
  soundButton($('#sound-btn'));
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
  });
  $('#logout').addEventListener('click', async () => { await sb.auth.signOut(); toPin(); });

  feed = callsFeed(me.id, (d, fresh) => {
    data = d; paint(fresh);
    if (fresh.length) {
      const c = d.calls.find((x) => x.id === fresh[0]);
      toast(fresh.length > 1 ? `${fmtNum(fresh.length)} نداءات جديدة` : `${CALL[c.kind].icon} ${tableText(fmtNum(c.table), c.table_label)}: ${CALL[c.kind].label}`);
      navigator.vibrate?.([200, 100, 200]);
    }
  }, (e) => {
    // أُلغي الرمز أو أوقف الموظف: نعود لصفحة الرمز
    if (/صلاحية/.test(e?.message || '')) { sb.auth.signOut().finally(() => toPin(true)); return; }
    toast(errText(e), true);
  });
  const ch = sb.channel(`orders:${me.id}`).on('broadcast', { event: 'call' }, () => feed.reload())
    .subscribe((s) => {
      const c = $('#conn');
      if (c) c.className = `conn ${s === 'SUBSCRIBED' ? 'on' : s === 'CLOSED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'off' : ''}`;
      if (s === 'SUBSCRIBED') feed.reload();
    });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { feed.reload(); keepAwake(); } });
  window.addEventListener('pagehide', () => sb.removeChannel(ch));
  setInterval(() => tickCalls($('.hall-page')), 1000);
  keepAwake();

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-call-done]');
    if (!b || b.disabled) return;
    const id = Number(b.closest('[data-call]').dataset.call);
    withBusy(b, true);
    try {
      await callDone(me.id, id);
      data.calls = data.calls.map((c) => (c.id === id ? { ...c, done_at: new Date().toISOString(), by: me.member_name } : c));
      paint();
    } catch (err) { toast(errText(err), true); withBusy(b, false); }
  });
}

function paint(fresh = []) {
  const open = data.calls.filter((c) => !c.done_at), done = data.calls.filter((c) => c.done_at).slice(-6).reverse();
  $('[data-open]').innerHTML = open.length
    ? `<div class="calls-list">${open.map((c) => callHTML(c, { big: true, fresh: fresh.includes(c.id) })).join('')}</div>`
    : `<div class="state hall-empty"><div class="ico">☕</div><h3>لا توجد نداءات الآن</h3><p>اترك الشاشة مفتوحة، وسيصلك كل نداء جديد بصوت تنبيه.</p></div>`;
  $('[data-done]').innerHTML = done.length
    ? `<h3 class="list-title" style="margin-top:22px">أُنجز مؤخراً</h3><div class="calls-list">${done.map((c) => callHTML(c, { big: true })).join('')}</div>` : '';
  document.title = open.length ? `(${open.length}) شاشة الصالة` : 'شاشة الصالة | تطبيق PrimeView';
}

// الشاشة تبقى مضاءة ما دامت مفتوحة (إن سمح الجهاز)
let lock = null;
async function keepAwake() {
  try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { /* غير مدعوم */ }
}

function toPin(stopped = false) {
  let slug = '';
  try { slug = localStorage.getItem('pv-pin') || ''; } catch { /* تجاهل */ }
  if (stopped) sb.auth.signOut();
  location.replace(`pin.html${slug ? `?c=${encodeURIComponent(slug)}` : ''}`);
}

start().catch((e) => toast(errText(e), true));
registerSW();
