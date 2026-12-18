// =========================================================
// منيو الزبون (رابط الـ QR): /m/?c=<رابط المقهى>[&t=<رقم الطاولة>][&card=<رمز بطاقة الولاء>]
// بتصميم منيو ديلي دوز، بلون المقهى (درجات من brand-palette).
// بيقرأ من دالة public_menu بس (ما في وصول للجداول)، وبيتحدّث لحاله
// لما صاحب المقهى يعدّل (إشارة على قناة 'menu:<رقم المقهى>').
// الطلب (إذا وحدة الطلبات مفعّلة): سلة + فاتورة ديلي دوز، والسعر بينحسب بالسيرفر
// (public_place_order). بعد الإرسال الزبون بيتابع حالة طلبه لحظياً ('order:<رمز الطلب>').
// بطاقة الولاء: رابط البطاقة بيحفظها على الجوال، فبتطلع «بطاقتي» فوق، وكل طلب من هالجوال بينربط فيها (والختم مع الدفع).
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';
import { menuVars } from '../js/brand-palette.js?v=2';
import { ic } from '../js/icons.js?v=5';
import { ART, artSvg, catCode, CAT_EN } from '../js/item-art.js?v=4';
import { tapeApply, tapeWords } from '../js/tape-style.js';
import { watchErrors } from '../js/report-errors.js';

// كلمات كل نوع نشاط في صفحته العامة (المقهى والمطعم منيو بطاولات، والمتجر ومحل الورد صفحة منتجات للاستلام).
// المستودع والمدرسة بلا صفحة عامة. القيمة الأولى لأي نوع غير معروف: المقهى.
const KT = {
  cafe: { en: 'CAFE & MORE', upd: 'محدّث', label: 'MENU', noun: 'المنيو', item: 'صنف', sec: 'قسم', secs: 'أقسام', dine: true, take: 'طلب سفري', takeShort: 'سفري', takeVerb: 'سفرياً', done: 'تم تسليم طلبك. بالهناء والعافية' },
  restaurant: { en: 'RESTAURANT', upd: 'محدّث', label: 'MENU', noun: 'المنيو', item: 'صنف', sec: 'قسم', secs: 'أقسام', dine: true, take: 'طلب سفري', takeShort: 'سفري', takeVerb: 'سفرياً', done: 'تم تسليم طلبك. بالهناء والعافية' },
  shop: { en: 'SHOP', upd: 'محدّثة', label: 'PRODUCTS', noun: 'المنتجات', item: 'منتج', sec: 'فئة', secs: 'فئات', dine: false, take: 'طلب للاستلام', takeShort: 'استلام', takeVerb: 'للاستلام', done: 'تم تسليم طلبك. شكراً لتسوّقك معنا' },
  pharmacy: { en: 'PHARMACY', upd: 'محدّثة', label: 'PRODUCTS', noun: 'المنتجات', item: 'منتج', sec: 'فئة', secs: 'فئات', dine: false, take: 'طلب للاستلام', takeShort: 'استلام', takeVerb: 'للاستلام', done: 'تم تسليم طلبك. نتمنى لك الصحة والعافية' },
  library: { en: 'BOOKSHOP', upd: 'محدّثة', label: 'BOOKS', noun: 'الكتب والقرطاسية', item: 'منتج', sec: 'فئة', secs: 'فئات', dine: false, take: 'طلب للاستلام', takeShort: 'استلام', takeVerb: 'للاستلام', done: 'تم تسليم طلبك. نتمنى لك قراءة ممتعة' },
  flowers: { en: 'FLOWERS & GIFTS', upd: 'محدّث', label: 'GALLERY', noun: 'المعرض', item: 'منتج', sec: 'فئة', secs: 'فئات', dine: false, take: 'طلب للاستلام', takeShort: 'استلام', takeVerb: 'للاستلام', done: 'تم تسليم طلبك. نتمنى لك مناسبة سعيدة' },
};
// مسار الطلب وبطاقة الولاء: لكل نشاط كلماته ورمز ختمه (المقهى فنجان، المطعم شوكة، المتجر بطاقة سعر، محل الورد وردة)
const KF = {
  cafe: { notePh: 'ملاحظة: سكر زيادة، دون ثلج…', pick: 'يصلك الطلب إلى موقعك', pickCounter: 'استلمه من الكاونتر', lead: '', hand: 'أهلاً وسهلاً', steps: ['وصل', 'قيد التحضير', 'جاهز'], staff: 'الكاشير', glyph: 'bean', card: 'بطاقة الولاء', one: 'ختم', many: 'أختام', rule: 'كل طلب مدفوع = ختم',
    m: { new: 'وصل طلبك، بانتظار استلام المطبخ له', preparing: 'طلبك قيد التحضير', readyTable: 'طلبك جاهز وفي طريقه إلى طاولتك', ready: 'طلبك جاهز وفي طريقه إلى موقعك', readyCounter: 'طلبك جاهز! استلمه من الكاونتر برقم الطلب' } },
  restaurant: { notePh: 'ملاحظة: بدون بصل، حار، نصف استواء…', pick: 'يصلك الطلب إلى موقعك', pickCounter: 'استلمه من الكاونتر', lead: 'اختر أطباقك، فيصل طلبك إلى المطبخ فوراً ويُقدَّم لك على الطاولة.', hand: 'تفضّلوا', steps: ['وصل', 'قيد الطهي', 'جاهز'], staff: 'الكاشير', glyph: 'fork', card: 'بطاقة الولاء', one: 'ختم', many: 'أختام', rule: 'كل طلب مدفوع = ختم',
    m: { new: 'وصل طلبك، بانتظار استلام المطبخ له', preparing: 'طلبك قيد الطهي الآن', readyTable: 'طلبك جاهز وفي طريقه إلى طاولتك', ready: 'طلبك جاهز وفي طريقه إلى موقعك', readyCounter: 'طلبك جاهز! استلمه من الكاونتر برقم الطلب' } },
  shop: { notePh: 'ملاحظة: المقاس، اللون، أي تفصيل تريده…', pick: 'استلمه من المحل', lead: '', hand: 'أهلاً بك', steps: ['وصل', 'قيد التجهيز', 'جاهز للاستلام'], staff: 'الموظف', glyph: 'tag', card: 'بطاقة المشتريات', one: 'ختم', many: 'أختام', rule: 'كل عملية شراء = ختم',
    m: { new: 'وصل طلبك، بانتظار تأكيد المحل', preparing: 'نجهّز طلبك الآن', readyTable: 'طلبك جاهز', ready: 'طلبك جاهز للاستلام. اذكر رقم الطلب عند الوصول' } },
  flowers: { notePh: 'ملاحظة: نص البطاقة، لون الشريط، موعد التسليم…', pick: 'نتواصل معك لتأكيد موعد الاستلام أو التوصيل', lead: '', hand: 'بكل حب', steps: ['وصل', 'قيد التنسيق', 'جاهز'], staff: 'الموظف', glyph: 'flower', card: 'بطاقة الورد', one: 'وردة', many: 'ورود', rule: 'كل طلب مدفوع = وردة تُضاف إلى بطاقتك',
    m: { new: 'وصل طلبك، بانتظار تأكيد المحل', preparing: 'نُنسّق طلبك بعناية الآن', readyTable: 'طلبك جاهز', ready: 'طلبك جاهز! تفضّل باستلامه، أو سنتواصل معك للتوصيل' } },
};
// الصيدلية والمكتبة: مسار المتجر نفسه بكلماتهما
KF.pharmacy = { ...KF.shop, notePh: 'ملاحظة: اسم الدواء كما في الوصفة، العيار، أو الكمية…', pick: 'استلمه من الصيدلية', hand: 'صحتك تهمّنا', staff: 'الصيدلاني', glyph: 'pill',
  m: { new: 'وصل طلبك، بانتظار تأكيد الصيدلية', preparing: 'نجهّز طلبك الآن', readyTable: 'طلبك جاهز', ready: 'طلبك جاهز للاستلام. اذكر رقم الطلب عند الوصول' } };
KF.library = { ...KF.shop, notePh: 'ملاحظة: الطبعة، اسم المؤلف، أو قائمة المدرسة…', pick: 'استلمه من المكتبة', hand: 'أهلاً بالقرّاء', glyph: 'book',
  m: { new: 'وصل طلبك، بانتظار تأكيد المكتبة', preparing: 'نجهّز طلبك الآن', readyTable: 'طلبك جاهز', ready: 'طلبك جاهز للاستلام. اذكر رقم الطلب عند الوصول' } };
