// =========================================================
// تطبيق PrimeView — الدخول، التفعيل بالكود، ولوحة المقهى
// القفل الحقيقي بقاعدة البيانات (has_module + RLS)؛ هذه الصفحة تعرض الحالة فقط.
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, fetchSiteContent, mergeContent } from '../js/config.js';
import { DEFAULT_CONTENT } from '../js/content.js';
import { captcha, CAPTCHA_FAIL, isCaptchaError } from '../js/captcha.js';
import { sb, $, $$, esc, digits, ROLE, toast, busy, errText, applyBrand, cafeMarkHTML, uploadImage, removeImages, bindThemeButton, registerSW, pickCafe, cafeSwitchHTML, bindCafeSwitch } from './core.js';
import { toolsFor } from './kit/kit.js';
import { clearCaches } from './kit/offline-kit.js';

const fmtDay = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', dateStyle: 'long' }).format(new Date(d));

// الأدوات اللي صارت جاهزة بالتطبيق (رقم الوحدة ← رابطها). بتنضاف مرحلة بمرحلة.
const READY = { branch: 'branches.html', menu: 'menu.html', orders: 'orders.html', kitchen: 'kitchen.html', accounting: 'cash.html', inventory: 'inventory.html', loyalty: 'loyalty.html', nfc: 'nfc.html' };
// وحدات هي خدمات من فريقنا مو أدوات بالتطبيق
const SERVICES = new Set(['photos', 'promo', 'custom', 'domain', 'voice', 'priority', 'site', 'stage']);

let content = mergeContent(DEFAULT_CONTENT, null);
const STAFF_LINK = new URLSearchParams(location.search).has('staff');
const FORGOT_LINK = new URLSearchParams(location.search).has('forgot');   // من صفحة الإعدادات
let cafe = null, cafes = [];

// ---------- أدوات صغيرة ----------
function show(id) { ['loading', 'login', 'forgot', 'reset', 'activate', 'home'].forEach((x) => $(`#${x}`).classList.toggle('hidden', x !== id)); }
const waLink = (text) => {
  const p = (content.contact?.phones || []).find((x) => x.whatsapp && digits(x.number));
  return p ? `https://wa.me/${digits(p.number)}?text=${encodeURIComponent(text)}` : '';
};

