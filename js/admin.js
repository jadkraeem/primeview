// =========================================================
// PrimeView — صفحة الإعدادات
// كل قسم من الموقع له نموذج تعديل. الحفظ يكتب المحتوى كاملاً في pv_content.
// الحماية الحقيقية في قاعدة البيانات (RLS): فقط من في pv_admins يقدر يحفظ.
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, MEDIA_BUCKET, mergeContent } from './config.js';
import { DEFAULT_CONTENT, withPlanModules } from './content.js';
import './icons.js';
import { captcha, CAPTCHA_FAIL, isCaptchaError } from './captcha.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

// ---------------------------------------------------------
// وصف الأقسام: كل حقل له مسار داخل المحتوى ونوع
// ---------------------------------------------------------
const F = (k, label, type = 'text', extra = {}) => ({ k, label, type, ...extra });

const SECTIONS = [
  {
    key: 'primecash', icon: '💳', title: 'برايم كاش',
    link: { href: '/primecash/', label: 'فتح برايم كاش ↗' },
    hint: 'إعدادات برنامج البيع والمحاسبة. تظهر عند العملاء فور الحفظ. نوع نشاط كل عميل يُختار من «المقاهي المشتركة».',
    fields: [
      F('tagline', 'الوصف تحت الشعار في شاشة الدخول', 'text', { wide: true }),
      F('notice', 'رسالة لكل المستخدمين', 'textarea', { wide: true, hint: 'تظهر أعلى البرنامج عند كل العملاء، مثل: «صيانة الليلة من 2 إلى 3». اتركها فارغة لإخفائها.' }),
      F(['kinds', 'cafe'], 'متاح للبيع: مقهى', 'check'),
      F(['kinds', 'restaurant'], 'متاح للبيع: مطعم', 'check'),
      F(['kinds', 'shop'], 'متاح للبيع: محل تجاري', 'check'),
      F(['kinds', 'flowers'], 'متاح للبيع: محل ورود وهدايا', 'check'),
      F(['kinds', 'warehouse'], 'متاح للبيع: مستودع', 'check'),
      F(['kinds', 'school'], 'متاح للبيع: مدرسة أو معهد', 'check'),
    ],
    lists: [{ path: ['addons'], title: 'الإضافات وأسعارها (تظهر في صفحة التسجيل حسب نوع النشاط)', label: (i) => i.name, blank: { id: '', group: 'الإضافات', name: '', desc: '', setup: 0, monthly: 0, max: 0, unit: '', kinds: [], requires: [], locked: false }, fields: [
      F('id', 'رقم الإضافة (id)', 'text', { hint: 'إنكليزي بدون مسافات. الأرقام المبرمجة: menu, orders, accounting, kitchen, loyalty, credit, preorders, suppliers, inventory, school, ai, branch' }),
      F('group', 'المجموعة'), F('name', 'اسم الإضافة'),
      F('desc', 'وصف قصير', 'textarea', { wide: true }),
      F('setup', 'سعر التجهيز', 'number'), F('monthly', 'السعر الشهري', 'number'),
      F('max', 'أقصى عدد (0 = بضغطة)', 'number'), F('unit', 'اسم الوحدة العددية', 'text', { hint: 'مثل: فرع' }),
      F('kinds', 'لأي أنواع النشاط', 'lines', { wide: true, hint: 'نوع في كل سطر: cafe, restaurant, shop, flowers, warehouse, school' }),
      F('requires', 'تحتاج إضافات', 'lines', { wide: true, hint: 'رقم الإضافة اللازمة في كل سطر' }),
      F('locked', 'أساسية (مطلوبة دائماً لهذا النوع)', 'check'),
    ] }],
  },
  {
    key: 'brand', icon: '✨', title: 'الواجهة الأولى',
    fields: [
      F('tagline', 'العنوان الكبير', 'text', { wide: true }),
      F('sub', 'الوصف تحت العنوان', 'textarea', { wide: true }),
      F('words', 'كلمات "نبني لك ..." المتبدّلة', 'lines', { hint: 'كل كلمة في سطر' }),
    ],
  },
  {
    key: 'stats', icon: '🔢', title: 'الأرقام',
    lists: [{ path: [], label: (i) => i.label, blank: { value: 0, suffix: '', label: '' }, fields: [
      F('value', 'الرقم', 'number'), F('suffix', 'بعد الرقم', 'text', { hint: 'مثل % أو +' }), F('label', 'الوصف'),
    ] }],
  },
  {
    key: 'services', icon: '🧩', title: 'الخدمات',
    lists: [{ path: [], label: (i) => i.title, blank: { icon: '⭐', title: '', text: '' }, fields: [
      F('icon', 'الأيقونة (إيموجي)'), F('title', 'اسم الخدمة'), F('text', 'الوصف', 'textarea', { wide: true }),
    ] }],
  },
  {
    key: 'work', icon: '🎬', title: 'أعمالنا',
    hint: 'ارفع فيديو قصير (mp4) أو صورة أو GIF لكل عمل. الفيديو يشتغل لوحده بدون صوت.',
    lists: [{ path: [], label: (i) => i.title, blank: { title: '', tag: '', text: '', media: '', poster: '', link: '' }, fields: [
      F('title', 'اسم العمل'), F('tag', 'التصنيف'),
      F('text', 'الوصف', 'textarea', { wide: true }),
      F('media', 'الفيديو أو الصورة', 'media', { wide: true, accept: 'video/mp4,video/webm,image/*' }),
      F('poster', 'صورة الغلاف (تظهر قبل تشغيل الفيديو)', 'media', { wide: true, accept: 'image/*' }),
      F('link', 'رابط التجربة (اختياري)', 'url', { wide: true, hint: 'اكتب demo/ لفتح النسخة التجريبية من نظام الكافيه' }),
    ] }],
  },
  {
    key: 'plans', icon: '💰', title: 'الأسعار والباقات',
    hint: 'السعر السنوي يُحسب تلقائياً = الشهري × 10 (توفير شهرين).',
    fields: [F('currency', 'رمز العملة'), F('note', 'ملاحظة تحت الباقات', 'textarea', { wide: true })],
    lists: [{ path: ['items'], title: 'الباقات', label: (i) => i.name, blank: { name: '', monthly: 0, setup: 0, featured: false, features: [] }, fields: [
      F('name', 'اسم الباقة'), F('monthly', 'السعر الشهري', 'number'), F('setup', 'سعر التجهيز (مرة واحدة)', 'number'),
      F('featured', 'باقة مميّزة (الأكثر طلباً)', 'check'),
      F('features', 'المميزات', 'lines', { wide: true, hint: 'كل ميزة في سطر' }),
      F('modules', 'وحدات الباقة (للحاسبة)', 'lines', { wide: true, hint: 'رقم الوحدة (id) في كل سطر. تُستعمل لزر «ابدأ من باقة» ولاقتراح الباقة الأوفر.' }),
    ] }],
  },
  {
    key: 'builder', icon: '🧮', title: 'صمّم باقتك (الحاسبة)',
    hint: 'كل وحدة لها سعر تجهيز وسعر شهري، والزبون يركّب باقته والمجموع يُحسب تلقائياً. السيرفر يعيد حساب السعر من هذه القيم عند وصول الطلب.',
    fields: [F('title', 'العنوان'), F('sub', 'الوصف', 'textarea', { wide: true })],
    lists: [{ path: ['modules'], title: 'الوحدات', label: (i) => i.name, blank: { id: '', group: 'وحدات', name: '', desc: '', setup: 0, monthly: 0, max: 0, unit: '', requires: [], locked: false }, fields: [
      F('id', 'رقم الوحدة (id)', 'text', { hint: 'إنكليزي بدون مسافات، ولا يتكرر' }), F('group', 'المجموعة'), F('name', 'اسم الوحدة'),
      F('desc', 'وصف قصير', 'textarea', { wide: true }),
      F('setup', 'سعر التجهيز', 'number'), F('monthly', 'السعر الشهري', 'number'),
      F('max', 'أقصى عدد (0 = وحدة بضغطة)', 'number'), F('unit', 'اسم الوحدة العددية', 'text', { hint: 'مثل: طاولة، فرع' }),
      F('requires', 'تحتاج وحدات', 'lines', { wide: true, hint: 'رقم الوحدة اللازمة في كل سطر' }),
      F('locked', 'أساسية (مفعّلة دائماً)', 'check'),
    ] }],
  },
  {
    key: 'extras', icon: '➕', title: 'الإضافات',
    lists: [{ path: [], label: (i) => i.title, blank: { title: '', price: '' }, fields: [
      F('title', 'اسم الإضافة'), F('price', 'السعر', 'text', { hint: 'رقم أو "عند الطلب"' }),
    ] }],
  },
  {
    key: 'why', icon: '🏆', title: 'ليش PrimeView',
    lists: [{ path: [], label: (i) => i.title, blank: { icon: '⭐', title: '', text: '' }, fields: [
      F('icon', 'الأيقونة (إيموجي)'), F('title', 'العنوان'), F('text', 'الوصف', 'textarea', { wide: true }),
    ] }],
  },
  {
    key: 'steps', icon: '🪜', title: 'خطوات العمل',
    lists: [{ path: [], label: (i) => i.title, blank: { title: '', text: '' }, fields: [
      F('title', 'الخطوة'), F('text', 'الوصف', 'textarea', { wide: true }),
    ] }],
  },
  {
    key: 'testimonials', icon: '💬', title: 'آراء العملاء',
    hint: 'آراء حقيقية فقط من عملاء فعليين. القسم يختفي من الموقع إذا كانت القائمة فارغة.',
    lists: [{ path: [], label: (i) => i.name, blank: { name: '', role: '', text: '' }, fields: [
      F('name', 'اسم العميل'), F('role', 'نوع النشاط'), F('text', 'رأيه', 'textarea', { wide: true }),
    ] }],
  },
  {
    key: 'contact', icon: '📞', title: 'التواصل',
    fields: [
      F('email', 'البريد الإلكتروني', 'email'),
      F(['social', 'instagram'], 'رابط Instagram', 'url'),
      F(['social', 'facebook'], 'رابط Facebook', 'url'),
      F(['social', 'tiktok'], 'رابط TikTok', 'url'),
    ],
    lists: [{ path: ['phones'], title: 'أرقام التواصل', label: (i) => i.number || i.label, blank: { label: 'واتساب', number: '', whatsapp: true }, fields: [
      F('label', 'الوصف', 'text', { hint: 'مثل: واتساب، المبيعات، الدعم' }),
      F('number', 'الرقم مع رمز الدولة', 'tel', { hint: 'مثل +963 9xx xxx xxx' }),
      F('whatsapp', 'هذا الرقم عليه واتساب', 'check'),
    ] }],
  },
];

