// =========================================================
// منيو الزبون (رابط الـ QR): /m/?c=<رابط المقهى>
// بتصميم منيو ديلي دوز، بلون المقهى (درجات من brand-palette).
// بيقرأ من دالة public_menu بس (ما في وصول للجداول)، وبيتحدّث لحاله
// لما صاحب المقهى يعدّل (إشارة على قناة 'menu:<رقم المقهى>').
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';
import { menuVars } from '../js/brand-palette.js';
import { artSvg, catCode, CAT_EN } from '../js/item-art.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const fmtNum = (n) => new Intl.NumberFormat('en-US').format(n);
const priceHTML = (n) => `${fmtNum(n)}<small>ل.س</small>`;
const img = (path) => (path ? `${SUPABASE_URL}/storage/v1/object/public/cafe-media/${path.split('/').map(encodeURIComponent).join('/')}` : '');
const slug = (new URLSearchParams(location.search).get('c') || '').trim().toLowerCase();
const hasAr = (s) => /[؀-ۿ]/.test(s);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  $('#state').innerHTML = `<span class="msg-ico" aria-hidden="true">${icon}</span><h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}`;
  $('#state').classList.remove('hidden'); $('#page').classList.add('hidden');
}

function applyColors(hex) {
  const root = document.documentElement.style;
  Object.entries(menuVars(hex)).forEach(([k, v]) => root.setProperty(k, v));
  requestAnimationFrame(() => { $('#themeColor').content = getComputedStyle(document.documentElement).getPropertyValue('--dark').trim(); });
}

// اللوغو بشكل ديلي دوز: الاسم بخط اللوغو + سطر صغير تحته
function logoHTML(cafe, withImg) {
  return `${withImg && cafe.logo ? `<img class="logo-img" src="${esc(img(cafe.logo))}" alt="">` : ''}<span class="txt">${esc(cafe.name)}<small>CAFE &amp; MORE</small></span>`;
}

function artIcon(catName, itemName, cls) {
  return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">${artSvg(catCode(catName), itemName)}</svg>`;
}

function render() {
  const cafe = data.cafe;
  document.title = `${cafe.name} | المنيو`;
  applyColors(cafe.color);
  $('#navLogo').innerHTML = logoHTML(cafe, true);
  $('#footLogo').innerHTML = logoHTML(cafe, false);
  if (cafe.logo) $('#favicon').href = img(cafe.logo);
  // الاسم الكبير: آخر كلمة بالذهبي متل «Daily Dose»
  const words = cafe.name.trim().split(/\s+/);
  const h1 = $('#cafeName');
  h1.classList.toggle('ar', hasAr(cafe.name));
  h1.innerHTML = words.length > 1 ? `${esc(words.slice(0, -1).join(' '))}<br><span>${esc(words.at(-1))}</span>` : esc(cafe.name);

  const cats = data.categories.filter((c) => c.items.length);
  const nItems = cats.reduce((n, c) => n + c.items.length, 0);
  $('#infobar').innerHTML = `<div>${fmtNum(cats.length)} ${cats.length === 1 ? 'قسم' : 'أقسام'}<br>بالمنيو</div>
    <div>${fmtNum(nItems)} صنف<br>محدّث لحظياً</div><div>لأي طلب<br>اسأل الموظف</div>`;
  const tape = [...cats.map((c) => c.name), 'المنيو محدّث لحظة بلحظة'];
  const run = Array.from({ length: Math.max(2, Math.ceil(12 / tape.length)) }, () => tape).flat();
  $('#tape').innerHTML = [...run, ...run].map((t) => `<span>${esc(t)}</span>`).join('');
  $('#tape').style.setProperty('--dur', `${Math.max(25, run.length * 3)}s`);

  if (!cats.length) {
    $('#tabs').innerHTML = ''; $('#searchWrap').classList.add('hidden');
    $('#menu').innerHTML = '<p class="state">المنيو قيد التجهيز، ارجع بعد شوي ☕</p>';
    return;
  }
  $('#searchWrap').classList.remove('hidden');
  $('#tabs').innerHTML = `${cats.map((c, i) => `<a href="#c${c.id}" data-cat="${c.id}"${i === 0 ? ' aria-current="true"' : ''}>${esc(c.name)}</a>`).join('')}<i class="bar" id="tabBar"></i>`;
  let idx = 0;
  $('#menu').innerHTML = cats.map((c) => {
    const code = catCode(c.name);
    return `<section class="cat" id="c${c.id}" data-sec="${c.id}">
      <div class="cat-head"><div><span class="label">${String(cats.indexOf(c) + 1).padStart(2, '0')} — ${fmtNum(c.items.length)} صنف</span><h2>${esc(c.name)}</h2></div>
        <span class="en">${esc(CAT_EN[code] || 'MENU')}</span></div>
      <div class="items">${c.items.map((it) => `<button type="button" class="item${it.available ? '' : ' off'}" data-item="${it.id}" data-search="${esc(`${it.name} ${it.description || ''}`.toLowerCase())}">
        <span class="top"><span class="idx">${String(++idx).padStart(3, '0')}</span>${it.available ? '' : '<span class="tag">نفد</span>'}</span>
        ${it.image ? `<span class="ph"><img src="${esc(img(it.image))}" alt="" loading="lazy" decoding="async"></span>` : artIcon(c.name, it.name, 'ic')}
        <h3>${esc(it.name)}</h3>
        ${it.description ? `<p class="sub">${esc(it.description)}</p>` : ''}
        <span class="foot"><span class="price">${priceHTML(it.price)}</span></span>
      </button>`).join('')}</div>
    </section>`;
  }).join('');
  applySearch();
  spy();
}

