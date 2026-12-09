// =========================================================
// منيو الزبون (رابط الـ QR): /m/?c=<رابط المقهى>
// بيقرأ من دالة public_menu بس (ما في وصول للجداول)، وبيتحدّث لحاله
// لما صاحب المقهى يعدّل (إشارة على قناة 'menu:<رقم المقهى>').
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const fmtPrice = (n) => `${new Intl.NumberFormat('ar-SY-u-nu-latn').format(n)} ل.س`;
const img = (path) => (path ? `${SUPABASE_URL}/storage/v1/object/public/cafe-media/${path.split('/').map(encodeURIComponent).join('/')}` : '');
const slug = (new URLSearchParams(location.search).get('c') || '').trim().toLowerCase();

let data = null, channel = null, loadedAt = 0;

async function fetchMenu() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_menu`, {
    method: 'POST',
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_slug: slug }),
  });
  if (!res.ok) throw new Error('http ' + res.status);
  return res.json();
}

function stateMsg(icon, title, text) {
  $('#state').innerHTML = `<div class="msg"><span class="msg-ico" aria-hidden="true">${icon}</span><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}</div>`;
  $('#state').classList.remove('hidden'); $('#page').classList.add('hidden');
}

// لون نص مقروء فوق لون المقهى
function onColor(hex) {
  const n = parseInt(String(hex || '').slice(1), 16);
  if (Number.isNaN(n)) return '#fff';
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) > 0.4 ? '#14201f' : '#ffffff';
}

function render() {
  const cafe = data.cafe;
  document.title = `${cafe.name} | المنيو`;
  const root = document.documentElement.style;
  root.setProperty('--cafe', cafe.color); root.setProperty('--on-cafe', onColor(cafe.color));
  $('#cafeName').textContent = cafe.name;
  $('#logo').innerHTML = cafe.logo ? `<img src="${esc(img(cafe.logo))}" alt="">` : esc([...cafe.name.trim()][0] || '☕');
  if (cafe.logo) $('#favicon').href = img(cafe.logo);

  const cats = data.categories.filter((c) => c.items.length);
  if (!cats.length) {
    $('#cats').innerHTML = ''; $('#list').innerHTML = '<div class="msg small"><span class="msg-ico" aria-hidden="true">☕</span><p>المنيو قيد التجهيز، ارجع بعد شوي.</p></div>';
    $('.search-wrap').classList.add('hidden');
    return;
  }
  $('.search-wrap').classList.remove('hidden');
  $('#cats').innerHTML = cats.map((c, i) => `<a class="cat${i === 0 ? ' on' : ''}" href="#c${c.id}" data-cat="${c.id}">${esc(c.name)}</a>`).join('');
  $('#list').innerHTML = cats.map((c) => `<section class="sec" id="c${c.id}" data-sec="${c.id}">
    <h2>${esc(c.name)}</h2>
    <div class="items">${c.items.map((it) => `<button class="item${it.available ? '' : ' out'}${it.image ? '' : ' no-img'}" type="button" data-item="${it.id}" data-search="${esc((it.name + ' ' + it.description).toLowerCase())}">
      <span class="it-text">
        <b>${esc(it.name)}</b>
        ${it.description ? `<small>${esc(it.description)}</small>` : ''}
        <span class="it-price"><span class="num">${esc(fmtPrice(it.price))}</span>${it.available ? '' : '<span class="badge-out">نفد</span>'}</span>
      </span>
      ${it.image ? `<span class="it-img"><img src="${esc(img(it.image))}" alt="" loading="lazy" decoding="async"></span>` : ''}
    </button>`).join('')}</div>
  </section>`).join('');
  applySearch();
  spy();
}

// ---------- البحث ----------
function applySearch() {
  const q = $('#search').value.trim().toLowerCase();
  let any = false;
  $$('.sec').forEach((sec) => {
    let n = 0;
    $$('.item', sec).forEach((it) => { const hit = !q || it.dataset.search.includes(q); it.classList.toggle('hidden', !hit); if (hit) n++; });
    sec.classList.toggle('hidden', !n); if (n) any = true;
  });
  $('#noResults').classList.toggle('hidden', any || !q);
  $('#cats').classList.toggle('dim', !!q);
}
$('#search').addEventListener('input', applySearch);

// ---------- القسم الظاهر يتعلّم بشريط الأقسام ----------
let io = null;
function spy() {
  io?.disconnect();
  const seen = new Map();
  io = new IntersectionObserver((entries) => {
    entries.forEach((e) => seen.set(e.target.dataset.sec, e.isIntersecting ? e.boundingClientRect.top : Infinity));
    const top = [...seen.entries()].filter(([, t]) => t !== Infinity).sort((a, b) => a[1] - b[1])[0];
    if (!top) return;
    $$('#cats .cat').forEach((a) => {
      const on = a.dataset.cat === top[0];
      if (on && !a.classList.contains('on')) a.scrollIntoView({ block: 'nearest', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      a.classList.toggle('on', on);
    });
  }, { rootMargin: '-120px 0px -55% 0px' });
  $$('.sec').forEach((s) => io.observe(s));
}

// ---------- تفاصيل الصنف ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-item]');
  if (!b) return;
  const it = data.categories.flatMap((c) => c.items).find((x) => String(x.id) === b.dataset.item);
  if (!it || (!it.image && !it.description)) return;
  $('#sheetBody').innerHTML = `${it.image ? `<img class="sheet-img" src="${esc(img(it.image))}" alt="">` : ''}
    <div class="sheet-text"><h2>${esc(it.name)}</h2>${it.description ? `<p>${esc(it.description)}</p>` : ''}
    <span class="it-price big"><span class="num">${esc(fmtPrice(it.price))}</span>${it.available ? '' : '<span class="badge-out">نفد</span>'}</span></div>`;
  $('#itemSheet').showModal();
});
$('#itemSheet').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

$('#themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
  syncThemeColor();
});
function syncThemeColor() { $('#themeColor').content = getComputedStyle(document.body).backgroundColor; }

// ---------- التحميل والتحديث الحي ----------
async function load(silent = false) {
  try {
    const r = await fetchMenu();
    loadedAt = Date.now();
    if (!r.found) { stateMsg('🔍', 'المنيو غير موجود', 'تأكد من الرابط أو امسح الكود من جديد.'); return; }
    if (!r.open) { data = null; stateMsg('☕', r.cafe.name, 'المنيو متوقف مؤقتاً. اسأل الموظف عن الأصناف.'); return; }
    // تحديث صامت: نحافظ على مكان التمرير والبحث
    const y = scrollY;
    data = r; render();
    $('#state').classList.add('hidden'); $('#page').classList.remove('hidden');
    if (silent) scrollTo({ top: y });
    syncThemeColor();
    listen(r.cafe.id);
  } catch {
    if (!silent) stateMsg('📶', 'ما في اتصال', 'تأكد من الإنترنت وجرّب مرة ثانية.');
  }
}
let timer = null;
const reloadSoon = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 500); };
function listen(cafeId) {
  if (channel || !window.supabase) return;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  channel = sb.channel(`menu:${cafeId}`).on('broadcast', { event: 'changed' }, reloadSoon).subscribe();
}
// إذا الصفحة كانت بالخلفية فترة: نجيب آخر نسخة لما يرجع
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - loadedAt > 60000) load(true); });

if (!slug) stateMsg('🔍', 'المنيو غير موجود', 'امسح كود الـ QR الموجود على الطاولة.');
else load();