// ---------------------------------------------------------
// الحالة
// ---------------------------------------------------------
let state = null;       // المحتوى أثناء التعديل
let savedJSON = '';     // آخر نسخة محفوظة (لمعرفة إن كان هناك تغييرات)

const toPath = (p) => (Array.isArray(p) ? p : [p]);
const getAt = (obj, path) => path.reduce((o, k) => (o == null ? o : o[k]), obj);
function setAt(obj, path, val) {
  let o = obj;
  path.slice(0, -1).forEach((k) => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
  o[path[path.length - 1]] = val;
}

// ---------------------------------------------------------
// الرسم
// ---------------------------------------------------------
function fieldHTML(f, base) {
  const path = [...base, ...toPath(f.k)];
  const p = esc(JSON.stringify(path));
  const v = getAt(state, path);
  const hint = f.hint ? `<small>${esc(f.hint)}</small>` : '';
  const cls = `field${f.wide ? ' wide' : ''}`;
  switch (f.type) {
    case 'textarea':
      return `<label class="${cls}">${esc(f.label)}<textarea class="input" data-path="${p}" data-type="text">${esc(v)}</textarea>${hint}</label>`;
    case 'lines':
      return `<label class="${cls}">${esc(f.label)}<textarea class="input" data-path="${p}" data-type="lines" rows="4">${esc((v || []).join('\n'))}</textarea>${hint}</label>`;
    case 'check':
      return `<label class="check ${f.wide ? 'wide' : ''}"><input type="checkbox" data-path="${p}" data-type="check" ${v ? 'checked' : ''}> ${esc(f.label)}</label>`;
    case 'number':
      return `<label class="${cls}">${esc(f.label)}<input class="input" type="number" min="0" step="any" inputmode="decimal" dir="ltr" data-path="${p}" data-type="number" value="${esc(v ?? 0)}">${hint}</label>`;
    case 'media': {
      const isVid = /\.(mp4|webm)(\?|$)/i.test(v || '');
      const prev = v ? (isVid ? `<video class="media-preview" src="${esc(v)}" muted loop autoplay playsinline></video>` : `<img class="media-preview" src="${esc(v)}" alt="">`) : '';
      return `<div class="${cls} media-field">${esc(f.label)}
        <div class="media-row">
          <input class="input" dir="ltr" placeholder="https://..." data-path="${p}" data-type="text" value="${esc(v)}">
          <label class="btn btn-ghost btn-sm upload">⬆ رفع ملف<input type="file" accept="${esc(f.accept)}" data-upload="${p}"></label>
        </div>${prev}${hint}</div>`;
    }
    default:
      return `<label class="${cls}">${esc(f.label)}<input class="input" type="${f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : 'text'}" ${['url', 'tel', 'email'].includes(f.type) ? 'dir="ltr"' : ''} data-path="${p}" data-type="text" value="${esc(v)}">${hint}</label>`;
  }
}

function listHTML(sec, list) {
  const lp = [sec.key, ...list.path];
  const arr = getAt(state, lp) || [];
  const lpj = esc(JSON.stringify(lp));
  return `<div class="list-block">
    ${list.title ? `<h3 class="list-title">${esc(list.title)}</h3>` : ''}
    <div class="items">${arr.map((it, i) => `
      <div class="item">
        <div class="item-head">
          <b>${esc(list.label(it) || 'عنصر جديد')}</b>
          <button class="mini" type="button" title="لأعلى" data-act="up" data-list="${lpj}" data-i="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="mini" type="button" title="لأسفل" data-act="down" data-list="${lpj}" data-i="${i}" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="mini danger" type="button" title="حذف" data-act="del" data-list="${lpj}" data-i="${i}">🗑</button>
        </div>
        <div class="fields">${list.fields.map((f) => fieldHTML(f, [...lp, i])).join('')}</div>
      </div>`).join('')}
    </div>
    <button class="add-btn" type="button" data-act="add" data-sec="${esc(sec.key)}" data-list="${lpj}">+ إضافة</button>
  </div>`;
}

function sectionHTML(sec) {
  return `<section class="panel" id="sec-${esc(sec.key)}" data-sec="${esc(sec.key)}">
    <div class="panel-head"><h2>${sec.icon} ${esc(sec.title)}</h2>${sec.link ? `<a class="btn btn-ghost btn-sm" href="${esc(sec.link.href)}" target="_blank" rel="noopener">${esc(sec.link.label)}</a>` : ''}</div>
    ${sec.hint ? `<p class="panel-hint">${esc(sec.hint)}</p>` : ''}
    ${sec.fields ? `<div class="fields">${sec.fields.map((f) => fieldHTML(f, [sec.key])).join('')}</div>` : ''}
    ${(sec.lists || []).map((l) => listHTML(sec, l)).join('')}
  </section>`;
}

// ---------------------------------------------------------
// طلبات «صمّم باقتك»: قراءة وتغيير الحالة فقط (RLS يسمح للمدير بذلك)
// ---------------------------------------------------------
const STATUS = { new: 'جديد', contacted: 'تم التواصل', won: 'تم الاتفاق', lost: 'لم يكتمل' };
let orders = [];
const fmtDate = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d));
const cur = () => state?.plans?.currency || '$';

