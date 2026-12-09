// =========================================================
// تطبيق PrimeView — الدخول، التفعيل بالكود، ولوحة المقهى
// القفل الحقيقي بقاعدة البيانات (has_module + RLS)؛ هذه الصفحة تعرض الحالة فقط.
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, fetchSiteContent, mergeContent } from '../js/config.js';
import { DEFAULT_CONTENT } from '../js/content.js';
import { sb, $, $$, esc, digits, ROLE, toast, busy, errText, applyBrand, cafeMarkHTML, uploadImage, removeImages, bindThemeButton, registerSW } from './core.js';
import { toolsFor } from './kit/kit.js';

const fmtDay = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', dateStyle: 'long' }).format(new Date(d));

// الأدوات اللي صارت جاهزة بالتطبيق (رقم الوحدة ← رابطها). بتنضاف مرحلة بمرحلة.
const READY = { menu: 'menu.html', orders: 'orders.html', kitchen: 'kitchen.html', accounting: 'cash.html', inventory: 'inventory.html', loyalty: 'loyalty.html', nfc: 'nfc.html' };
// وحدات هي خدمات من فريقنا مو أدوات بالتطبيق
const SERVICES = new Set(['photos', 'promo', 'custom', 'domain', 'voice', 'priority']);

let content = mergeContent(DEFAULT_CONTENT, null);
const STAFF_LINK = new URLSearchParams(location.search).has('staff');
let cafe = null;

// ---------- أدوات صغيرة ----------
function show(id) { ['loading', 'login', 'activate', 'home'].forEach((x) => $(`#${x}`).classList.toggle('hidden', x !== id)); }
const waLink = (text) => {
  const p = (content.contact?.phones || []).find((x) => x.whatsapp && digits(x.number));
  return p ? `https://wa.me/${digits(p.number)}?text=${encodeURIComponent(text)}` : '';
};