// ---------- الشاشة الرئيسية ----------
function renderHome() {
  applyBrand(cafe);
  $('#cafeMark').innerHTML = cafeMarkHTML(cafe);
  $('#cafeName').textContent = cafe.name;
  $('#cafeSwitch').innerHTML = cafeSwitchHTML(cafes, cafe);
  bindCafeSwitch($('#cafeSwitch'));
  $('#cafeRole').textContent = ROLE[cafe.role] || '';
  const boss = ['owner', 'manager'].includes(cafe.role);
  $('#settingsBtn').classList.toggle('hidden', !boss);
  if (cafe.member_name) $('#cafeRole').textContent = `${cafe.member_name} · ${ROLE[cafe.role] || ''}`;

  // أدواتي: الأدوات المفتوحة لدوري (الموظف بيشوف هيدي بس)
  const mine = toolsFor(cafe);
  const mineHTML = `<section class="mgroup"><h2>أدواتك</h2><div class="tiles">${mine.length ? mine.map((t) => `<a class="tile on" href="${esc(t.href)}">
      <span class="tile-name">${t.icon} ${esc(t.label)}</span></a>`).join('')
    : '<div class="tile off"><span class="tile-name">لا توجد أدوات متاحة لك حالياً</span><p>إذا كنت تحتاج إلى أداة، فأخبر صاحب المقهى.</p></div>'}</div></section>`;

  // حالة الاشتراك
  const b = $('#subBanner'), end = cafe.ends_at ? new Date(cafe.ends_at) : null;
  const daysLeft = end ? Math.ceil((end - Date.now()) / 864e5) : 0;
  const graceLeft = end ? Math.ceil((end.getTime() + cafe.grace_days * 864e5 - Date.now()) / 864e5) : 0;
  const renew = waLink(`مرحباً PrimeView، أريد تجديد اشتراك «${cafe.name}».`);
  const renewBtn = renew ? `<a class="btn btn-primary btn-sm" href="${esc(renew)}" target="_blank" rel="noopener">جدّد اشتراكك</a>` : '';
  if (cafe.state === 'active') {
    b.className = `sub-banner ${daysLeft <= 7 ? 'warn' : 'ok'}`;
    b.innerHTML = `<p>اشتراكك فعّال حتى <b>${esc(fmtDay(end))}</b>${daysLeft <= 7 ? ` · بقي ${daysLeft} ${daysLeft === 1 ? 'يوم' : 'أيام'}` : ''}.</p>${daysLeft <= 7 ? renewBtn : ''}`;
  } else if (cafe.state === 'grace') {
    b.className = 'sub-banner warn';
    b.innerHTML = `<p>انتهى اشتراكك بتاريخ <b>${esc(fmtDay(end))}</b>. تبقى أدواتك مفتوحة <b>${graceLeft} ${graceLeft === 1 ? 'يوماً' : 'أيام'}</b> أخرى، فجدّد قبل أن تُقفل.</p>${renewBtn}`;
  } else {
    b.className = 'sub-banner bad';
    b.innerHTML = `<p>انتهى اشتراكك وأُقفلت أدواتك. <b>بياناتك محفوظة</b>، جدّد ليعود كل شيء كما كان.</p>${renewBtn}`;
  }
  // الموظف: تنبيه بس إذا الاشتراك خلص، والتجديد من صاحب المقهى
  if (!boss) {
    b.classList.toggle('hidden', cafe.state === 'active');
    if (cafe.state !== 'active') b.innerHTML = `<p>${cafe.state === 'grace' ? 'انتهى اشتراك المقهى وسيُقفل قريباً.' : 'انتهى اشتراك المقهى وأُقفلت الأدوات.'} أخبر صاحب المقهى ليجدّده.</p>`;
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
        const tag = READY[m.id] ? '<span class="tag on">مفعّل</span>' : m.id === 'ai' ? '<span class="tag on">مفعّل · زر «المساعد» داخل كل أداة</span>' : SERVICES.has(m.id) ? '<span class="tag on">خدمة مفعّلة · سيتواصل معك فريقنا</span>' : '<span class="tag soon">مفعّل · قيد التجهيز في التطبيق</span>';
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
  cafes = data || [];
  cafe = pickCafe(cafes);
  if (!cafe) {
    // عامل الصالة (دخل برمز): شاشته الخاصة
    const { data: hall } = await sb.rpc('hall_me');
    if (hall) { location.replace('hall.html'); return; }
    activateMode(true, staffMode || STAFF_LINK); show('activate'); return;
  }
  renderHome();
}

// ---------- التحقق من أن المستخدم إنسان (يبدأ عند أول لمسة للنموذج) ----------
const caps = {};
for (const id of ['loginForm', 'forgotForm', 'activateForm']) {
  const f = $('#' + id);
  caps[id] = captcha($('[data-captcha]', f));
  f.addEventListener('focusin', () => caps[id].prime(), { once: true });
}

// ---------- الدخول ----------
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), btn = $('button[type=submit]', f);
  err.textContent = '';
  if (!f.email.value.trim() || !f.password.value) { err.textContent = 'اكتب البريد الإلكتروني وكلمة المرور.'; return; }
  busy(btn, true, 'جارٍ الدخول…');
  const captchaToken = await caps.loginForm.token();
  if (captchaToken === null) { busy(btn, false, 'دخول'); err.textContent = CAPTCHA_FAIL; caps.loginForm.reset(); return; }
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value, options: { captchaToken } });
  busy(btn, false, 'دخول');
  caps.loginForm.reset();
  if (error) err.textContent = isCaptchaError(error) ? CAPTCHA_FAIL : 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
});

// ---------- نسيت كلمة المرور ----------
// الرابط يعود إلى هذه الصفحة نفسها، ومعه في # رمز الاستعادة (type=recovery)
const RECOVERY = (() => {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.get('type') && !h.get('error_code')) return null;
  history.replaceState(null, '', location.pathname + location.search);   // لا يبقى الرمز في الشريط
  if (h.get('error_code')) return { error: true };
  if (h.get('type') !== 'recovery' || !h.get('access_token') || !h.get('refresh_token')) return null;
  return { access_token: h.get('access_token'), refresh_token: h.get('refresh_token') };
})();
let recovering = !!RECOVERY && !RECOVERY.error;