function ordersHTML() {
  const body = !orders.length ? '<p class="muted">لم يصلك أي طلب بعد. يظهر هنا كل طلب من الحاسبة.</p>' : orders.map((o) => {
    const d = String(o.phone).replace(/[^\d]/g, '');
    return `<article class="item order ${o.status === 'new' ? 'is-new' : ''}" data-oid="${esc(o.id)}">
      <div class="item-head"><b>${esc(o.ref)} · ${o.name ? esc(o.name) : '<span class="muted">بيانات محذوفة</span>'}</b><span class="muted">${esc(fmtDate(o.created_at))}</span></div>
      <p class="order-meta">${o.kind ? `<span class="badge">برايم كاش · ${esc(KINDS[o.kind] || o.kind)}</span>` : ''}${o.business ? `<span>${esc(o.business)}</span>` : ''}${d ? `<a href="https://wa.me/${esc(d)}" target="_blank" rel="noopener" dir="ltr">${esc(o.phone)}</a>` : '<span class="muted">حُذف الاسم والرقم تلقائياً بعد مرور سنة</span>'}</p>
      <ul class="order-items">${(o.items || []).map((i) => `<li>${esc(i.name)}${i.qty > 1 ? ` × ${esc(i.qty)}` : ''}</li>`).join('')}</ul>
      <p class="order-total">تجهيز <b dir="ltr">${esc(cur())}${esc(o.setup)}</b> · شهري <b dir="ltr">${esc(cur())}${esc(o.monthly)}</b></p>
      ${o.note ? `<p class="order-note">«${esc(o.note)}»</p>` : ''}
      ${o.status !== 'lost' ? `<div class="order-actions"><button class="btn btn-primary btn-sm" type="button" data-activate="${esc(o.id)}">🔑 تفعيل وإصدار كود</button></div>` : ''}
      <div class="fields">
        <label class="field">الحالة<select class="input" data-ostatus>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field">ملاحظتك الداخلية<input class="input" maxlength="600" data-onote value="${esc(o.admin_note)}"></label>
      </div></article>`;
  }).join('');
  const fresh = orders.filter((o) => o.status === 'new').length;
  return `<div class="panel-head"><h2>📥 طلبات الحاسبة ${fresh ? `<span class="count">${fresh} جديد</span>` : ''}</h2>
    <button class="btn btn-ghost btn-sm" type="button" data-reload-orders>تحديث</button></div>
    <p class="panel-hint">كل طلب يرسله الزبون من «صمّم باقتك». السعر محسوب على السيرفر. تغيير الحالة أو الملاحظة يُحفظ فوراً.</p>${body}`;
}
async function loadOrders() {
  const { data, error } = await sb.from('pv_orders').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) { toast(`تعذّر تحميل الطلبات: ${error.message}`, true); return; }
  orders = data || [];
  const panel = $('#sec-orders'); if (panel) panel.innerHTML = ordersHTML();
  const link = $('#adminNav a[href="#sec-orders"]');
  if (link) link.dataset.count = orders.filter((o) => o.status === 'new').length || '';
}
async function saveOrder(el) {
  const card = el.closest('[data-oid]'); const id = card.dataset.oid;
  const patch = el.matches('[data-ostatus]') ? { status: el.value } : { admin_note: el.value.trim() };
  const { data, error } = await sb.from('pv_orders').update(patch).eq('id', id).select('id');
  if (error || !data?.length) { toast(error ? `لم يُحفظ: ${error.message}` : 'لم يُحفظ: لا تملك صلاحية.', true); return; }
  const o = orders.find((x) => String(x.id) === id); Object.assign(o, patch);
  if (patch.status) {
    $('#sec-orders').innerHTML = ordersHTML();   // يحدّث شارة «جديد» ولون البطاقة
    const link = $('#adminNav a[href="#sec-orders"]'); if (link) link.dataset.count = orders.filter((x) => x.status === 'new').length || '';
  }
  toast('تم الحفظ ✓');
}