// ---------- الشاشة الرئيسية ----------
function renderHome() {
  applyBrand(cafe);
  $('#cafeMark').innerHTML = cafeMarkHTML(cafe);
  $('#cafeName').textContent = cafe.name;
  $('#cafeRole').textContent = ROLE[cafe.role] || '';
  const boss = ['owner', 'manager'].includes(cafe.role);
  $('#settingsBtn').classList.toggle('hidden', !boss);
  if (cafe.member_name) $('#cafeRole').textContent = `${cafe.member_name} · ${ROLE[cafe.role] || ''}`;

  // أدواتي: الأدوات المفتوحة لدوري (الموظف بيشوف هيدي بس)
  const mine = toolsFor(cafe);
  const mineHTML = `<section class="mgroup"><h2>أدواتك</h2><div class="tiles">${mine.length ? mine.map((t) => `<a class="tile on" href="${esc(t.href)}">
      <span class="tile-name">${t.icon} ${esc(t.label)}</span></a>`).join('')
    : '<div class="tile off"><span class="tile-name">ما في أدوات مفتوحة إلك هلق</span><p>إذا لازم يكون عندك أداة، خبّر صاحب المقهى.</p></div>'}</div></section>`;

  // حالة الاشتراك
  const b = $('#subBanner'), end = cafe.ends_at ? new Date(cafe.ends_at) : null;
  const daysLeft = end ? Math.ceil((end - Date.now()) / 864e5) : 0;
  const graceLeft = end ? Math.ceil((end.getTime() + cafe.grace_days * 864e5 - Date.now()) / 864e5) : 0;
  const renew = waLink(`مرحباً PrimeView، بدي جدّد اشتراك «${cafe.name}».`);
  const renewBtn = renew ? `<a class="btn btn-primary btn-sm" href="${esc(renew)}" target="_blank" rel="noopener">جدّد اشتراكك</a>` : '';
  if (cafe.state === 'active') {
    b.className = `sub-banner ${daysLeft <= 7 ? 'warn' : 'ok'}`;
    b.innerHTML = `<p>اشتراكك فعّال لحد <b>${esc(fmtDay(end))}</b>${daysLeft <= 7 ? ` · باقي ${daysLeft} ${daysLeft === 1 ? 'يوم' : 'أيام'}` : ''}.</p>${daysLeft <= 7 ? renewBtn : ''}`;
  } else if (cafe.state === 'grace') {
    b.className = 'sub-banner warn';
    b.innerHTML = `<p>انتهى اشتراكك بتاريخ <b>${esc(fmtDay(end))}</b>. أدواتك بتضل مفتوحة <b>${graceLeft} ${graceLeft === 1 ? 'يوم' : 'أيام'}</b> كمان، جدّد قبل ما تتقفل.</p>${renewBtn}`;
  } else {
    b.className = 'sub-banner bad';
    b.innerHTML = `<p>اشتراكك منتهي وأدواتك مقفولة. <b>بياناتك محفوظة</b>، جدّد وبترجع كل شي متل ما كان.</p>${renewBtn}`;
  }
  // الموظف: تنبيه بس إذا الاشتراك خلص، والتجديد من صاحب المقهى
  if (!boss) {
    b.classList.toggle('hidden', cafe.state === 'active');
    if (cafe.state !== 'active') b.innerHTML = `<p>${cafe.state === 'grace' ? 'اشتراك المقهى انتهى وبيتقفل قريباً.' : 'اشتراك المقهى منتهي والأدوات مقفولة.'} خبّر صاحب المقهى يجدّد.</p>`;
    $('#modules').innerHTML = mineHTML;
    show('home');
    return;
  }
  b.classList.remove('hidden');

  // الأدوات: المفتوحة أولاً ضمن كل مجموعة
  const mods = content.builder?.modules || [];
  const groups = [...new Set(mods.map((m) => m.group || 'أدوات'))];
  $('#modules').innerHTML = mineHTML + groups.map((g) => {
    const list = mods.filter((m) => (m.group || 'أدوات') === g).sort((a, c) => Number(!!cafe.modules[c.id]) - Number(!!cafe.modules[a.id]));
    return `<section class="mgroup"><h2>${esc(g)} <small>· باقتك</small></h2><div class="tiles">${list.map((m) => {
      const on = !!cafe.modules[m.id], qty = cafe.modules[m.id];
      if (on) {
        const tag = READY[m.id] ? '<span class="tag on">مفعّل</span>' : SERVICES.has(m.id) ? '<span class="tag on">خدمة مفعّلة · فريقنا بيتواصل معك</span>' : '<span class="tag soon">مفعّل · قيد التجهيز بالتطبيق</span>';
        const inner = `<span class="tile-name">${esc(m.name)}${m.max > 0 && qty > 1 ? ` <small>× ${esc(qty)}</small>` : ''}</span><p>${esc(m.desc)}</p>${tag}`;
        return READY[m.id] ? `<a class="tile on" href="${esc(READY[m.id])}">${inner}</a>` : `<div class="tile on">${inner}</div>`;
      }
      return `<div class="tile off"><span class="tile-name">🔒 ${esc(m.name)}</span><p>${esc(m.desc)}</p>
        <a class="upgrade" href="../#builder">ترقية باقتك ←</a></div>`;
    }).join('')}</div></section>`;
  }).join('');
  show('home');
}

async function loadCafe() {
  const { data, error } = await sb.rpc('my_cafes');
  if (error) { toast(`تعذّر التحميل: ${error.message}`, true); show('login'); return; }
  cafe = (data || [])[0] || null;
  if (!cafe) { activateMode(true, staffMode || STAFF_LINK); show('activate'); return; }
  renderHome();
}

// ---------- الدخول ----------
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), btn = $('button[type=submit]', f);
  err.textContent = '';
  if (!f.email.value.trim() || !f.password.value) { err.textContent = 'اكتب الإيميل وكلمة السر.'; return; }
  busy(btn, true, 'جارِ الدخول...');
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value });
  busy(btn, false, 'دخول');
  if (error) err.textContent = 'الإيميل أو كلمة السر غير صحيحة.';
});