const KFx = () => KF[KIND] || KF.cafe;
// رسوم خطية 24×24 (Lucide) للأختام
const GLYPH = {
  pill: "<path d='m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z'/><path d='m8.5 8.5 7 7'/>",
  book: "<path d='M12 7v14'/><path d='M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'/>",
  bean: "<path d='M10 2v2'/><path d='M14 2v2'/><path d='M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1'/><path d='M6 2v2'/>",
  fork: "<path d='M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2'/><path d='M7 2v20'/><path d='M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7'/>",
  tag: "<path d='M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z'/><circle cx='7.5' cy='7.5' r='.5' fill='currentColor'/>",
  flower: "<circle cx='12' cy='12' r='3'/><path d='M12 16.5A4.5 4.5 0 1 1 7.5 12 4.5 4.5 0 1 1 12 7.5a4.5 4.5 0 1 1 4.5 4.5 4.5 4.5 0 1 1-4.5 4.5'/><path d='M12 7.5V9'/><path d='M7.5 12H9'/><path d='M16.5 12H15'/><path d='M12 16.5V15'/><path d='m8 8 1.88 1.88'/><path d='M14.12 9.88 16 8'/><path d='m8 16 1.88-1.88'/><path d='M14.12 14.12 16 16'/>",
  gift: "<rect x='3' y='8' width='18' height='4' rx='1'/><path d='M12 8v13'/><path d='M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7'/><path d='M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5'/>",
};
const glyph = (name, cls = 'gl') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${GLYPH[name] || GLYPH.tag}</svg>`;
let KIND = 'cafe';
const K = () => KT[KIND] || KT.cafe;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const fmtNum = (n) => new Intl.NumberFormat('en-US').format(n);
// عملة العرض: الليرة دائماً، أو الدولار إن اختاره المالك (يُحوَّل من سعر الصرف). الطلب والدفع بالليرة
let CUR = 'ل.س', RATE = 0;
const pm = (n) => (RATE ? new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round(n / RATE * 100) / 100) : fmtNum(n));
const setMoney = (m) => { RATE = m && m.currency === 'USD' && Number(m.rate) > 0 ? Number(m.rate) : 0; CUR = RATE ? '$' : 'ل.س'; };
const priceHTML = (n) => `${pm(n)}<small>${CUR}</small>`;
const img = (path) => (path ? `${SUPABASE_URL}/storage/v1/object/public/cafe-media/${path.split('/').map(encodeURIComponent).join('/')}` : '');
const params = new URLSearchParams(location.search);
const slug = (params.get('c') || '').trim().toLowerCase();
const tableParam = /^\d{1,3}$/.test(params.get('t') || '') ? Number(params.get('t')) : null;
const hasAr = (s) => /[؀-ۿ]/.test(s);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const icon = (name) => `<svg viewBox="0 0 64 64" aria-hidden="true">${ART[name]}</svg>`;
const CART_KEY = `pv-cart-${slug}`, TRACK_KEY = `pv-track-${slug}`, CONTACT_KEY = 'pv-contact', CARD_KEY = `pv-card-${slug}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let data = null, client = null, menuCh = null, loadedAt = 0;
let cart = [];                 // [{ id, name, price, qty, note }]
let mode = null;               // 'table' | 'takeaway' | null (عرض فقط)
let tableName = '', tableStopped = false, wifiBlocked = false;   // wifiBlocked: القفل مفعّل والجوال خارج شبكة المقهى   // اسم الطاولة من إعدادات المقهى، والطاولة الموقوفة لا تطلب
let sheetView = null;          // 'item' | 'order' | 'track'
let errMsg = '', sending = false, lastFocus = null;
// المنيو العام في المقهى والمطعم: «سفري» (مع موقع اختياري) أو «من الكاونتر» (بلا موقع)
let pick = 'takeaway', loc = null, locNote = '', locBusy = false;
const orderKind = () => (mode === 'takeaway' && K().dine ? pick : mode);
let loyal = null;              // بطاقة الولاء المحفوظة على هذا الجوال (من public_loyalty_card)
// أي خطأ عند الزبون يصل إلى لوحة الإدارة، مع معرّف المحل فقط
watchErrors('menu', () => data?.cafe?.id);

// ---------- الاتصال ----------
// مهلة 15 ثانية: مع اتصال بطيء تظهر رسالة واضحة بدل انتظار بلا نهاية
async function rpc(fn, body) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 15000);
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
  } finally { clearTimeout(timer); }
  const out = await res.json().catch(() => null);
  if (!res.ok) {
    const m = out?.message || '';
    throw new Error(hasAr(m) ? m : 'تعذّر الإكمال. تأكد من الإنترنت وحاول مرة أخرى، أو اطلب من الموظف.');
  }
  return out;
}
const live = () => (client ||= window.supabase?.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }));

// «لـ» مع كلمة معرّفة تصير «لل»: للكاشير، للمحل
const lam = (w) => (w.startsWith('ال') ? `لل${w.slice(2)}` : `لـ${w}`);
// عدد الأشخاص بصيغة عربية صحيحة
const people = (n) => (n === 1 ? 'شخص واحد' : n === 2 ? 'شخصان' : n <= 10 ? `${fmtNum(n)} أشخاص` : `${fmtNum(n)} شخصاً`);
function stateMsg(ico, title, text, retry = false) {
  $('#state').innerHTML = `${ico ? `<span class="msg-ico" aria-hidden="true">${ico}</span>` : ''}<h1>${esc(title)}</h1>${text ? `<p>${esc(text)}</p>` : ''}${retry ? '<button type="button" class="btn btn-gold" data-retry>إعادة المحاولة</button>' : ''}`;
  const rb = $('#state [data-retry]');
  if (rb) rb.addEventListener('click', () => { $('#state').innerHTML = '<span class="spin" aria-hidden="true"></span><p>جارٍ التحميل…</p>'; load(); });
  $('#state').classList.remove('hidden'); $('#page').classList.add('hidden');
}
function applyColors(hex) {
  const root = document.documentElement.style;
  Object.entries(menuVars(hex)).forEach(([k, v]) => root.setProperty(k, v));
  requestAnimationFrame(() => { $('#themeColor').content = getComputedStyle(document.body).getPropertyValue('--bar').trim() || getComputedStyle(document.documentElement).getPropertyValue('--dark').trim(); });
}
// اللوغو بشكل ديلي دوز: الاسم بخط اللوغو + سطر صغير تحته
function logoHTML(cafe, withImg) {
  return `${withImg && cafe.logo ? `<img class="logo-img" src="${esc(img(cafe.logo))}" alt="">` : ''}<span class="txt">${esc(cafe.name)}<small>${esc(K().en)}</small></span>`;
}
const artIcon = (catName, itemName, cls) => `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">${artSvg(catCode(catName), itemName, KIND)}</svg>`;
const allItems = () => (data ? data.categories.flatMap((c) => c.items.map((it) => ({ ...it, cat: c.name }))) : []);
const findItem = (id) => allItems().find((x) => String(x.id) === String(id));