// ---------------------------------------------------------
// المنصة: تفعيل الطلبات بكود، والمقاهي المشتركة (تجديد وتعديل الوحدات)
// ---------------------------------------------------------
const APP_URL = new URL('app/', location.href).href;
// أنواع النشاط في برايم كاش (نفس القائمة في القاعدة pv_0029)
const KINDS = { cafe: 'مقهى', restaurant: 'مطعم', shop: 'محل تجاري', flowers: 'محل ورود وهدايا', warehouse: 'مستودع', school: 'مدرسة أو معهد' };
const STATE = { active: ['فعّال', 'ok'], grace: ['فترة سماح', 'warn'], expired: ['مقفول', 'bad'], none: ['بدون اشتراك', 'bad'] };
let cafes = [];
const allMods = () => { const seen = new Set(); return [...(state?.builder?.modules || []), ...(state?.primecash?.addons || [])].filter((m) => m.id && !seen.has(m.id) && seen.add(m.id)); };
const modName = (id) => allMods().find((m) => m.id === id)?.name || id;
const fmtDay = (d) => (d ? new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', dateStyle: 'medium' }).format(new Date(d)) : '—');

function dialog(html) {
  let d = $('#pvDialog');
  if (!d) { d = document.createElement('dialog'); d.id = 'pvDialog'; d.className = 'pv-dialog'; document.body.append(d); }
  d.innerHTML = `<form method="dialog" class="dlg-close"><button class="mini" aria-label="إغلاق">✕</button></form>${html}`;
  if (!d.open) d.showModal();
  return d;
}

function activateDialog(order) {
  const d = dialog(`<h3>تفعيل اشتراك ${esc(order.name)}</h3>
    <p class="muted">تأكد من استلام الدفع. يفتح الرمز: ${(order.items || []).map((i) => esc(i.name)).join('، ')}</p>
    <label class="field">مدة الاشتراك<select class="input" id="actMonths">
      <option value="1">شهر</option><option value="3">3 أشهر</option><option value="6">6 أشهر</option><option value="12" selected>سنة</option></select></label>
    <div class="dlg-actions"><button class="btn btn-primary btn-sm" type="button" id="actGo">إصدار الكود</button></div>`);
  $('#actGo', d).addEventListener('click', async (e) => {
    e.target.disabled = true;
    const months = Number($('#actMonths', d).value);
    const { data, error } = await sb.rpc('pv_activate_order', { p_order: order.id, p_months: months });
    if (error) { e.target.disabled = false; toast(`لم يُفعَّل: ${error.message}`, true); return; }
    const phone = String(order.phone).replace(/[^\d]/g, '');
    const msg = `أهلاً ${order.name} 👋\nتم تفعيل اشتراكك في برايم فيو ✅\n\n1) افتح التطبيق: ${APP_URL}\n2) اضغط «لديّ رمز تفعيل»\n3) أدخل الرمز: ${data.code}\n\nالرمز صالح 30 يوماً ولمرة واحدة.`;
    d.innerHTML = `<form method="dialog" class="dlg-close"><button class="mini" aria-label="إغلاق">✕</button></form>
      <h3>رمز التفعيل جاهز ✓</h3>
      <p class="muted">انسخه الآن: يظهر مرة واحدة فقط، وتحفظ القاعدة نسخة مشفّرة منه. إذا ضاع ففعّل الطلب من جديد، ويبطل الرمز القديم.</p>
      <p class="act-code" dir="ltr">${esc(data.code)}</p>
      <div class="dlg-actions">
        <button class="btn btn-ghost btn-sm" type="button" id="actCopy">نسخ الكود</button>
        <a class="btn btn-primary btn-sm" href="https://wa.me/${esc(phone)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">إرسال للزبون على واتساب</a>
      </div>`;
    $('#actCopy', d).addEventListener('click', () => navigator.clipboard?.writeText(data.code).then(() => toast('انتسخ الكود ✓')));
    loadOrders();
  });
}

function cafesHTML() {
  const body = !cafes.length ? '<p class="muted">لا توجد مقاهٍ مشتركة بعد. فعّل طلباً من «طلبات الحاسبة» وأرسل الرمز إلى الزبون.</p>' : cafes.map((c) => {
    const [label, tone] = STATE[c.state] || STATE.none;
    return `<article class="item cafe" data-cafe="${esc(c.id)}">
      <div class="item-head"><b>${esc(c.name)}</b><span class="state ${tone}">${label}</span></div>
      ${c.parent_id ? '' : `<label class="field kind-pick">نوع النشاط في برايم كاش<select class="input" data-kind>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${(c.kind || 'cafe') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`}
      <p class="order-meta"><span dir="ltr">${esc(c.owner || '')}</span>${c.order_ref ? `<span>${esc(c.order_ref)}</span>` : ''}<span>ينتهي: <b>${esc(fmtDay(c.ends_at))}</b></span></p>
      <ul class="order-items">${Object.entries(c.modules || {}).map(([id, q]) => `<li>${esc(modName(id))}${q > 1 ? ` × ${esc(q)}` : ''}</li>`).join('')}</ul>
      <div class="order-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-renew="1">+ شهر</button>
        <button class="btn btn-ghost btn-sm" type="button" data-renew="12">+ سنة</button>
        <button class="btn btn-ghost btn-sm" type="button" data-mods>تعديل الوحدات</button>
      </div></article>`;
  }).join('');
  return `<div class="panel-head"><h2>☕ المقاهي المشتركة</h2><button class="btn btn-ghost btn-sm" type="button" data-reload-cafes>تحديث</button></div>
    <p class="panel-hint">يضيف التجديد المدة من تاريخ الانتهاء (أو من اليوم إذا كان منتهياً). بعد الانتهاء توجد 7 أيام سماح، ثم تُقفل أدوات المقهى وتبقى بياناته محفوظة.</p>${body}`;
}
async function loadCafes() {
  const { data, error } = await sb.rpc('pv_list_cafes');
  if (error) { toast(`تعذّر تحميل المقاهي: ${error.message}`, true); return; }
  cafes = data || [];
  const panel = $('#sec-cafes'); if (panel) panel.innerHTML = cafesHTML();
}
/** نوع النشاط: يُحفظ فوراً (للنشاط وفروعه) */
async function saveKind(sel) {
  const id = sel.closest('[data-cafe]').dataset.cafe;
  const c = cafes.find((x) => x.id === id);
  sel.disabled = true;
  const { error } = await sb.rpc('pv_set_cafe_kind', { p_cafe: id, p_kind: sel.value });
  sel.disabled = false;
  if (error) { toast(`تعذّر الحفظ: ${error.message}`, true); sel.value = c?.kind || 'cafe'; return; }
  if (c) c.kind = sel.value;
  toast(`صار نوع «${c?.name || ''}»: ${KINDS[sel.value]} ✓`);
}
async function renewCafe(id, months) {
  const c = cafes.find((x) => x.id === id);
  if (!confirm(`تجديد «${c.name}» ${months === 12 ? 'سنة' : 'شهر'}؟ تأكد إنك استلمت الدفع.`)) return;
  const { error } = await sb.rpc('pv_renew_cafe', { p_cafe: id, p_months: months });
  if (error) { toast(`لم يُجدَّد: ${error.message}`, true); return; }
  toast('تم التجديد ✓'); loadCafes();
}
function modulesDialog(id) {
  const c = cafes.find((x) => x.id === id);
  const d = dialog(`<h3>وحدات «${esc(c.name)}»</h3><p class="muted">للترقية أو التخفيض. يظهر التغيير لدى المقهى فوراً.</p>
    <div class="mod-pick">${allMods().map((m) => `<label class="check"><input type="checkbox" value="${esc(m.id)}" ${c.modules?.[m.id] ? 'checked' : ''}> ${esc(m.name)}
      ${m.max > 0 ? `<input class="input qty" type="number" min="1" max="${esc(m.max)}" value="${esc(c.modules?.[m.id] || 1)}" aria-label="العدد">` : ''}</label>`).join('')}</div>
    <div class="dlg-actions"><button class="btn btn-primary btn-sm" type="button" id="modsGo">حفظ الوحدات</button></div>`);
  $('#modsGo', d).addEventListener('click', async () => {
    const mods = {};
    $$('.mod-pick label', d).forEach((l) => { const cb = $('input[type=checkbox]', l); if (cb.checked) mods[cb.value] = Math.max(1, Number($('.qty', l)?.value || 1)); });
    const { error } = await sb.rpc('pv_set_cafe_modules', { p_cafe: id, p_modules: mods });
    if (error) { toast(`لم يُحفظ: ${error.message}`, true); return; }
    d.close(); toast('تم تعديل الوحدات ✓'); loadCafes();
  });
}

function renderAll() {
  $('#adminNav').innerHTML = `<a href="#sec-orders">📥 طلبات الحاسبة</a><a href="#sec-cafes">☕ المقاهي المشتركة</a>` + SECTIONS.map((s) => `<a href="#sec-${esc(s.key)}">${s.icon} ${esc(s.title)}</a>`).join('');
  $('#editor').innerHTML = `<section class="panel" id="sec-orders" data-sec="orders">${ordersHTML()}</section><section class="panel" id="sec-cafes" data-sec="cafes">${cafesHTML()}</section>` + SECTIONS.map(sectionHTML).join('');
  watchNav();
  loadOrders();
  loadCafes();
}

function rerenderSection(key) {
  const sec = SECTIONS.find((s) => s.key === key);
  const old = $(`#sec-${key}`);
  const tmp = document.createElement('div');
  tmp.innerHTML = sectionHTML(sec);
  const fresh = tmp.firstElementChild;
  fresh.style.animation = 'none';
  old.replaceWith(fresh);
}

function watchNav() {
  const links = $$('#adminNav a');
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) links.forEach((a) => a.classList.toggle('is-active', a.getAttribute('href') === `#${e.target.id}`));
    });
  }, { rootMargin: '-30% 0px -60% 0px' });
  $$('.panel').forEach((p) => io.observe(p));
}

