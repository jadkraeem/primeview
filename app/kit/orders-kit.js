// =========================================================
// مشترك بين شاشة الطلبات (الكاشير) وشاشة المطبخ:
// الوقت والمؤقتات، صوت التنبيه، وتغذية الطلبات اللحظية.
// =========================================================
import { sb, esc, fmtNum } from '../core.js';
import { cacheGet, cacheSet, isNetError } from './offline-kit.js';
import { tableText } from './tables-kit.js';

const TZ = 'Asia/Damascus';
export const fmtTime = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
/** المدة المنقضية بصيغة 05:32 أو 1:05:32 */
export function elapsed(fromTs, toTs = Date.now()) {
  let s = Math.max(0, Math.floor((new Date(toTs) - new Date(fromTs)) / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const p = (x) => String(x).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
export const minutesSince = (ts) => (Date.now() - new Date(ts)) / 60000;
export const LATE_MIN = 15;   // الطلب بيصير أحمر بعد ١٥ دقيقة

export const STATUS = {
  new: { label: 'جديد', badge: 'badge-gold' },
  preparing: { label: 'قيد التحضير', badge: 'badge-warn' },
  ready: { label: 'جاهز', badge: 'badge-ok' },
  done: { label: 'تم التسليم', badge: '' },
  cancelled: { label: 'ملغى', badge: 'badge-danger' },
};
/** مكان الطلب: طاولة ٥ — الشرفة / سفري · سامر / كاونتر */
export function orderPlace(o) {
  if (o.kind === 'table') return `🍽️ ${tableText(o.table, o.table_label)}${o.name ? ` · ${o.name}` : ''}`;
  if (o.kind === 'takeaway') return `🥡 سفري${o.name ? ` · ${o.name}` : ''}`;
  return `🧾 كاونتر${o.name ? ` · ${o.name}` : ''}`;
}
/** أسطر الطلب. prices: بيبيّن السعر الخاص والسطر اليدوي (للكاشير، مو للمطبخ) */
export const linesHTML = (o, prices = false) => o.lines.map((l) => `<div class="order-line"><span class="q num">${fmtNum(l.qty)}×</span>${esc(l.name)}
  ${prices && l.manual ? '<span class="badge line-tag">يدوي</span>' : ''}
  ${prices && !l.manual && l.menu_price != null && l.price !== l.menu_price ? `<span class="badge line-tag" title="سعر المنيو ${esc(fmtNum(l.menu_price))}">سعر خاص <span class="num">${esc(fmtNum(l.price))}</span></span>` : ''}
  ${l.note ? `<span class="note">✎ ${esc(l.note)}</span>` : ''}</div>`).join('');

// ---------- الصوت (المتصفح بيسمح فيه بعد أول لمسة للصفحة) ----------
const SOUND_KEY = 'pv-sound';
let ctx = null;
export const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } };
const audioReady = () => !!ctx && ctx.state === 'running';
function unlock() {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); ctx.resume?.(); } catch { /* ما في صوت */ }
}
const views = new Set();
document.addEventListener('pointerdown', () => { if (soundOn() && !audioReady()) { unlock(); setTimeout(() => views.forEach((f) => f()), 150); } }, true);
export function soundButton(btn) {
  const paint = () => {
    const on = soundOn();
    btn.textContent = !on ? '🔕 الصوت متوقف' : audioReady() ? '🔔 الصوت مفعّل' : '🔔 اضغط لتفعيل الصوت';
    btn.classList.toggle('btn-gold', on && audioReady());
    btn.setAttribute('aria-pressed', String(on));
  };
  views.add(paint);
  btn.addEventListener('click', () => {
    if (soundOn() && !audioReady()) { unlock(); } else { try { localStorage.setItem(SOUND_KEY, soundOn() ? 'off' : 'on'); } catch { /* تجاهل */ } if (soundOn()) unlock(); }
    setTimeout(paint, 150);
  });
  paint();
}
export function beep(times = 3) {
  if (!soundOn() || !audioReady()) return;
  const now = ctx.currentTime;
  for (let i = 0; i < times; i++) {
    [880, 1320].forEach((f, j) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t = now + i * 0.45 + j * 0.16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + 0.16);
    });
  }
}

// ---------- تغذية الطلبات: تحميل + إشارة لحظية + تحديث احتياطي كل ٢٠ ثانية ----------
export function startOrdersFeed({ cafeId, scope = () => 'active', onData, onConn, onError, onCall }) {
  let known = null, timer = null, busy = false, again = false;
  async function load() {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const key = `board-${cafeId}-${scope()}`;
      let { data, error } = await sb.rpc('orders_board', { p_cafe: cafeId, p_scope: scope() });
      if (error && isNetError(error)) {
        // دون اتصال: آخر لوحة محفوظة على الجهاز (مرة واحدة، دون تنبيه طلبات جديدة)
        onConn?.('off');
        if (!known && (data = cacheGet(key))) error = null;
      } else if (!error) cacheSet(key, data);
      if (error && !isNetError(error)) throw error;
      if (!error) {
        const ids = new Set(data.orders.map((o) => o.id));
        // طلب جديد = ما كان معروف قبل، وحالته «جديد» (أول تحميل ما بيعتبر شي جديد)
        const fresh = known ? data.orders.filter((o) => !known.has(o.id) && o.status === 'new').map((o) => o.id) : [];
        known = new Set([...(known || []), ...ids]);
        onData(data, fresh);
      }
    } catch (e) { onError?.(e); }
    busy = false;
    if (again) { again = false; load(); }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  const ch = sb.channel(`orders:${cafeId}`).on('broadcast', { event: 'changed' }, soon)
    .on('broadcast', { event: 'call' }, () => onCall?.())
    .subscribe((s) => {
      onConn?.(s === 'SUBSCRIBED' ? 'on' : s === 'CLOSED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'off' : '');
      if (s === 'SUBSCRIBED' && known) soon();   // رجع الاتصال: منجيب يلي فاتنا
    });
  const poll = setInterval(load, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  load();
  return { reload: load, stop: () => { clearInterval(poll); sb.removeChannel(ch); } };
}

export async function setStatus(cafeId, id, status, reason = '') {
  const { data, error } = await sb.rpc('order_set_status', { p_cafe: cafeId, p_id: id, p_status: status, p_reason: reason });
  if (error) throw error;
  return data;
}