// ---------- العرض ----------
/** كل مقهى تطبيق مستقل باسمه عند التثبيت (بلا رقم طاولة: الطاولة من رمز QR فقط) */
function appIdentity(name) {
  if ($('link[rel="manifest"]')) return;
  const l = document.createElement('link'), m = document.createElement('meta');
  l.rel = 'manifest'; l.href = `${SUPABASE_URL}/functions/v1/menu-manifest?c=${encodeURIComponent(slug)}`;
  m.name = 'apple-mobile-web-app-title'; m.content = name;
  document.head.append(m, l);
}
function render() {
  const cafe = data.cafe, ord = data.ordering || { on: false };
  KIND = KT[cafe.kind] ? cafe.kind : 'cafe';
  { const pl = document.querySelector('a.legal-link[href*="privacy.html"]'); if (pl) pl.href = `../privacy.html?k=${KIND}#customers`; }
  document.body.dataset.kind = KIND;
  // الصيدلية والمكتبة ترثان تصميم المتجر النظيف، مع لمسات خاصة بكل منهما في menu.css
  if (['shop', 'pharmacy', 'library'].includes(KIND)) document.body.dataset.retail = ''; else delete document.body.dataset.retail;
  const kt = K();
  document.title = `${cafe.name} | ${kt.noun}`;
  $('.hero .label').textContent = kt.label;
  $('.hand').textContent = KFx().hand;
  $('.hero .btn-gold').innerHTML = `تصفّح ${esc(kt.noun)} ${ic('arrow-down-left')}`;
  $('#search').placeholder = `ابحث في ${kt.noun}…`; $('#search').setAttribute('aria-label', `ابحث في ${kt.noun}`);
  $('.tabs').setAttribute('aria-label', `أقسام ${kt.noun}`);
  $('footer .hours').textContent = `${kt.noun} ${kt.upd} لحظة بلحظة`;
  appIdentity(cafe.name);
  applyColors(cafe.color);
  // طريقة الطلب: رقم الطاولة من الكود، وإلا سفري (إذا مسموح)، وإلا عرض بس
  const tInfo = (ord.table_list || []).find((t) => t.no === tableParam);
  tableName = tInfo?.label || '';
  tableStopped = !!(ord.on && tableParam && tableParam <= ord.tables && tInfo && tInfo.active === false);
  wifiBlocked = !!(ord.on && data.wifi?.locked && !data.wifi.ok);
  mode = !ord.on || tableStopped || wifiBlocked ? null : tableParam && tableParam <= ord.tables ? 'table' : ord.takeaway ? 'takeaway' : null;
  document.body.classList.toggle('can-order', !!mode);
  // سعر السفري والكاونتر: بلا رقم طاولة يُعرض سعرهما الخاص إن وُجد (الخادم يحسب السعر نفسه عند الطلب)
  const tablePrice = !!tableParam && mode !== 'takeaway';
  for (const c of data.categories || []) for (const it of c.items || []) {
    if (it._p === undefined) { it._p = it.price; it._w = it.was; }
    const useOut = !tablePrice && it.out != null;
    it.price = useOut ? it.out : it._p;
    it.was = useOut ? it.was_out : it._w;
  }
  reconcileCart();   // أسعار السلة من السعر المختار أعلاه

  $('#navLogo').innerHTML = logoHTML(cafe, true);
  $('#footLogo').innerHTML = logoHTML(cafe, false);
  if (cafe.logo) $('#favicon').href = img(cafe.logo);
  const words = cafe.name.trim().split(/\s+/), h1 = $('#cafeName');
  h1.classList.toggle('ar', hasAr(cafe.name));
  h1.innerHTML = words.length > 1 ? `${esc(words.slice(0, -1).join(' '))}<br><span>${esc(words.at(-1))}</span>` : esc(cafe.name);
  $('#lead').textContent = wifiBlocked ? `${data.wifi.message} يمكنك تصفّح ${kt.noun} الآن.`
    : tableStopped ? `هذه الطاولة موقوفة حالياً عن الطلب. تصفّح ${kt.noun}، وللطلب اسأل الموظف.`
    : mode === 'table' ? 'اختر ما تريد، فيصل طلبك إلى المطبخ فوراً ويُقدَّم لك على الطاولة.'
    : mode === 'takeaway' ? `اختر من ${kt.noun} واطلب ${kt.takeVerb}، وتابع طلبك لحظة بلحظة.` : `تصفّح ${kt.noun}، والأسعار محدّثة دائماً.`;
  $('#where').innerHTML = mode === 'table' ? `${ic('utensils')} ${esc(tableTxt())}` : mode === 'takeaway' ? `${ic('shopping-bag')} ${kt.take}` : '';
  paintNav();

  const cats = data.categories.filter((c) => c.items.length);
  const nItems = cats.reduce((n, c) => n + c.items.length, 0);
  $('#infobar').innerHTML = `<div>${fmtNum(cats.length)} ${cats.length === 1 ? kt.sec : kt.secs}<br>في ${kt.noun}</div>
    <div>${fmtNum(nItems)} ${kt.item}<br>محدّث لحظياً</div><div>${mode ? 'اطلب من جوالك<br>وتابع طلبك' : 'لأي طلب<br>اسأل الموظف'}</div>`;
  // الشريط: العروض والفعاليات، وإلا أسماء الأقسام
  const tape = tapeWords(data.tape, [...cats.map((c) => c.name), `${kt.noun} ${kt.upd} لحظة بلحظة`]);
  const run = Array.from({ length: Math.max(2, Math.ceil(12 / tape.length)) }, () => tape).flat();
  $('#tape').innerHTML = [...run, ...run].map((t) => `<span>${esc(t)}</span>`).join('');
  paintTape();
  document.fonts?.ready.then(paintTape);

  if (!cats.length) {
    $('#tabs').innerHTML = ''; $('#searchWrap').classList.add('hidden');
    $('#menu').innerHTML = `<p class="state">${esc(kt.noun)} قيد التجهيز، عُد بعد قليل.</p>`;
    return;
  }
  $('#searchWrap').classList.remove('hidden');
  $('#tabs').innerHTML = `${cats.map((c, i) => `<a href="#c${c.id}" data-cat="${c.id}"${i === 0 ? ' aria-current="true"' : ''}>${esc(c.name)}</a>`).join('')}<i class="bar" id="tabBar"></i>`;
  let idx = 0;
  $('#menu').innerHTML = cats.map((c, ci) => `<section class="cat" id="c${c.id}" data-sec="${c.id}">
      <div class="cat-head"><div><span class="label">${String(ci + 1).padStart(2, '0')} — ${fmtNum(c.items.length)} ${kt.item}</span><h2>${esc(c.name)}</h2></div>
        ${KIND === 'flowers' ? `<span class="orn" aria-hidden="true">${glyph('flower', 'gl')}</span>` : ''}
        <span class="en">${esc(kt.dine ? (CAT_EN[catCode(c.name)] || kt.label) : kt.label)}</span></div>
      <div class="items">${c.items.map((it) => `<article class="item${it.available ? '' : ' off'}" data-item="${it.id}" tabindex="0" aria-label="${esc(it.name)}" data-search="${esc(`${it.name} ${it.en || ''} ${it.description || ''}`.toLowerCase())}">
        <span class="top"><span class="idx">${String(++idx).padStart(3, '0')}</span>${it.available ? (it.was ? '<span class="tag deal">عرض</span>' : '') : `<span class="tag">${esc(offText(it))}</span>`}</span>
        ${it.image ? `<span class="ph"><img src="${esc(img(it.image))}" alt="" loading="lazy" decoding="async"></span>` : KIND === 'cafe' ? artIcon(c.name, it.name, 'ic') : `<span class="ph art">${artIcon(c.name, it.name, 'ic')}</span>`}
        <h3>${esc(it.name)}${it.en ? `<span class="en-name" dir="ltr" lang="en">${esc(it.en)}</span>` : ''}</h3>
        ${it.description ? `<p class="sub">${esc(it.description)}</p>` : ''}
        <div class="foot"><span class="price">${priceHTML(it.price)}${wasHTML(it)}</span><span data-ctl="${it.id}">${ctl(it)}</span></div>
      </article>`).join('')}</div>
    </section>`).join('');
  applySearch();
  spy();
}