// ---------------------------------------------------------
// التعديل
// ---------------------------------------------------------
function markDirty() {
  const dirty = JSON.stringify(state) !== savedJSON;
  $('#saveBtn').disabled = !dirty;
  const s = $('#saveState');
  s.textContent = dirty ? 'تغييرات غير محفوظة' : 'كل شيء محفوظ ✓';
  s.classList.toggle('dirty', dirty);
}

function onInput(e) {
  const el = e.target.closest('[data-path]');
  if (!el) return;
  const path = JSON.parse(el.dataset.path);
  let v;
  switch (el.dataset.type) {
    case 'number': v = el.value === '' ? 0 : Math.max(0, Number(el.value)); break;
    case 'check': v = el.checked; break;
    case 'lines': v = el.value.split('\n').map((x) => x.trim()).filter(Boolean); break;
    default: v = el.value;
  }
  setAt(state, path, v);
  markDirty();
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const lp = JSON.parse(b.dataset.list);
  const key = lp[0];
  const arr = getAt(state, lp) || [];
  const i = Number(b.dataset.i);
  if (b.dataset.act === 'add') {
    const sec = SECTIONS.find((s) => s.key === key);
    const list = sec.lists.find((l) => JSON.stringify([key, ...l.path]) === JSON.stringify(lp));
    arr.push(structuredClone(list.blank));
    setAt(state, lp, arr);
  } else if (b.dataset.act === 'del') {
    if (!confirm('حذف هذا العنصر؟ (لن يُحذف من الموقع قبل الضغط على "حفظ التغييرات")')) return;
    arr.splice(i, 1);
  } else if (b.dataset.act === 'up' && i > 0) {
    [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
  } else if (b.dataset.act === 'down' && i < arr.length - 1) {
    [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
  }
  rerenderSection(key);
  markDirty();
}

async function onUpload(e) {
  const input = e.target.closest('[data-upload]');
  if (!input || !input.files?.length) return;
  const file = input.files[0];
  if (file.size > 50 * 1024 * 1024) { toast('الملف أكبر من 50 ميغا. صغّره وجرّب مرة ثانية.', true); return; }
  const path = JSON.parse(input.dataset.upload);
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = `${path[0]}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const wrap = input.closest('.media-field');
  wrap.insertAdjacentHTML('beforeend', '<div class="progress-line"><span></span></div>');
  const { error } = await sb.storage.from(MEDIA_BUCKET).upload(name, file, { cacheControl: '31536000', contentType: file.type });
  wrap.querySelector('.progress-line')?.remove();
  if (error) { toast(`فشل الرفع: ${error.message}`, true); return; }
  const { data } = sb.storage.from(MEDIA_BUCKET).getPublicUrl(name);
  setAt(state, path, data.publicUrl);
  rerenderSection(path[0]);
  markDirty();
  toast('تم رفع الملف. اضغط "حفظ التغييرات" ليظهر على الموقع.');
}

function validate() {
  const bad = [];
  const isLink = (u) => !u || /^https:\/\//.test(u);
  (state.work || []).forEach((w, i) => {
    ['media', 'poster', 'link'].forEach((k) => { if (!isLink(w[k]) && !/^(assets|demo)\//.test(w[k])) bad.push(`أعمالنا ${i + 1}: الرابط يجب أن يبدأ بـ https://`); });
  });
  Object.entries(state.contact?.social || {}).forEach(([k, u]) => { if (!isLink(u)) bad.push(`رابط ${k} يجب أن يبدأ بـ https://`); });
  (state.contact?.phones || []).forEach((p, i) => { if (p.number && String(p.number).replace(/\D/g, '').length < 7) bad.push(`الرقم ${i + 1} قصير جداً`); });
  const mods = state.builder?.modules || [], ids = mods.map((m) => m.id);
  mods.forEach((m, i) => {
    if (!/^[a-z][a-z0-9_]*$/.test(m.id || '')) bad.push(`الحاسبة، وحدة ${i + 1}: رقم الوحدة (id) إنكليزي بدون مسافات`);
    else if (ids.indexOf(m.id) !== i) bad.push(`الحاسبة: رقم الوحدة "${m.id}" مكرر`);
    (m.requires || []).forEach((r) => { if (!ids.includes(r)) bad.push(`الحاسبة: "${m.id}" تحتاج وحدة غير موجودة "${r}"`); });
  });
  return bad;
}