// ---------- التفعيل ----------
let existing = false;   // مسجّل دخول بدون مقهى: الكود (+ اسم المقهى) فقط
let staffMode = false;  // كود موظف من صاحب المقهى بدل كود اشتراك
function activateMode(isExisting, asStaff = staffMode) {
  existing = isExisting; staffMode = asStaff;
  $$('#activate .new-only').forEach((el) => el.classList.toggle('hidden', existing));
  $$('#activate .existing-only').forEach((el) => el.classList.toggle('hidden', !existing));
  $$('#activate .cafe-only').forEach((el) => el.classList.toggle('hidden', staffMode));
  $$('#actKind [data-kind]').forEach((b) => { const on = (b.dataset.kind === 'staff') === staffMode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('#actTitle').textContent = staffMode ? 'حساب موظف' : 'تفعيل اشتراكك';
  $('#codeLabel').textContent = staffMode ? 'كود الموظف' : 'كود التفعيل';
  $('#actHint').textContent = staffMode
    ? (existing ? 'أدخل كود الموظف اللي عطاك ياه صاحب المقهى.' : 'أدخل الكود اللي عطاك ياه صاحب المقهى، واعمل حسابك بإيميلك.')
    : existing
      ? 'حسابك جاهز بس ما في مقهى مفعّل عليه. أدخل كود التفعيل اللي وصلك منّا.'
      : 'أدخل الكود اللي وصلك منّا على واتساب بعد الدفع، واعمل حسابك.';
  $('.form-error', $('#activateForm')).textContent = '';
}
$('#actKind').addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (b) activateMode(existing, b.dataset.kind === 'staff');
});
$('#activateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), btn = $('button[type=submit]', f);
  const code = f.code.value.trim(), cafeName = f.cafe.value.trim(), email = f.email.value.trim(), password = f.password.value;
  err.textContent = '';
  $$('.input', f).forEach((i) => i.classList.remove('is-bad'));
  const bad = (el, msg) => { el.classList.add('is-bad'); err.textContent = msg; };
  if (code.replace(/[^0-9a-f]/gi, '').length !== 12) return bad(f.code, 'الكود من 12 حرف ورقم، متل: A1B2-C3D4-E5F6');
  if (!staffMode && cafeName.length < 2) return bad(f.cafe, 'اكتب اسم مقهاك.');
  if (!existing && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(f.email, 'اكتب بريد إلكتروني صحيح.');
  if (!existing && password.length < 8) return bad(f.password, 'كلمة السر لازم تكون 8 أحرف على الأقل.');

  busy(btn, true, 'جارِ التفعيل...');
  try {
    if (existing) {
      const { error } = staffMode
        ? await sb.rpc('staff_claim', { p_code: code })
        : await sb.rpc('claim_activation', { p_code: code, p_cafe_name: cafeName });
      if (error) { err.textContent = error.message; return; }
    } else {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/claim-activation`, {
        method: 'POST',
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(staffMode ? { kind: 'staff', code, email, password } : { code, cafe_name: cafeName, email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) { err.textContent = body.error || 'تعذّر التفعيل. جرّب بعد قليل.'; return; }
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) { err.textContent = 'تفعّل حسابك، بس تعذّر الدخول. سجّل دخول بالإيميل وكلمة السر.'; show('login'); return; }
    }
    f.reset();
    toast(staffMode ? 'تم تفعيل حسابك ✓ أهلاً فيك بالفريق' : 'تم تفعيل اشتراكك ✓ أهلاً فيك');
    if (staffMode) history.replaceState(null, '', location.pathname);
    await loadCafe();
  } catch {
    err.textContent = 'تعذّر الاتصال. تأكد من الإنترنت وجرّب مرة ثانية.';
  } finally {
    busy(btn, false, 'تفعيل');
  }
});
// الكود بيتنسّق لحاله: A1B2-C3D4-E5F6
$('#activateForm').code.addEventListener('input', (e) => {
  const raw = e.target.value.toUpperCase().replace(/[^0-9A-F]/g, '').slice(0, 12);
  e.target.value = raw.match(/.{1,4}/g)?.join('-') || '';
});

// ---------- إعدادات المقهى ----------
$('#settingsBtn').addEventListener('click', () => {
  const f = $('#cafeForm');
  f.name.value = cafe.name; f.color.value = cafe.brand_color; $('.form-error', f).textContent = '';
  $('#logoField').classList.toggle('hidden', !cafe.modules.menu);
  renderLogo();
  $('#settingsDlg').showModal();
});

// اللوغو: بيظهر بالتطبيق وبمنيو الزبائن
function renderLogo() {
  $('#logoPreview').innerHTML = cafeMarkHTML(cafe);
  $('#logoRemove').classList.toggle('hidden', !cafe.logo_url);
}
$('#logoInput').addEventListener('change', async (e) => {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  const label = $('#logoPick'), old = label.textContent;
  label.classList.add('is-busy'); label.textContent = 'جارِ الرفع...';
  try {
    const path = await uploadImage(cafe.id, file, 512);
    const { data: prev, error } = await sb.rpc('set_cafe_logo', { p_cafe: cafe.id, p_path: path });
    if (error) { await removeImages([path]); throw new Error(errText(error)); }
    await removeImages([prev]);
    cafe.logo_url = path; renderLogo(); renderHome(); toast('تم تحديث اللوغو ✓');
  } catch (err) { toast(err.message, true); }
  finally { label.classList.remove('is-busy'); label.textContent = old; }
});
$('#logoRemove').addEventListener('click', async () => {
  const { data: prev, error } = await sb.rpc('set_cafe_logo', { p_cafe: cafe.id, p_path: '' });
  if (error) { toast(errText(error), true); return; }
  await removeImages([prev]);
  cafe.logo_url = ''; renderLogo(); renderHome(); toast('انشال اللوغو');
});
$('#cafeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), name = f.name.value.trim();
  if (name.length < 2) { err.textContent = 'اكتب اسم المقهى.'; return; }
  const { error } = await sb.rpc('update_my_cafe', { p_cafe: cafe.id, p_name: name, p_color: f.color.value });
  if (error) { err.textContent = errText(error); return; }
  $('#settingsDlg').close(); toast('تم الحفظ ✓'); loadCafe();
});

// ---------- عام ----------
document.addEventListener('click', async (e) => {
  const go = e.target.closest('[data-go]');
  if (go) { if (go.dataset.go === 'activate') activateMode(false, go.dataset.staff !== undefined); show(go.dataset.go); return; }
  if (e.target.closest('[data-action="signout"]')) { await sb.auth.signOut(); cafe = null; show('login'); }
});
bindThemeButton($('#themeBtn'));
registerSW();

// المحتوى (أسماء الوحدات ورقم التواصل) من القاعدة، والافتراضي احتياط
fetchSiteContent().then((saved) => { if (saved) { content = mergeContent(DEFAULT_CONTENT, saved); if (cafe) renderHome(); } });

let checking = false;   // INITIAL_SESSION و SIGNED_IN ممكن يوصلوا سوا
sb.auth.onAuthStateChange((_event, session) => {
  setTimeout(async () => {
    if (!session) {
      if (!$('#activate').classList.contains('hidden') && !existing) return;
      // رابط الموظف من صاحب المقهى (?staff=1) بيفتح على تفعيل الموظف مباشرة
      if (STAFF_LINK) { activateMode(false, true); show('activate'); return; }
      show('login'); return;
    }
    if (checking) return;
    checking = true;
    try { await loadCafe(); } finally { checking = false; }
  }, 0);
});