// لون الشريط الافتراضي = لون هوية النشاط. المتغير --green يُحسب بصيغة hsl()، والشريط يحتاج #rrggbb،
// فنحوّله عبر لوحة رسم صغيرة (المتصفح يعيد اللون بصيغة سداسية)
function cssHex(color) {
  try { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#064e3b'; x.fillStyle = color; return /^#[0-9a-f]{6}$/i.test(x.fillStyle) ? x.fillStyle : null; } catch { return null; }
}
function paintTape() {
  const base = cssHex(getComputedStyle(document.documentElement).getPropertyValue('--green').trim()) || '#064e3b';
  tapeApply($('.tape'), $('#tape'), data?.tape_style, base);
}
// حالة الصنف غير المتوفر: «نفد» أو «قريباً» أو ما كتبه المقهى
const offText = (it) => it.label || 'نفد';
const wasHTML = (it) => (it.was ? ` <s class="was">${pm(it.was)}</s>` : '');

// زر الإضافة أو عدّاد الكمية على بطاقة الصنف
function ctl(it) {
  if (!mode) return '';
  if (!it.available) return `<button type="button" class="add off-btn" disabled aria-label="${esc(offText(it))}">${offText(it).length <= 8 ? esc(offText(it)) : 'غير متاح'}</button>`;
  const q = cart.find((l) => l.id === it.id)?.qty || 0;
  if (!q) return `<button type="button" class="add" data-add="${it.id}" aria-label="أضف ${esc(it.name)}">${icon('plus')}</button>`;
  return `<span class="qty"><button type="button" data-add="${it.id}" aria-label="زد ${esc(it.name)}">${icon('plus')}</button><output>${fmtNum(q)}</output><button type="button" data-dec="${it.id}" aria-label="أنقص ${esc(it.name)}">${icon('minus')}</button></span>`;
}

function paintNav() {
  const s = totals(), t = tracked();
  const intro = !loyal && data?.loyalty ? `<button class="chip" type="button" data-open-card aria-label="${esc(KFx().card)}: اجمع ${fmtNum(data.loyalty.needed)} ${KFx().many}">${glyph(KFx().glyph, 'gl chip-gl')}<span class="n">0/${fmtNum(data.loyalty.needed)}</span></button>` : '';
  $('#navActs').innerHTML = `${intro}${loyal ? `<button class="chip${loyal.ready ? ' ready' : ''}" type="button" data-open-card aria-label="بطاقتي: ${fmtNum(loyal.stamps)} من ${fmtNum(loyal.needed)} ${KFx().many}">${glyph(loyal.ready ? 'gift' : KFx().glyph, 'gl chip-gl')}<span class="n">${fmtNum(Math.min(loyal.stamps, loyal.needed))}/${fmtNum(loyal.needed)}</span></button>` : ''}
    ${t ? `<button class="chip track-chip" type="button" data-open-track>طلبك #${fmtNum(t.no)}</button>` : ''}
    ${mode ? `<button class="chip" type="button" data-open-order aria-label="عرض الطلب">طلبي<span class="n">${fmtNum(s.n)}</span></button>` : ''}`;
  $('#cartN').textContent = fmtNum(s.n);
  $('#cartT').textContent = `${pm(s.t)} ${CUR}`;
  $('#cartbar').classList.toggle('on', !!mode && s.n > 0 && sheetView !== 'order');
  document.body.classList.toggle('bar-on', $('#cartbar').classList.contains('on'));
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
// الانتقال للقسم عند الضغط على التبويب: حساب صريح للإزاحة (لا نعتمد على قفزة الرابط التي تتعثر في بعض الهواتف)
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('#tabs a[data-cat]');
  if (!a) return;
  e.preventDefault();
  const t = document.getElementById(`c${a.dataset.cat}`);
  if (!t) return;
  const tabs = $('.tabs'), top = t.getBoundingClientRect().top + window.scrollY - (64 + (tabs ? tabs.offsetHeight : 50)) + 6;
  window.scrollTo({ top: Math.max(0, top), behavior: reduced() ? 'auto' : 'smooth' });
});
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

// ---------- السلة ----------
const totals = () => cart.reduce((a, l) => ({ n: a.n + l.qty, t: a.t + l.qty * l.price }), { n: 0, t: 0 });
function saveCart() { try { sessionStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* تجاهل */ } }
function loadCart() { try { cart = JSON.parse(sessionStorage.getItem(CART_KEY) || '[]'); } catch { cart = []; } }
// بعد أي تحديث للمنيو: الأسعار من آخر نسخة، والصنف يلي نفد أو انحذف بينشال
function reconcileCart() {
  const before = cart.length;
  cart = cart.filter((l) => { const it = findItem(l.id); if (!it || !it.available) return false; l.price = it.price; l.name = it.name; return true; });
  if (cart.length < before) toast(`نفد ${K().item} من طلبك، فحذفناه`);
  saveCart();
}
function add(id) {
  const it = findItem(id);
  if (!mode || !it || !it.available) return;
  const l = cart.find((x) => x.id === it.id);
  if (l) l.qty = Math.min(50, l.qty + 1); else cart.push({ id: it.id, name: it.name, price: it.price, qty: 1, note: '' });
  sync(); toast(`أُضيف ${it.name}`);
}
function dec(id) {
  const l = cart.find((x) => String(x.id) === String(id)); if (!l) return;
  l.qty--; if (!l.qty) cart.splice(cart.indexOf(l), 1);
  sync();
}
function sync() {
  saveCart();
  $$('[data-ctl]').forEach((box) => { const it = findItem(box.dataset.ctl); if (it) box.innerHTML = ctl(it); });
  paintNav();
  if (sheetView === 'order') drawOrder();
}

// ---------- الفاتورة (تفاصيل الصنف / الطلب / متابعة الطلب) ----------
function printIn(pr) {
  if (!pr) return;
  if (reduced()) { pr.style.setProperty('--p', 1); return; }
  const t0 = performance.now();
  pr.style.setProperty('--p', 0);
  (function step(t) { const k = Math.min(1, (t - t0) / 900); pr.style.setProperty('--p', (1 - (1 - k) ** 3).toFixed(3)); if (k < 1) requestAnimationFrame(step); })(t0);
}
function openSheet(view, html, animate = true) {
  if (!sheetView) lastFocus = document.activeElement;
  sheetView = view;
  paintSheet(html);
  document.body.classList.add('open-order'); document.body.style.overflow = 'hidden';
  paintNav();
  if (animate) printIn($('#sheet .rc-printer'));
  setTimeout(() => $('#sheet .close')?.focus({ preventScroll: true }), 60);
}
function paintSheet(inner) {
  const focusId = document.activeElement?.id;
  $('#sheet').innerHTML = `<button type="button" class="close" data-close aria-label="إغلاق">${ic('x')}</button>
    <div class="rc-printer" style="--p:1"><div class="rc-slot"><article class="rc">${inner}
      <div class="rc-barcode" aria-hidden="true"></div><p class="rc-foot">شكراً لزيارتك · ${esc(data.cafe.name)}</p></article></div></div>`;
  if (focusId && document.getElementById(focusId)) document.getElementById(focusId).focus({ preventScroll: true });
}
function closeSheet() {
  if (!sheetView) return;
  sheetView = null; stopTrackPoll();
  document.body.classList.remove('open-order'); document.body.style.overflow = '';
  paintNav();
  lastFocus?.focus?.({ preventScroll: true });
}
const rcHead = (sub) => `<div class="rc-head"><span class="logo">${logoHTML(data.cafe, false)}</span>${sub ? `<span>${esc(sub)}</span>` : ''}</div>`;
const now = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Damascus' });
const tableTxt = () => `طاولة ${tableName || fmtNum(tableParam)}`;   // اسم الطاولة (A1) أو رقمها
const placeLabel = () => (mode === 'table' ? tableTxt() : orderKind() === 'counter' ? 'من الكاونتر' : K().takeShort);

function openItem(id) {
  const it = findItem(id);
  if (!it) return;
  openSheet('item', `${rcHead(it.cat)}
    ${it.image ? `<img class="rc-img" src="${esc(img(it.image))}" alt="">` : artIcon(it.cat, it.name, 'rc-art')}
    <h2>${esc(it.name)}${it.en ? `<span class="en-name" dir="ltr" lang="en">${esc(it.en)}</span>` : ''}</h2>
    ${it.description ? `<p class="rc-desc">${esc(it.description)}</p>` : ''}
    <div class="rc-sep"></div>
    <div class="rc-row"><span>السعر</span>${it.available ? (it.was ? '<span class="tag deal">عرض</span>' : '') : `<span class="tag">${esc(it.label || 'نفد حالياً')}</span>`}</div>
    <div class="rc-big">${pm(it.price)} <small style="font-size:16px">${CUR}</small>${it.was ? ` <s class="was" style="font-size:18px;opacity:.5">${pm(it.was)}</s>` : ''}</div>
    ${mode && it.available ? `<button type="button" class="rc-btn" data-add-close="${it.id}"><span>أضف إلى الطلب</span><span>＋</span></button>` : ''}`);
}

function drawOrder(animate = false) {
  const s = totals();
  const lines = cart.length ? cart.map((l) => `<div class="line">
      <div class="rc-row"><b>${esc(l.name)}</b><span>${pm(l.qty * l.price)}</span></div>
      <div class="ctl"><span>${pm(l.price)} × ${fmtNum(l.qty)}</span>
        <span class="qty"><button type="button" data-add="${l.id}" aria-label="زد ${esc(l.name)}">${icon('plus')}</button><output>${fmtNum(l.qty)}</output><button type="button" data-dec="${l.id}" aria-label="أنقص ${esc(l.name)}">${icon('minus')}</button></span></div>
      <input type="text" id="note-${l.id}" data-note="${l.id}" maxlength="200" placeholder="${esc(KFx().notePh)}" value="${esc(l.note)}" aria-label="ملاحظة على ${esc(l.name)}">
    </div>`).join('') : `<p style="text-align:center;opacity:.6;margin:6px 0">الطلب فارغ. اختر من ${K().noun}.</p>`;
  let contact = '';
  if (mode === 'takeaway' && cart.length) {
    let c = {}; try { c = JSON.parse(localStorage.getItem(CONTACT_KEY) || '{}'); } catch { /* تجاهل */ }
    const nm = $('#tw-name')?.value ?? c.name ?? '', ph = $('#tw-phone')?.value ?? c.phone ?? '';
    const ok = orderKind();
    const choose = K().dine ? `<div class="pick-seg" role="radiogroup" aria-label="طريقة الاستلام">
        <button type="button" role="radio" aria-checked="${ok === 'takeaway'}" class="${ok === 'takeaway' ? 'on' : ''}" data-pick="takeaway">${ic('shopping-bag')} سفري</button>
        <button type="button" role="radio" aria-checked="${ok === 'counter'}" class="${ok === 'counter' ? 'on' : ''}" data-pick="counter">${ic('store')} من الكاونتر</button></div>` : '';
    const where = ok === 'takeaway' ? `<div class="loc-box">
        <button type="button" class="loc-btn${loc ? ' on' : ''}" data-loc ${locBusy ? 'disabled' : ''}>${ic(loc ? 'check' : 'send')} ${locBusy ? 'جارٍ تحديد موقعك…' : loc ? 'أُرفق موقعك (اضغط لإزالته)' : 'أرسل موقعي (اختياري)'}</button>
        <input type="text" id="tw-loc-note" maxlength="200" placeholder="ملاحظة للعنوان: الحي، أقرب علامة… (اختياري)" value="${esc($('#tw-loc-note')?.value ?? locNote)}" aria-label="ملاحظة للعنوان">
        <small>الموقع اختياري، ويساعد ${esc(K().dine ? 'المكان' : 'المحل')} على إيصال طلبك إليك. لا يُستعمل لغير هذا الطلب.</small></div>` : '';
    contact = `<div class="tw-contact"><b>${K().dine && ok === 'takeaway' ? 'لإيصال طلبك' : 'لاستلام طلبك'}</b>${choose}
      <input type="text" id="tw-name" maxlength="40" autocomplete="name" placeholder="اسمك" value="${esc(nm)}" aria-label="اسمك">
      <input type="tel" id="tw-phone" maxlength="14" inputmode="numeric" autocomplete="tel" dir="ltr" placeholder="09xxxxxxxx" value="${esc(ph)}" aria-label="رقم الجوال">${where}</div>`;
  }
  const html = `${rcHead()}
    <div class="rc-row" style="margin-top:10px"><span>طلب جديد</span><span dir="ltr">${now()}</span></div>
    <div class="rc-row"><span>${esc(placeLabel())}</span><span>${mode === 'table' ? 'يُقدَّم لك على الطاولة' : orderKind() === 'counter' ? (KFx().pickCounter || KFx().pick) : KFx().pick}</span></div>
    <div class="rc-sep"></div>${lines}<div class="rc-sep"></div>
    <div class="rc-row"><b>المجموع</b><span>${CUR}</span></div>
    <div class="totalbox"><div class="rc-big">${pm(s.t)}</div></div>${RATE ? `<p class="track-msg">تُدفع قيمة الطلب بالليرة السورية: ${fmtNum(s.t)} ل.س.</p>` : ''}
    <div class="rc-sep"></div>${contact}
    ${errMsg ? `<p class="err" role="alert">${esc(errMsg)}</p>` : ''}
    <button type="button" class="rc-btn" id="sendBtn" data-send ${!cart.length || sending ? 'disabled' : ''}><span>${sending ? 'جارٍ إرسال الطلب…' : 'أرسل الطلب'}</span><span>${ic('arrow-up-left')}</span></button>`;
  if (sheetView === 'order') paintSheet(html); else openSheet('order', html, animate);
}

// ---------- مواعيد الدوام وحجز الطلب خارج الدوام ----------
let sched = null;
const hmLocal = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Damascus', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
function paintSched() {
  let bar = $('#schedBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'schedBar'; bar.className = 'sched-bar'; bar.setAttribute('role', 'status'); $('#nav').after(bar); }
  if (sched && sched.enabled && !sched.open) {
    bar.className = 'sched-bar off';
    bar.innerHTML = `${ic('clock')}<span>${esc(sched.message)}. يمكنك إرسال طلبك الآن وتحديد موعد الحجز.</span>`;
  } else if (sched && sched.enabled && sched.today) {
    bar.className = 'sched-bar on';
    bar.innerHTML = `${ic('clock')}<span>مفتوح اليوم من ${esc(sched.today.open)} إلى ${esc(sched.today.close)}</span>`;
  } else { bar.className = 'sched-bar hidden'; bar.innerHTML = ''; }
  // زر «احجز طاولة» للمقهى والمطعم عند تفعيل الحجز
  let rb = $('#resBtn');
  if (sched?.reserve && K().dine) {
    if (!rb) { rb = document.createElement('button'); rb.type = 'button'; rb.id = 'resBtn'; rb.className = 'btn btn-line res-btn'; rb.dataset.reserve = ''; $('.hero .row')?.append(rb); }
    rb.innerHTML = `${ic('clock')} احجز طاولة`;
  } else if (rb) rb.remove();
}
// ---------- دفتر المواعيد: الأوقات المحجوزة «متحجرة» والمتاحة قابلة للضغط ----------
const DAMASCUS = 'Asia/Damascus';
const dKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: DAMASCUS, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const dLabel = (d, i) => i === 0 ? 'اليوم' : i === 1 ? 'غداً' : new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: DAMASCUS, weekday: 'short', day: 'numeric' }).format(d);
const tLabel = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: DAMASCUS, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
const hLabel = (ms) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: DAMASCUS, hour: 'numeric', hour12: true }).format(new Date(ms));
let bk = { day: null, data: null, sel: null, err: '', mode: 'order' };
let pendingBook = null;
const ms = (x) => new Date(x).getTime();
// حالة بداية موعد t (بالملّي ثانية): free أو سبب القفل
function slotState(t) {
  const d = bk.data, end = t + Math.max(d.prep, 1) * 60000;
  if (t < Date.now() - 120000) return 'past';
  if (!d.hours.some((h) => ms(h.from) <= t && end <= ms(h.to))) return 'closed';
  if (d.blocks.some((x) => ms(x.from) < end && ms(x.to) > t)) return 'shop';
  const n = d.orders.filter((x) => ms(x.from) < end && ms(x.to) > t).length;
  if (n >= d.capacity) return 'taken';
  return 'free';
}
const WHY = { past: 'هذا الوقت مضى', closed: 'خارج ساعات الدوام أو لا يكفي وقت التجهيز قبل الإغلاق', shop: 'محجوز من المحل', taken: 'محجوز بطلب آخر' };
async function loadBookDay(key) {
  bk.day = key; bk.sel = null; bk.err = '';
  try { bk.data = await rpc(bk.mode === 'reserve' ? 'public_table_day' : 'public_day_book', { p_slug: slug, p_day: key }); if (!bk.data) bk.err = 'الحجز غير متاح حالياً'; } catch (e) { bk.data = null; bk.err = e.message; }
  paintBook();
}
function paintBook() {
  const o = pendingBook; const R = bk.mode === 'reserve'; if (!o && !R) return;
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 86400e3));
  const d = bk.data;
  let grid = '';
  if (d) {
    const ds = ms(d.day_start), de = ms(d.day_end);
    let from = ds, to = de;
    const hh = d.hours.filter((h) => ms(h.to) > ds && ms(h.from) < de);
    if (hh.length) { from = Math.max(ds, Math.floor(Math.min(...hh.map((h) => ms(h.from))) / 3600e3) * 3600e3); to = Math.min(de, Math.ceil(Math.max(...hh.map((h) => ms(h.to))) / 3600e3) * 3600e3); }
    // الساعة تبدأ على حدود ساعة دمشق
    const rows = [];
    for (let h = from; h < to; h += 3600e3) {
      if (h + 3600e3 <= Date.now()) continue;
      const cells = [0, 15, 30, 45].map((m) => {
        const t = h + m * 60000, st = t < to ? slotState(t) : 'closed', on = bk.sel === t;
        return st === 'free'
          ? `<button type="button" class="bk-cell free${on ? ' on' : ''}" data-bk="${t}" aria-pressed="${on}">${tLabel(t)}</button>`
          : `<span class="bk-cell locked" title="${esc(WHY[st])}" aria-label="${tLabel(t)} ${esc(WHY[st])}">${ic('lock')}<i>${tLabel(t)}</i></span>`;
      }).join('');
      rows.push(`<div class="bk-row"><b>${hLabel(h)}</b><div class="bk-cells">${cells}</div></div>`);
    }
    grid = rows.join('');
  }
  const sel = bk.sel;
  const html = `${rcHead()}
    ${R ? `<div class="rc-row" style="margin-top:10px"><span>حجز طاولة</span><span>${d ? `المدة ${fmtNum(d.prep)} دقيقة` : ''}</span></div>
    <div class="rc-sep"></div>
    <div class="tw-contact"><input type="text" id="rs-name" maxlength="60" placeholder="الاسم" autocomplete="name" value="${esc(bk.name || '')}">
      <input type="tel" id="rs-phone" maxlength="14" placeholder="رقم الجوال 09xxxxxxxx" inputmode="tel" dir="ltr" value="${esc(bk.phone || '')}"></div>
    <div class="rs-party"><span>عدد الأشخاص</span><button type="button" class="qb" data-rs-party="-1" aria-label="أقل">${ic('minus')}</button><b class="num">${fmtNum(bk.party || 2)}</b><button type="button" class="qb" data-rs-party="1" aria-label="أكثر">${ic('plus')}</button></div>
    <p class="track-msg">اختر الموعد من الدفتر. الأوقات المتحجرة لا توجد فيها طاولة شاغرة.</p>`
    : `<div class="rc-row" style="margin-top:10px"><span>طلب #${fmtNum(o.no)}</span><span>تم الاستلام</span></div>
    <div class="rc-sep"></div>
    <p class="track-msg">${esc(sched?.enabled && !sched.open ? `${sched.message}. ` : '')}اختر موعد استلام طلبك من الدفتر. الأوقات المتحجرة محجوزة.</p>`}
    <div class="bk-days" role="tablist">${days.map((x, i) => { const k = dKey(x); return `<button type="button" role="tab" class="bk-day${k === bk.day ? ' on' : ''}" data-bk-day="${k}" aria-selected="${k === bk.day}">${esc(dLabel(x, i))}</button>`; }).join('')}</div>
    <div class="bk-legend"><span><i class="bk-dot free"></i> متاح</span><span><i class="bk-dot locked"></i> محجوز</span>${d && !R ? `<span>التجهيز: ${fmtNum(d.prep)} دقيقة</span>` : ''}</div>
    <div class="bk-grid">${d ? grid : `<p class="track-msg bad">${esc(bk.err || 'جارٍ تحميل الدفتر…')}</p>`}</div>
    ${d ? `<label class="book-field"><span>أو اكتب الوقت بالدقيقة</span><input type="time" id="bk-exact" step="60" value="${sel ? tLabel(sel) : ''}"></label>` : ''}
    <p class="track-msg${sel ? '' : ' bad'}" id="bk-err" ${sel || bk.err ? '' : 'hidden'}>${esc(bk.err || (sel ? `موعدك: ${tLabel(sel)}${d ? ` — حتى ${tLabel(sel + d.prep * 60000)}${R ? '' : ' للتجهيز'}` : ''}` : ''))}</p>
    <button type="button" class="rc-btn" ${R ? 'data-rs-ok' : 'data-book'} ${sel ? '' : 'disabled'}><span>${R ? 'تأكيد حجز الطاولة' : 'تأكيد الموعد'}</span><span>${ic('check')}</span></button>
    ${R ? '' : '<button type="button" class="rc-btn ghost" data-book-skip><span>لاحقاً</span><span></span></button>'}`;
  if (sheetView === 'book') paintSheet(html); else openSheet('book', html, true);
}
function keepRs() { const n = $('#rs-name'), ph = $('#rs-phone'); if (n) bk.name = n.value; if (ph) bk.phone = ph.value; }
function showReserve() {
  pendingBook = null;
  let c = {}; try { c = JSON.parse(localStorage.getItem(CONTACT_KEY) || '{}'); } catch { /* تجاهل */ }
  bk = { day: null, data: null, sel: null, err: '', mode: 'reserve', party: 2, name: c.name || '', phone: c.phone || '' };
  paintBook();
  loadBookDay(dKey(new Date()));
}
async function confirmReserve() {
  keepRs();
  const name = (bk.name || '').trim(), phone = (bk.phone || '').replace(/[^\d٠-٩]/g, '').replace(/[٠-٩]/g, (x) => '٠١٢٣٤٥٦٧٨٩'.indexOf(x));
  if (name.length < 2) { bk.err = 'اكتب اسمك.'; paintBook(); return; }
  if (!/^09\d{8}$/.test(phone)) { bk.err = 'يجب أن يبدأ رقم الجوال بـ09 ويتكون من ١٠ أرقام.'; paintBook(); return; }
  try {
    const r = await rpc('public_table_reserve', { p_slug: slug, p_name: name, p_phone: phone, p_party: bk.party || 2, p_at: new Date(bk.sel).toISOString() });
    try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ name, phone })); } catch { /* تجاهل */ }
    const when = new Intl.DateTimeFormat('ar-SY-u-nu-latn', { dateStyle: 'full', timeStyle: 'short', timeZone: DAMASCUS }).format(new Date(r.starts_at));
    paintSheet(`${rcHead()}<div class="rc-sep"></div><p class="track-msg">وصل طلب حجزك (${people(r.party)})، ${esc(when)}. سيتواصل معك ${esc(KFx().staff)} لتأكيده.</p>
      ${resContact()}
      <button type="button" class="rc-btn" data-close><span>حسناً</span><span>${ic('check')}</span></button>`);
  } catch (e) { bk.err = e.message; bk.sel = null; await loadBookDay(bk.day); }
}
// رقم الإدارة لتثبيت الحجز (إن أضافه صاحب النشاط): اتصال مباشر أو واتساب
function resContact() {
  const raw = String(sched?.reserve_phone || '').replace(/[^\d+]/g, '');
  if (!/^\+?\d{7,15}$/.test(raw)) return '';
  const wa = raw.replace(/^\+/, '').replace(/^00/, '').replace(/^0/, '963');
  const msg = encodeURIComponent(`مرحباً، أرسلت طلب حجز طاولة من صفحة ${data?.cafe?.name || ''} وأريد تثبيته.`);
  return `<p style="text-align:center;opacity:.8;margin-top:10px">لتثبيت الحجز تواصل مع الإدارة</p>
      <div class="pick-seg"><a class="loc-btn" href="tel:${esc(raw)}">${ic('phone')} اتصال</a><a class="loc-btn" href="https://wa.me/${esc(wa)}?text=${msg}" target="_blank" rel="noopener">${ic('message-circle')} واتساب</a></div>`;
}
function showBook(o) {
  pendingBook = o; bk = { day: null, data: null, sel: null, err: '', mode: 'order' };
  paintBook();
  loadBookDay(dKey(new Date()));
}
function pickExact(v) {
  const m = /^(\d{2}):(\d{2})$/.exec(v || ''); if (!m || !bk.data) return;
  const t = ms(bk.data.day_start) + (Number(m[1]) * 60 + Number(m[2])) * 60000;
  const st = slotState(t);
  if (st === 'free') { bk.sel = t; bk.err = ''; } else { bk.sel = null; bk.err = `${tLabel(t)}: ${WHY[st]}`; }
  paintBook();
}
async function confirmBook() {
  if (!bk.sel || !pendingBook) return;
  try {
    await rpc('public_order_book', { p_token: pendingBook.token, p_at: new Date(bk.sel).toISOString() });
    const o = pendingBook; o.booked = new Date(bk.sel).toISOString(); pendingBook = null;
    toast('تم حجز موعدك');
    showTrack(o, false);
  } catch (e) { bk.err = e.message; bk.sel = null; await loadBookDay(bk.day); }
}

// الموقع من الجوال بإذن الزبون فقط؛ رفضه أو فشله لا يمنع الطلب
function askLocation() {
  locNote = $('#tw-loc-note')?.value ?? locNote;
  if (loc) { loc = null; drawOrder(); return; }
  if (!navigator.geolocation) { toast('جوالك لا يدعم تحديد الموقع. اكتب العنوان في الملاحظة'); return; }
  locBusy = true; drawOrder();
  navigator.geolocation.getCurrentPosition(
    (p) => { locBusy = false; loc = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; drawOrder(); },
    () => { locBusy = false; drawOrder(); toast('لم نتمكن من تحديد موقعك. اكتب العنوان في الملاحظة'); },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

async function sendOrder() {
  if (!cart.length || sending) return;
  let name = '', phone = '';
  if (mode === 'takeaway') {
    name = ($('#tw-name')?.value || '').trim().replace(/\s+/g, ' ');
    phone = ($('#tw-phone')?.value || '').replace(/[^\d٠-٩]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    if (name.length < 2) { errMsg = 'اكتب اسمك.'; drawOrder(); $('#tw-name')?.focus(); return; }
    if (!/^09\d{8}$/.test(phone)) { errMsg = 'يجب أن يبدأ رقم الجوال بـ09 ويتكون من ١٠ أرقام.'; drawOrder(); $('#tw-phone')?.focus(); return; }
    try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ name, phone })); } catch { /* تجاهل */ }
  }
  sending = true; errMsg = ''; drawOrder();
  try {
    // السعر بيتحسب بالسيرفر: منبعت رقم الصنف والكمية والملاحظة بس
    const o = await rpc('public_place_order', {
      p_slug: slug, p_kind: orderKind(), p_table: mode === 'table' ? tableParam : null, p_name: name, p_phone: phone,
      p_lines: cart.map((l) => ({ id: l.id, qty: l.qty, note: (l.note || '').trim() })),
    });
    const kindSent = orderKind(), note = ($('#tw-loc-note')?.value || locNote || '').trim();
    if (kindSent === 'takeaway' && (loc || note)) {
      rpc('public_order_location', { p_token: o.token, p_lat: loc?.lat ?? null, p_lng: loc?.lng ?? null, p_acc: loc?.acc ?? null, p_note: note })
        .catch(() => toast('وصل طلبك، لكن تعذّر إرفاق الموقع. أخبر الموظف بعنوانك'));
    }
    loc = null; locNote = '';
    cart = []; saveCart();
    track(o);
    attachCard(o.token);
    sending = false;
    sync();
    if (o.after_hours) showBook(o); else showTrack(o, true);
  } catch (e) {
    sending = false; errMsg = e.message; drawOrder();
  }
}

// ---------- بطاقة الولاء ----------
const cardToken = () => { try { const t = localStorage.getItem(CARD_KEY); return t && UUID.test(t) ? t : null; } catch { return null; } };
async function loadCard() {
  const t = cardToken(); if (!t) return;
  try {
    const c = await rpc('public_loyalty_card', { p_token: t });
    const before = loyal?.stamps;
    loyal = c.found && c.cafe.slug === slug ? c : null;
    if (loyal) { listenCard(t); if (before !== undefined && loyal.stamps > before) toast(`أُضيف ${KFx().one} إلى بطاقتك`); }
  } catch { /* نحاول لاحقاً */ }
  if (data) { paintNav(); if (sheetView === 'card') showCard(); }
}
// تحديث لحظي: كل ختم أو مكافأة يُبث على قناة البطاقة السرية فتتحدث البطاقة فوراً
let cardCh = null, cardChTok = null;
function listenCard(token) {
  const c = live(); if (!c || cardChTok === token) return;
  if (cardCh) c.removeChannel(cardCh);
  cardChTok = token;
  cardCh = c.channel(`card:${token}`).on('broadcast', { event: 'changed' }, () => loadCard()).subscribe();
}
// تسجيل الزبون بنفسه من صفحة الطلب: تُحفظ البطاقة على هذا المتصفح، والأختام تُضاف عند دفع الفاتورة فقط
let joinErr = '', joinBusy = false;
async function joinCard() {
  if (joinBusy) return;
  const name = ($('#lc-name')?.value || '').trim(), phone = ($('#lc-phone')?.value || '').trim();
  if (!phone) { joinErr = 'اكتب رقم جوالك.'; showCardIntro(); return; }
  joinBusy = true; joinErr = ''; showCardIntro();
  try {
    const r = await rpc('public_loyalty_join', { p_slug: slug, p_phone: phone, p_name: name });
    if (r.status === 'created' && UUID.test(r.token)) {
      try { localStorage.setItem(CARD_KEY, r.token); } catch { /* تجاهل */ }
      try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ name, phone })); } catch { /* تجاهل */ }
      joinBusy = false;
      await loadCard();
      toast('أُنشئت بطاقتك وحُفظت على هذا الجهاز');
      showCard();
      return;
    }
    joinErr = `هذا الرقم لديه بطاقة مسجّلة. اطلب رابطها من ${KFx().staff} ليصلك على واتساب، فتُحفظ هنا.`;
  } catch (e) { joinErr = e.message; }
  joinBusy = false; showCardIntro();
}
// طلب من هالجوال = بينربط بالبطاقة (والختم بينحط لما ينقبض)
async function attachCard(orderToken) {
  const t = cardToken(); if (!t || !loyal) return;
  try { if (await rpc('public_loyalty_attach', { p_card: t, p_order: orderToken })) toast('رُبط طلبك ببطاقتك'); } catch { /* غير ضروري */ }
}
// بطاقة فارغة لمن ليس لديه بطاقة بعد: كيف يجمع الأختام وكيف يحصل على بطاقته (دون ذكر المكافأة)
function showCardIntro(animate) {
  const n = data.loyalty.needed, F = KFx();
  let ct = {}; try { ct = JSON.parse(localStorage.getItem(CONTACT_KEY) || '{}'); } catch { /* تجاهل */ }
  const html = `${rcHead(F.card)}
    <div class="rc-sep"></div>
    <div class="rc-stamps" style="grid-template-columns:repeat(${Math.ceil(n / Math.ceil(n / 5))},1fr)" role="img" aria-label="بطاقة فارغة: ${fmtNum(n)} ${F.many}">${Array.from({ length: n }, (_, i) => `<i>${fmtNum(i + 1)}</i>`).join('')}</div>
    <div class="rc-sep"></div>
    <p class="track-msg">اجمع ${fmtNum(n)} ${F.many} واحصل على مكافأة. ${F.rule}.</p>
    <p style="text-align:center;opacity:.75">سجّل الآن برقم جوالك وتُحفظ بطاقتك على هذا الجهاز. يُضاف ${F.one} عند دفع الفاتورة فقط.</p>
    <div class="tw-contact"><input type="text" id="lc-name" maxlength="40" placeholder="الاسم (اختياري)" aria-label="الاسم (اختياري)" autocomplete="name" value="${esc(ct.name || '')}">
      <input type="tel" id="lc-phone" maxlength="16" placeholder="رقم الجوال 09xxxxxxxx" aria-label="رقم الجوال" inputmode="tel" autocomplete="tel" value="${esc(ct.phone || '')}"></div>
    ${joinErr ? `<p class="err" role="alert">${esc(joinErr)}</p>` : ''}
    <button type="button" class="rc-btn" data-join-card ${joinBusy ? 'disabled' : ''}><span>${joinBusy ? 'جارٍ إنشاء بطاقتك…' : 'أنشئ بطاقتي'}</span><span>${ic('check')}</span></button>
    <button type="button" class="rc-btn ghost" data-close style="justify-content:center"><span>لاحقاً</span></button>`;
  if (sheetView === 'card') paintSheet(html); else openSheet('card', html, animate);
}
function showCard(animate = false) {
  const c = loyal;
  if (!c) { if (data?.loyalty) showCardIntro(animate); return; }
  const have = Math.min(c.stamps, c.needed), left = c.needed - c.stamps;
  const F = KFx();
  const html = `${rcHead(F.card)}
    <div class="rc-row" style="margin-top:10px"><span>${esc(c.name || 'بطاقتي')}</span><span dir="ltr">${esc(c.phone)}</span></div>
    <div class="rc-sep"></div>
    <div class="rc-stamps" style="grid-template-columns:repeat(${Math.ceil(c.needed / Math.ceil(c.needed / 5))},1fr)" role="img" aria-label="${fmtNum(c.stamps)} من ${fmtNum(c.needed)} ${F.many}">${Array.from({ length: c.needed }, (_, i) => `<i class="${i < have ? 'on' : ''}">${i < have ? glyph(F.glyph, 'gl') : fmtNum(i + 1)}</i>`).join('')}</div>
    <div class="rc-sep"></div>
    ${c.ready ? `<p class="track-msg">${glyph('gift', 'gl inl')} مكافأتك جاهزة! أخبر ${F.staff}.</p>`
      : `<div class="rc-row"><span>المتبقي</span><b>${fmtNum(left)} ${left === 1 ? F.one : F.many}</b></div>`}
    ${c.rewards ? `<div class="rc-row"><span>مكافآت حصلت عليها</span><b>${fmtNum(c.rewards)}</b></div>` : ''}
    <div class="rc-sep"></div>
    <p style="text-align:center;opacity:.75">${F.rule}. اطلب من هذا الجوال، أو أعطِ رقمك ${lam(F.staff)}.</p>
    <button type="button" class="rc-btn" data-close><span>حسناً</span><span>${ic('check')}</span></button>`;
  if (sheetView === 'card') paintSheet(html); else openSheet('card', html, animate);
}

// ---------- متابعة الطلب ----------
const STEPS = () => ['new', 'preparing', 'ready'].map((k, i) => [k, KFx().steps[i]]);
function tracked() {
  try {
    const t = JSON.parse(localStorage.getItem(TRACK_KEY) || 'null');
    return t && Date.now() - t.at < 6 * 3600e3 ? t : null;
  } catch { return null; }
}
function track(o) {
  try { localStorage.setItem(TRACK_KEY, JSON.stringify({ token: o.token, no: o.no, at: Date.now() })); } catch { /* تجاهل */ }
  listenOrder(o.token);
}
function untrack() { try { localStorage.removeItem(TRACK_KEY); } catch { /* تجاهل */ } paintNav(); }

function showTrack(o, animate = false) {
  const st = o.status, F = KFx(), idx = STEPS().findIndex(([k]) => k === st);
  const msg = {
    new: F.m.new,
    preparing: F.m.preparing,
    ready: o.kind === 'table' ? F.m.readyTable : o.kind === 'counter' ? (F.m.readyCounter || F.m.ready) : F.m.ready,
    done: `${K().done}`,
    cancelled: `أُلغي الطلب${o.cancel_reason ? `: ${o.cancel_reason}` : ''}. اسأل الموظف.`,
  }[st];
  const html = `${rcHead()}
    <div class="rc-row" style="margin-top:10px"><span>طلب #${fmtNum(o.no)}</span><span>${o.kind === 'table' ? esc(`طاولة ${o.table_label || fmtNum(o.table)}`) : `${o.kind === 'counter' ? 'من الكاونتر' : K().takeShort}${o.name ? ` · ${esc(o.name)}` : ''}`}</span></div>
    <div class="rc-sep"></div>
    <div class="track" aria-live="polite">
      ${st === 'cancelled' || st === 'done' ? '' : `<div class="track-steps">${STEPS().map(([k, l], i) => `<span class="${i <= idx ? 'on' : ''}">${l}</span>`).join('')}</div>`}
      <p class="track-msg${st === 'cancelled' ? ' bad' : ''}">${esc(msg)}</p>${o.booked ? `<p class="track-msg">موعد الحجز: ${esc(new Intl.DateTimeFormat('ar-SY-u-nu-latn', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(new Date(o.booked)))}</p>` : ''}
    </div>
    <div class="rc-sep"></div>
    ${o.lines.map((l) => `<div class="line"><div class="rc-row"><span>${fmtNum(l.qty)}× ${esc(l.name)}</span><span>${pm(l.price * l.qty)}</span></div>${l.note ? `<div style="opacity:.7">— ${esc(l.note)}</div>` : ''}</div>`).join('')}
    <div class="rc-sep"></div>
    <div class="rc-row"><b>المجموع</b><span>${CUR}</span></div>
    <div class="totalbox"><div class="rc-big">${pm(o.total)}</div>${st === 'new' || st === 'preparing' ? '<span class="rc-stamp">تم الإرسال</span>' : ''}</div>
    <button type="button" class="rc-btn" data-close><span>حسناً</span><span>${ic('check')}</span></button>`;
  if (sheetView === 'track') paintSheet(html); else openSheet('track', html, animate);
  if (st === 'done' || st === 'cancelled') untrack(); else startTrackPoll();
}
async function refreshTrack(open = false) {
  const t = tracked(); if (!t) return;
  try {
    const o = await rpc('public_order_status', { p_token: t.token });
    if (o.found === false) { untrack(); if (sheetView === 'track') closeSheet(); return; }
    if (open || sheetView === 'track') showTrack(o);
    else if (o.status === 'ready') toast(`طلبك #${o.no} جاهز`);
    if (o.status === 'done' || o.status === 'cancelled') untrack();
  } catch { /* نحاول لاحقاً */ }
}
let trackTimer = null;
function startTrackPoll() { stopTrackPoll(); trackTimer = setInterval(() => refreshTrack(), 15000); }
function stopTrackPoll() { clearInterval(trackTimer); trackTimer = null; }
let orderCh = null;
function listenOrder(token) {
  const c = live(); if (!c) return;
  if (orderCh) c.removeChannel(orderCh);
  // أول ما يتصل (أو يرجع يتصل) منجيب آخر حالة: ما منضيّع تغيير صار قبل الاتصال
  orderCh = c.channel(`order:${token}`).on('broadcast', { event: 'status' }, () => refreshTrack())
    .subscribe((st) => { if (st === 'SUBSCRIBED') refreshTrack(); });
}