async function save() {
  const bad = validate();
  if (bad.length) { toast(bad[0], true); return; }
  const btn = $('#saveBtn');
  btn.disabled = true;
  btn.textContent = 'جارِ الحفظ...';
  const { data, error } = await sb.from('pv_content').update({ data: state }).eq('id', 1).select('updated_at');
  btn.textContent = 'حفظ التغييرات';
  if (error || !data?.length) {
    toast(error ? `لم يُحفظ: ${error.message}` : 'لم يُحفظ: لا تملك صلاحية.', true);
    markDirty();
    return;
  }
  savedJSON = JSON.stringify(state);
  markDirty();
  toast('تم الحفظ ✓ التغييرات ظاهرة على الموقع الآن.');
}

function toast(msg, isErr = false) {
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstElementChild.remove();
  const t = document.createElement('div');
  t.className = `toast${isErr ? ' err' : ''}`;
  t.textContent = msg;
  box.append(t);
  setTimeout(() => t.remove(), isErr ? 6000 : 3500);
}

// ---------------------------------------------------------
// الدخول والتحقق من الصلاحية
// ---------------------------------------------------------
function show(id) {
  ['login', 'mfa', 'denied', 'app'].forEach((x) => $(`#${x}`).classList.toggle('hidden', x !== id));
}