$('#forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), ok = $('.form-ok', f), btn = $('button[type=submit]', f);
  const email = f.email.value.trim().toLowerCase();
  err.textContent = ''; ok.classList.add('hidden');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = 'اكتب بريداً إلكترونياً صحيحاً.'; f.email.focus(); return; }
  busy(btn, true, 'جارٍ الإرسال…');
  const captchaToken = await caps.forgotForm.token();
  if (captchaToken === null) { busy(btn, false, 'إرسال رابط الاستعادة'); err.textContent = CAPTCHA_FAIL; caps.forgotForm.reset(); return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname, captchaToken });
  busy(btn, false, 'إرسال رابط الاستعادة');
  caps.forgotForm.reset();
  if (isCaptchaError(error)) { err.textContent = CAPTCHA_FAIL; return; }
  if (error && /rate|seconds|limit/i.test(error.message)) { err.textContent = 'طلبت رابطاً قبل قليل. انتظر دقيقة ثم حاول مرة أخرى.'; return; }
  if (error) { err.textContent = 'تعذّر الإرسال حالياً. حاول بعد قليل.'; return; }
  // الرسالة نفسها سواء كان البريد مسجلاً أم لا، كي لا تكشف الصفحة الحسابات الموجودة
  ok.textContent = 'إذا كان هذا البريد مسجلاً لدينا، فستصلك خلال دقائق رسالة فيها رابط الاستعادة. افتح الرابط من هذا الجهاز أو من أي جهاز آخر. تحقق من مجلد الرسائل غير المرغوب فيها أيضاً.';
  ok.classList.remove('hidden');
});

$('#resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, err = $('.form-error', f), btn = $('button[type=submit]', f);
  err.textContent = '';
  if (f.password.value.length < 8) { err.textContent = 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'; f.password.focus(); return; }
  if (f.password.value !== f.password2.value) { err.textContent = 'كلمتا المرور غير متطابقتين.'; f.password2.focus(); return; }
  busy(btn, true, 'جارٍ الحفظ…');
  const { error } = await sb.auth.updateUser({ password: f.password.value });
  busy(btn, false, 'حفظ كلمة المرور');
  if (error) {
    err.textContent = /different|same/i.test(error.message) ? 'اختر كلمة مرور مختلفة عن القديمة.'
      : /session|expired|jwt/i.test(error.message) ? 'انتهت صلاحية الرابط. اطلب رابطاً جديداً من «نسيت كلمة المرور؟».' : 'تعذّر الحفظ. حاول مرة أخرى.';
    return;
  }
  f.reset(); recovering = false;
  toast('حُفظت كلمة المرور الجديدة ✓');
  await loadCafe();
});