// ---------- الأحداث ----------
document.addEventListener('change', (e) => { if (e.target.id === 'bk-exact') pickExact(e.target.value); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) {
    if (b.disabled) return;
    const d = b.dataset;
    if (d.add) { add(d.add); return; }
    if (d.dec) { dec(d.dec); return; }
    if (d.addClose) { add(d.addClose); closeSheet(); return; }
    if (d.close !== undefined) { closeSheet(); return; }
    if (d.openOrder !== undefined || b.id === 'cartBtn') { errMsg = ''; drawOrder(true); return; }
    if (d.openTrack !== undefined) { refreshTrack(true); return; }
    if (d.openCard !== undefined) { joinErr = ''; showCard(true); loadCard(); return; }
    if (d.joinCard !== undefined) { joinCard(); return; }
    if (d.send !== undefined) { sendOrder(); return; }
    if (d.pick) { locNote = $('#tw-loc-note')?.value ?? locNote; pick = d.pick; drawOrder(); return; }
    if (d.loc !== undefined) { askLocation(); return; }
    if (d.book !== undefined) { confirmBook(); return; }
    if (d.bk !== undefined) { keepRs(); bk.sel = Number(d.bk); bk.err = ''; paintBook(); return; }
    if (d.bkDay !== undefined) { keepRs(); loadBookDay(d.bkDay); return; }
    if (d.reserve !== undefined) { showReserve(); return; }
    if (d.rsOk !== undefined) { confirmReserve(); return; }
    if (d.rsParty !== undefined) { keepRs(); bk.party = Math.min(30, Math.max(1, (bk.party || 2) + Number(d.rsParty))); paintBook(); return; }
    if (d.bookSkip !== undefined) { const o = pendingBook; pendingBook = null; if (o) showTrack(o, false); return; }
  }
  const card = e.target.closest('[data-item]');
  if (card) { openItem(card.dataset.item); return; }
  if (e.target.id === 'sheetBg') closeSheet();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeSheet();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('article[data-item]')) { e.preventDefault(); openItem(e.target.dataset.item); }
});
document.addEventListener('input', (e) => {
  const id = e.target.dataset?.note;
  if (id) { const l = cart.find((x) => String(x.id) === id); if (l) { l.note = e.target.value; saveCart(); } }
});