// ---------- البحث ----------
function applySearch() {
  const q = $('#search').value.trim().toLowerCase();
  let any = false;
  $$('.cat').forEach((sec) => {
    let n = 0;
    $$('.item', sec).forEach((it) => { const hit = !q || it.dataset.search.includes(q); it.classList.toggle('hidden', !hit); if (hit) n++; });
    sec.classList.toggle('hidden', !n); if (n) any = true;
  });
  $('#noResults').classList.toggle('hidden', any || !q);
}
$('#search').addEventListener('input', applySearch);

// ---------- التبويب الحالي + الخط الذهبي تحته ----------
function moveBar() {
  const a = $('#tabs a[aria-current="true"]'), bar = $('#tabBar');
  if (!a || !bar) return;
  const box = $('#tabs'), r = a.getBoundingClientRect(), pr = box.getBoundingClientRect();
  bar.style.width = `${r.width}px`;
  bar.style.transform = `translateX(${r.left - pr.left + box.scrollLeft}px)`;
}
let io = null;
function spy() {
  io?.disconnect();
  const seen = new Map();
  io = new IntersectionObserver((entries) => {
    entries.forEach((e) => seen.set(e.target.dataset.sec, e.isIntersecting ? e.boundingClientRect.top : Infinity));
    const top = [...seen.entries()].filter(([, t]) => t !== Infinity).sort((a, b) => a[1] - b[1])[0];
    if (!top) return;
    $$('#tabs a').forEach((a) => {
      const on = a.dataset.cat === top[0];
      if (on && a.getAttribute('aria-current') !== 'true') a.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduced() ? 'auto' : 'smooth' });
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    moveBar();
  }, { rootMargin: '-140px 0px -55% 0px' });
  $$('.cat').forEach((s) => io.observe(s));
  requestAnimationFrame(moveBar);
}
addEventListener('resize', moveBar);
addEventListener('scroll', () => $('#nav')?.classList.toggle('scrolled', scrollY > 40), { passive: true });

// ---------- تفاصيل الصنف (فاتورة ديلي دوز) ----------
function openItem(id) {
  let cat = null;
  const it = data.categories.flatMap((c) => c.items.map((x) => { if (String(x.id) === id) cat = c; return x; })).find((x) => String(x.id) === id);
  if (!it) return;
  $('#sheet').innerHTML = `<button class="close" type="button" aria-label="إغلاق">✕</button>
    <article class="rc">
      <div class="rc-head"><span class="logo">${logoHTML(data.cafe, false)}</span><span>${esc(cat.name)}</span></div>
      ${it.image ? `<img class="rc-img" src="${esc(img(it.image))}" alt="">` : artIcon(cat.name, it.name, 'rc-art')}
      <h2>${esc(it.name)}</h2>
      ${it.description ? `<p class="rc-desc">${esc(it.description)}</p>` : ''}
      <div class="rc-sep"></div>
      <div class="rc-row"><span>السعر</span>${it.available ? '' : '<span class="tag">نفد حالياً</span>'}</div>
      <div class="rc-big">${fmtNum(it.price)} <small style="font-size:16px">ل.س</small></div>
      <div class="rc-barcode"></div>
      <p class="rc-foot">شكراً لزيارتك ☕</p>
    </article>`;
  document.body.classList.add('open-item');
  $('#sheet .close').focus();
}
function closeItem() { document.body.classList.remove('open-item'); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-item]');
  if (b) { openItem(b.dataset.item); return; }
  if (e.target.closest('#sheet .close') || e.target.id === 'sheetBg') closeItem();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeItem(); });

// ---------- التحميل والتحديث الحي ----------
async function load(silent = false) {
  try {
    const r = await fetchMenu();
    loadedAt = Date.now();
    if (!r.found) { stateMsg('🔍', 'المنيو غير موجود', 'تأكد من الرابط أو امسح الكود من جديد.'); return; }
    if (!r.open) { data = null; applyColors(r.cafe.color); stateMsg('☕', r.cafe.name, 'المنيو متوقف مؤقتاً. اسأل الموظف عن الأصناف.'); return; }
    // تحديث صامت: نحافظ على مكان التمرير والبحث
    const y = scrollY;
    data = r; render();
    $('#state').classList.add('hidden'); $('#page').classList.remove('hidden');
    if (silent) scrollTo({ top: y }); else moveBar();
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