let started = false;
let checking = false;   // يمنع التشغيل مرتين عند وصول INITIAL_SESSION و SIGNED_IN معاً

async function onSession(session) {
  if (!session) { if (started) location.reload(); else show('login'); return; }
  if (started || checking) return;
  checking = true;
  try {
    const { data: admin, error } = await sb.from('pv_admins').select('user_id').eq('user_id', session.user.id).maybeSingle();
    if (error || !admin) { show('denied'); return; }
    // صلاحيات المدير في القاعدة تعمل فقط بعد رمز التحقق (aal2)
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== 'aal2') { await mfaGate(); return; }
    const { data: row, error: e2 } = await sb.from('pv_content').select('data').eq('id', 1).maybeSingle();
    if (e2) { toast(`تعذّر تحميل المحتوى: ${e2.message}`, true); return; }
    state = withPlanModules(mergeContent(DEFAULT_CONTENT, row?.data));
    savedJSON = JSON.stringify(withPlanModules(mergeContent(DEFAULT_CONTENT, row?.data)));
    started = true;
    show('app');
    renderAll();
    markDirty();
  } finally {
    checking = false;
  }
}

// ---------------------------------------------------------
// التحقق بخطوتين: ربط التطبيق أول مرة، ثم رمز عند كل دخول
// ---------------------------------------------------------
let mfaFactor = null;
let mfaOpen = false;   // الشاشة ظاهرة: لا نعيد الربط عند تحديث الجلسة (الرجوع من تطبيق Passwords يحدّثها)
async function mfaGate() {
  if (mfaOpen) return;
  mfaOpen = true;
  const f = $('#mfaForm');
  f.querySelector('.form-error').textContent = '';
  f.code.value = '';
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) { mfaOpen = false; show('mfa'); f.querySelector('.form-error').textContent = 'تعذّر تحميل التحقق. حدّث الصفحة.'; return; }
  const ready = (data.totp || []).find((x) => x.status === 'verified');
  if (ready) {
    mfaFactor = ready.id;
    $('#mfaTitle').textContent = 'رمز التحقق';
    $('#mfaSetup').classList.add('hidden');
    $('#mfaHint').classList.remove('hidden');
  } else {
    // محاولة ربط سابقة لم تكتمل: تُلغى ونبدأ من جديد
    for (const x of (data.all || []).filter((x) => x.factor_type === 'totp' && x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: x.id });
    const { data: en, error: e2 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'PrimeView admin', issuer: 'PrimeView' });
    if (e2) { mfaOpen = false; show('mfa'); f.querySelector('.form-error').textContent = 'تعذّر بدء الربط. حدّث الصفحة وحاول مجدداً.'; return; }
    mfaFactor = en.id;
    $('#mfaTitle').textContent = 'تفعيل التحقق بخطوتين';
    $('#mfaQr').src = en.totp.qr_code;
    $('#mfaLink').href = en.totp.uri;
    $('#mfaSecret').textContent = en.totp.secret;
    $('#mfaSetup').classList.remove('hidden');
    $('#mfaHint').classList.add('hidden');
  }
  show('mfa');
  f.code.focus();
}