let tt;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 1700); }

// ---------- التحميل والتحديث الحي ----------
async function load(silent = false) {
  try {
    const r = await rpc('public_menu', { p_slug: slug });
    loadedAt = Date.now();
    if (!r.found) { stateMsg('', 'الصفحة غير موجودة', 'تأكد من الرابط أو امسح الرمز من جديد.'); return; }
    KIND = KT[r.cafe.kind] ? r.cafe.kind : 'warehouse' === r.cafe.kind || 'school' === r.cafe.kind ? 'none' : 'cafe';
    if (KIND === 'none') { data = null; stateMsg('', r.cafe.name, 'هذه الصفحة غير متاحة للزبائن. تواصل مع النشاط مباشرة.'); return; }
    if (!r.open) { data = null; stateMsg('', r.cafe.name, `${K().noun} متوقف مؤقتاً. اسأل الموظف.`); return; }
    // تحديث صامت: نحافظ على مكان التمرير والبحث والسلة
    const y = scrollY;
    data = r;
    setMoney(r.money);
    try { sched = await rpc('public_schedule', { p_slug: slug }); } catch { sched = null; }
    render();
    paintSched();
    $('#state').classList.add('hidden'); $('#page').classList.remove('hidden');
    if (silent) scrollTo({ top: y }); else moveBar();
    if (sheetView === 'order') drawOrder();
    listenMenu(r.cafe.id);
    if (mode === 'table') initCalls(); else if (callsTimer) refreshCalls();   // أُوقفت الطاولة: تختفي الأزرار
  } catch {
    if (!silent) stateMsg(ic('wifi'), 'تعذّر التحميل', 'الاتصال بطيء أو منقطع. تأكد من الإنترنت ثم أعد المحاولة.', true);
  }
}
// ---------- نداءات الطاولة: الكرسون، الفحم، الحساب ----------
const CALLS = {
  waiter: { icon: ic('hand'), done: 'الكرسون قادم', label: 'نادِ الكرسون', sent: 'الكرسون في الطريق إليك' },
  charcoal: { icon: ic('flame'), done: 'الفحم قادم', label: 'غيّر الفحم', sent: 'سيأتي من يغيّر الفحم' },
  bill: { icon: ic('receipt'), done: 'الحساب قادم', label: 'اطلب الحساب', sent: 'سيصلك الحساب قريباً' },
};
let callsOn = null, callsOpen = [], callsTimer = null;
async function initCalls() {
  if (callsTimer) return;
  await refreshCalls();
  callsTimer = setInterval(() => { if (!document.hidden) refreshCalls(); }, 30000);
}
async function refreshCalls() {
  try {
    const r = await rpc('public_calls', { p_slug: slug, p_table: tableParam });
    callsOn = r?.enabled || null; callsOpen = r?.open || [];
  } catch { return; }
  paintCalls();
}
function paintCalls() {
  const kinds = callsOn ? Object.keys(CALLS).filter((k) => callsOn[k]) : [];
  let fab = $('#callFab');
  const top = $('#svcTop');
  // أزرار ظاهرة تحت الشريط المتحرك، وزر «خدمة» عائم يظهر عند النزول في المنيو
  top.hidden = !kinds.length;
  top.innerHTML = kinds.map((k) => {
    const sent = callsOpen.includes(k);
    return `<button type="button" data-call="${k}" class="${sent ? 'sent' : ''}" ${sent ? 'disabled' : ''}><span aria-hidden="true">${sent ? ic('check') : CALLS[k].icon}</span>${esc(sent ? CALLS[k].done : CALLS[k].label)}</button>`;
  }).join('');
  if (!top.dataset.on) {
    top.dataset.on = '1';
    top.addEventListener('click', (e) => { const b = e.target.closest('[data-call]'); if (b) sendCall(b); });
    new IntersectionObserver(([en]) => document.body.classList.toggle('svc-top-in', en.isIntersecting)).observe(top);
  }
  if (!kinds.length) { fab?.remove(); $('#callPop')?.remove(); return; }
  if (!fab) {
    document.body.insertAdjacentHTML('beforeend', `<button class="call-fab" id="callFab" type="button" aria-expanded="false" aria-controls="callPop">
      <span aria-hidden="true">${ic('bell-ring')}</span><span>خدمة</span></button>
      <div class="call-pop" id="callPop" role="dialog" aria-label="نداء الموظف" hidden></div>`);
    fab = $('#callFab');
    fab.addEventListener('click', () => toggleCalls());
    $('#callPop').addEventListener('click', (e) => { const b = e.target.closest('[data-call]'); if (b) sendCall(b); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#callFab, #callPop')) toggleCalls(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleCalls(false); });
  }
  fab.classList.toggle('waiting', callsOpen.length > 0);
  $('#callPop').innerHTML = `<p class="call-pop-t">${esc(tableTxt())}: بماذا نخدمك؟</p>
    ${kinds.map((k) => {
      const sent = callsOpen.includes(k);
      return `<button class="call-btn${sent ? ' sent' : ''}" type="button" data-call="${k}" ${sent ? 'disabled' : ''}>
        <span class="ci" aria-hidden="true">${sent ? ic('check') : CALLS[k].icon}</span><span>${sent ? esc(CALLS[k].sent) : esc(CALLS[k].label)}</span></button>`;
    }).join('')}`;
}
function toggleCalls(open) {
  const pop = $('#callPop'), fab = $('#callFab');
  if (!pop) return;
  const on = open ?? pop.hidden;
  pop.hidden = !on; fab.setAttribute('aria-expanded', String(on));
  if (on) refreshCalls();
}
async function sendCall(b) {
  const k = b.dataset.call;
  b.disabled = true;
  try {
    await rpc('public_call', { p_slug: slug, p_table: tableParam, p_kind: k });
    if (!callsOpen.includes(k)) callsOpen.push(k);
    paintCalls();
    toast(CALLS[k].sent);
    if (!$('#callPop').hidden) setTimeout(() => toggleCalls(false), 1200);
  } catch (e) { b.disabled = false; toast(e.message); }
}

let timer = null;
const reloadSoon = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 500); };
function listenMenu(cafeId) {
  const c = live();
  if (menuCh || !c) return;
  let first = true;
  menuCh = c.channel(`menu:${cafeId}`).on('broadcast', { event: 'changed' }, reloadSoon)
    .subscribe((st) => { if (st === 'SUBSCRIBED') { if (!first) reloadSoon(); first = false; } });
}
// إذا الصفحة كانت بالخلفية فترة: نجيب آخر نسخة لما يرجع
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (Date.now() - loadedAt > 60000 || wifiBlocked) load(true);   // ربما اتصل الزبون بشبكة المقهى الآن
  refreshTrack();
  loadCard();
});
// تغيّرت الشبكة (مثلاً اتصل الزبون بواي فاي المقهى)
addEventListener('online', () => { if (wifiBlocked) load(true); });

if (!slug) stateMsg('', 'الصفحة غير موجودة', 'امسح رمز QR الذي أعطاك إياه النشاط.');
else {
  loadCart();
  // رابط البطاقة: منحفظها ومنشيلها من العنوان (حتى لو حدا صوّر الشاشة أو شارك الرابط)
  const fromLink = params.get('card');
  if (fromLink && UUID.test(fromLink)) {
    try { localStorage.setItem(CARD_KEY, fromLink); } catch { /* تجاهل */ }
    params.delete('card'); history.replaceState(null, '', `${location.pathname}?${params}${location.hash}`);
  }
  load().then(async () => {
    const t = tracked(); if (t && data) { listenOrder(t.token); refreshTrack(); }
    await loadCard();
    if (fromLink && loyal && !sheetView) showCard(true);
  });
}
