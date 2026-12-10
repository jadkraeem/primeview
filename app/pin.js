// =========================================================
// تطبيق PrimeView — دخول عمّال المطبخ والصالة برمز من ٦ أرقام
// الرابط: pin.html?c=<رابط المقهى>. الرمز يُتحقق منه في الدالة الطرفية pin-login
// (مع حدّ للمحاولات الخاطئة)، ثم ندخل برمز لمرة واحدة ونفتح الشاشة المناسبة.
// =========================================================
import { sb, $, esc, toast } from './core.js';
import { applyToolsBrand } from './kit/kit.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';

const KEY = 'pv-pin';
const params = new URLSearchParams(location.search);
const saved = (() => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } })();
const slug = (params.get('c') || saved).trim().toLowerCase();
const DEST = { kitchen: 'kitchen.html', waiter: 'hall.html', charcoal: 'hall.html', hall: 'hall.html' };
let pin = '', busy = false;

async function start() {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) {
    $('#app').innerHTML = `<div class="login-screen"><div class="card login-box"><div class="state">
      <div style="font-size:40px">🔑</div><h3>رابط الدخول غير كامل</h3>
      <p>اطلب من صاحب المقهى رابط «دخول الموظفين برمز» وافتحه من جديد.</p>
      <a class="btn" href="./">الدخول بالبريد الإلكتروني</a></div></div></div>`;
    return;
  }
  // جلسة سابقة صالحة: نكمل مباشرة
  const { data: { session } } = await sb.auth.getSession();
  if (session) { if (await go()) return; }
  let name = '';
  try {
    const { data } = await sb.rpc('public_menu', { p_slug: slug });
    if (data?.cafe) { name = data.cafe.name; if (data.cafe.color) applyToolsBrand({ brand_color: data.cafe.color }); }
  } catch { /* الاسم اختياري */ }
  $('#app').innerHTML = `<div class="login-screen"><form class="card login-box" novalidate>
    <span class="brand">${esc(name || 'PrimeView')}<small>CAFE & MORE</small></span>
    <h2>دخول الموظفين</h2>
    <p class="sub">اكتب رمزك المكوّن من ٦ أرقام.</p>
    <div class="pin-dots" aria-hidden="true">${'<i></i>'.repeat(6)}</div>
    <p class="form-error" role="alert" style="text-align:center"></p>
    <input class="sr-only" id="pin-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="رمز الدخول">
    <div class="pin-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="btn" type="button" data-d="${n}">${n}</button>`).join('')}
      <button class="btn btn-ghost" type="button" data-clear aria-label="مسح الكل">مسح</button>
      <button class="btn" type="button" data-d="0">0</button>
      <button class="btn btn-ghost" type="button" data-back aria-label="حذف رقم">⌫</button></div>
    <a class="pin-alt" href="./">المالك والكاشير: الدخول بالبريد الإلكتروني</a>
  </form></div>`;
  const form = $('form'), input = $('#pin-in');
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || busy) return;
    if (b.dataset.d !== undefined) add(b.dataset.d);
    else if (b.dataset.back !== undefined) set(pin.slice(0, -1));
    else if (b.dataset.clear !== undefined) set('');
  });
  // لوحة المفاتيح على الحاسوب
  document.addEventListener('keydown', (e) => {
    if (busy || e.target === input) return;
    const ar = '٠١٢٣٤٥٦٧٨٩'.indexOf(e.key);
    if (/^[0-9]$/.test(e.key) || ar >= 0) add(String(ar >= 0 ? ar : e.key));
    else if (e.key === 'Backspace') set(pin.slice(0, -1));
  });
  input.addEventListener('input', () => { const v = input.value.replace(/\D/g, '').slice(0, 6); input.value = ''; set(v); if (v.length === 6) submit(); });
}

function set(v) {
  pin = v;
  document.querySelectorAll('.pin-dots i').forEach((d, i) => d.classList.toggle('on', i < pin.length));
  $('.form-error').textContent = '';
}
function add(d) {
  if (pin.length >= 6) return;
  set(pin + d);
  if (pin.length === 6) submit();
}

async function submit() {
  busy = true;
  document.querySelectorAll('.pin-pad .btn').forEach((b) => { b.disabled = true; });
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/pin-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ action: 'login', slug, pin }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.token_hash) throw new Error(body.error || 'تعذّر الدخول. حاول بعد قليل.');
    const { error } = await sb.auth.verifyOtp({ token_hash: body.token_hash, type: 'email' });
    if (error) throw new Error('تعذّر الدخول. حاول مرة أخرى.');
    try { localStorage.setItem(KEY, slug); } catch { /* تجاهل */ }
    location.replace(DEST[body.kind] || 'hall.html');
  } catch (e) {
    const msg = /fetch|network/i.test(e.message) ? 'تعذّر الاتصال. تأكد من الإنترنت.' : e.message;
    set('');
    $('.form-error').textContent = msg;
    const dots = $('.pin-dots');
    dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
    busy = false;
    document.querySelectorAll('.pin-pad .btn').forEach((b) => { b.disabled = false; });
  }
}

/** صاحب جلسة سابقة: إلى شاشته (الصالة أو المطبخ)، وإلا نبقى في صفحة الرمز */
async function go() {
  const { data: hall } = await sb.rpc('hall_me');
  if (hall) { location.replace('hall.html'); return true; }
  const { data: cafes } = await sb.rpc('my_cafes');
  const c = cafes?.[0];
  if (c?.role === 'kitchen') { location.replace('kitchen.html'); return true; }
  if (c) { location.replace('./'); return true; }
  return false;
}

start().catch(() => toast('تعذّر التحميل. أعد فتح الصفحة.', true));