$('#mfaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget, err = f.querySelector('.form-error'), btn = f.querySelector('[type=submit]');
  const code = f.code.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  if (code.length !== 6) { err.textContent = 'الرمز 6 أرقام.'; return; }
  err.textContent = ''; btn.disabled = true;
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaFactor, code });
  btn.disabled = false;
  if (error) { err.textContent = 'الرمز غير صحيح أو انتهت صلاحيته. اكتب الرمز الجديد من التطبيق.'; f.code.select(); return; }
  // الجلسة صارت aal2: نكمل الدخول (onAuthStateChange قد يصل أيضاً، والحارس يمنع التكرار)
  const { data: { session } } = await sb.auth.getSession();
  onSession(session);
});

// التحقق من أن المستخدم إنسان (Cloudflare Turnstile)، يبدأ عند أول لمسة للنموذج
const loginCap = captcha($('#loginForm [data-captcha]'));
$('#loginForm').addEventListener('focusin', () => loginCap.prime(), { once: true });
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const err = f.querySelector('.form-error');
  err.textContent = '';
  const btn = f.querySelector('button');
  btn.disabled = true;
  const captchaToken = await loginCap.token();
  if (captchaToken === null) { btn.disabled = false; err.textContent = CAPTCHA_FAIL; loginCap.reset(); return; }
  const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value, options: { captchaToken } });
  btn.disabled = false;
  loginCap.reset();
  if (error) err.textContent = isCaptchaError(error) ? CAPTCHA_FAIL : 'البريد أو كلمة السر غير صحيحة.';
});

document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-action="signout"]')) {
    if (JSON.stringify(state) !== savedJSON && state && !confirm('عندك تغييرات غير محفوظة. تخرج بدون حفظ؟')) return;
    savedJSON = JSON.stringify(state);
    await sb.auth.signOut();
    location.reload();
  }
});
$('#editor').addEventListener('input', onInput);
$('#editor').addEventListener('change', (e) => { if (e.target.matches('[data-upload]')) onUpload(e); else onInput(e); });
$('#editor').addEventListener('click', (e) => {
  const t = e.target;
  if (t.closest('[data-reload-orders]')) return loadOrders();
  if (t.closest('[data-reload-cafes]')) return loadCafes();
  const act = t.closest('[data-activate]'); if (act) return activateDialog(orders.find((o) => String(o.id) === act.dataset.activate));
  const rn = t.closest('[data-renew]'); if (rn) return renewCafe(rn.closest('[data-cafe]').dataset.cafe, Number(rn.dataset.renew));
  const md = t.closest('[data-mods]'); if (md) return modulesDialog(md.closest('[data-cafe]').dataset.cafe);
  onClick(e);
});
$('#editor').addEventListener('change', (e) => { if (e.target.matches('[data-ostatus], [data-onote]')) saveOrder(e.target); });
$('#editor').addEventListener('change', (e) => { if (e.target.matches('[data-kind]')) saveKind(e.target); });
$('#saveBtn').addEventListener('click', save);
$('#themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
});
addEventListener('beforeunload', (e) => {
  if (state && JSON.stringify(state) !== savedJSON) { e.preventDefault(); e.returnValue = ''; }
});

sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => onSession(session), 0); });