// ---------- التفعيل ----------
let existing = false;   // مسجّل دخول دون مقهى: الرمز (+ اسم المقهى) فقط
let staffMode = false;  // رمز موظف من صاحب المقهى بدل رمز اشتراك
function activateMode(isExisting, asStaff = staffMode) {
  existing = isExisting; staffMode = asStaff;
  $$('#activate .new-only').forEach((el) => el.classList.toggle('hidden', existing));
  $$('#activate .existing-only').forEach((el) => el.classList.toggle('hidden', !existing));
  $$('#activate .cafe-only').forEach((el) => el.classList.toggle('hidden', staffMode));
  $$('#actKind [data-kind]').forEach((b) => { const on = (b.dataset.kind === 'staff') === staffMode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('#actTitle').textContent = staffMode ? 'حساب موظف' : 'تفعيل اشتراكك';
  $('#codeLabel').textContent = staffMode ? 'رمز الموظف' : 'رمز التفعيل';
  $('#actHint').textContent = staffMode
    ? (existing ? 'أدخل رمز الموظف الذي أعطاك إياه صاحب المقهى.' : 'أدخل الرمز الذي أعطاك إياه صاحب المقهى، وأنشئ حسابك ببريدك الإلكتروني.')
    : existing
      ? 'حسابك جاهز لكن لا يوجد مقهى مفعّل عليه. أدخل رمز التفعيل الذي وصلك منا.'
      : 'أدخل الرمز الذي وصلك منا عبر واتساب بعد الدفع، وأنشئ حسابك.';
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
  if (code.replace(/[^0-9a-f]/gi, '').length !== 12) return bad(f.code, 'الرمز مكوّن من 12 حرفاً ورقماً، مثل: A1B2-C3D4-E5F6');
  if (!staffMode && cafeName.length < 2) return bad(f.cafe, 'اكتب اسم مقهاك.');
  if (!existing && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(f.email, 'اكتب بريد إلكتروني صحيح.');
  if (!existing && password.length < 8) return bad(f.password, 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.');

  busy(btn, true, 'جارٍ التفعيل…');
  try {
    if (existing) {
      const { error } = staffMode
        ? await sb.rpc('staff_claim', { p_code: code })
        : await sb.rpc('claim_activation', { p_code: code, p_cafe_name: cafeName });
      if (error) { err.textContent = error.message; return; }
    } else {
      // التحقق أولاً، كي لا يُنشأ حساب ثم يتعذّر الدخول إليه
      const captchaToken = await caps.activateForm.token();
      if (captchaToken === null) { err.textContent = CAPTCHA_FAIL; caps.activateForm.reset(); return; }
      const res = await fetch(`${SUPABASE_URL}/functions/v1/claim-activation`, {
        method: 'POST',
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(staffMode ? { kind: 'staff', code, email, password } : { code, cafe_name: cafeName, email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.ok) { err.textContent = body.error || 'تعذّر التفعيل. حاول بعد قليل.'; return; }
      const { error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken } });
      caps.activateForm.reset();
      if (error) { err.textContent = 'فُعّل حسابك، لكن تعذّر الدخول. سجّل الدخول بالبريد الإلكتروني وكلمة المرور.'; show('login'); return; }
    }
    f.reset();
    toast(staffMode ? 'تم تفعيل حسابك ✓ أهلاً بك في الفريق' : 'تم تفعيل اشتراكك ✓ أهلاً بك');
    if (staffMode) history.replaceState(null, '', location.pathname);
    await loadCafe();
  } catch {
    err.textContent = 'تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.';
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
  label.classList.add('is-busy'); label.textContent = 'جارٍ الرفع…';
  try {
    const path = await uploadImage(cafe.id, file, 512);
    const { data: prev, error } = await sb.rpc('set_cafe_logo', { p_cafe: cafe.id, p_path: path });
    if (error) { await removeImages([path]); throw new Error(errText(error)); }
    await removeImages([prev]);
    cafe.logo_url = path; renderLogo(); renderHome(); toast('تم تحديث الشعار ✓');
  } catch (err) { toast(err.message, true); }
  finally { label.classList.remove('is-busy'); label.textContent = old; }
});
$('#logoRemove').addEventListener('click', async () => {
  const { data: prev, error } = await sb.rpc('set_cafe_logo', { p_cafe: cafe.id, p_path: '' });
  if (error) { toast(errText(error), true); return; }
  await removeImages([prev]);
  cafe.logo_url = ''; renderLogo(); renderHome(); toast('حُذف الشعار');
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
  if (go) {
    if (go.dataset.go === 'activate') activateMode(false, go.dataset.staff !== undefined);
    if (go.dataset.go === 'forgot') { const f = $('#forgotForm'); f.email.value = $('#loginForm').email.value.trim(); $('.form-error', f).textContent = ''; $('.form-ok', f).classList.add('hidden'); }
    show(go.dataset.go); return;
  }
  if (e.target.closest('[data-action="signout"]')) { clearCaches(); await sb.auth.signOut(); cafe = null; show('login'); }
});
bindThemeButton($('#themeBtn'));
registerSW();

// المحتوى (أسماء الوحدات ورقم التواصل) من القاعدة، والافتراضي احتياط
fetchSiteContent().then((saved) => { if (saved) { content = mergeContent(DEFAULT_CONTENT, saved); if (cafe) renderHome(); } });

let checking = false;   // قد يصل INITIAL_SESSION وSIGNED_IN معاً
sb.auth.onAuthStateChange((_event, session) => {
  setTimeout(async () => {
    if (recovering) { if (session) show('reset'); return; }   // رابط الاستعادة: كلمة مرور جديدة أولاً
    if (!session) {
      if (!$('#forgot').classList.contains('hidden')) return;
      if (FORGOT_LINK) { show('forgot'); return; }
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

// رابط الاستعادة من البريد: نفتح جلسة مؤقتة به ثم نطلب كلمة المرور الجديدة
function linkExpired() {
  recovering = false;
  const f = $('#forgotForm');
  $('.form-error', f).textContent = 'انتهت صلاحية رابط الاستعادة أو استُخدم من قبل. اطلب رابطاً جديداً.';
  show('forgot');
}
if (RECOVERY?.error) setTimeout(linkExpired, 0);
else if (RECOVERY) {
  sb.auth.setSession(RECOVERY).then(({ error }) => { if (error) linkExpired(); else show('reset'); });
}
