// =========================================================
// تطبيق PrimeView — أدوات مشتركة لكل شاشات التطبيق
// (الجلسة، الهروب من HTML، التنبيهات، الصور، هوية المقهى)
// =========================================================
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';
import '../js/icons.js';

// جلسة منفصلة عن صفحة الإعدادات (نفس الموقع، حسابات مختلفة)
export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'pv-app-auth' },
});

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const digits = (n) => String(n || '').replace(/[^\d]/g, '');
export const ROLE = { owner: 'المالك', manager: 'مدير', cashier: 'كاشير', kitchen: 'مطبخ' };

// الأرقام: يقبل الأرقام العربية-الهندية والفواصل، ويرجع عدد صحيح أو null
export function parseNumber(v) {
  const s = String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[,،٬\s]/g, '');
  return /^\d{1,10}$/.test(s) ? Number(s) : null;
}
export const fmtNum = (n) => new Intl.NumberFormat('ar-SY-u-nu-latn').format(n);
export const fmtPrice = (n) => `${fmtNum(n)} ل.س`;

export function toast(msg, isErr = false) {
  const box = $('#toasts');
  while (box.children.length >= 2) box.firstElementChild.remove();
  const t = document.createElement('div');
  t.className = `toast${isErr ? ' err' : ''}`; t.textContent = msg; box.append(t);
  setTimeout(() => t.remove(), isErr ? 6000 : 3500);
}
export function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }

// رسالة الخطأ من القاعدة بالعربي، وإلا رسالة عامة
export function errText(error) {
  const m = error?.message || '';
  if (/[؀-ۿ]/.test(m)) return m;
  if (/fetch|network/i.test(m)) return 'تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.';
  return 'حدث خطأ، حاول مرة أخرى.';
}

// ---------- الصور (مخزن cafe-media، مجلد لكل مقهى) ----------
export const CAFE_BUCKET = 'cafe-media';
export const mediaUrl = (path) => (path ? `${SUPABASE_URL}/storage/v1/object/public/${CAFE_BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}` : '');

// تصغير الصورة بالجوال قبل الرفع (أسرع على النت الضعيف وأخف على المخزن)
export async function compressImage(file, max = 900, quality = 0.82) {
  if (!/^image\//.test(file?.type || '')) throw new Error('اختر ملف صورة.');
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('تعذّر فتح الصورة. جرّب صورة أخرى (JPG أو PNG).');
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  let blob = await new Promise((r) => c.toBlob(r, 'image/webp', quality));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new Error('تعذّر تجهيز الصورة.');
  return blob;
}

export async function uploadImage(cafeId, file, max) {
  const blob = await compressImage(file, max);
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${cafeId}/${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`;
  const { error } = await sb.storage.from(CAFE_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(/size|large/i.test(error.message) ? 'حجم الصورة كبير جداً.' : 'تعذّر رفع الصورة. حاول مرة أخرى.');
  return path;
}

// حذف صور قديمة: إذا فشل ما بيوقف شي (ملف زيادة بالمخزن بس)
export async function removeImages(paths) {
  const list = (paths || []).filter(Boolean);
  if (list.length) await sb.storage.from(CAFE_BUCKET).remove(list).catch(() => {});
}

// ---------- المقهى النشط (لصاحب أكثر من فرع) ----------
const CAFE_KEY = 'pv-cafe';
/** المقهى الذي اختاره المستخدم آخر مرة من قائمته، وإلا الأول (الرئيسي) */
export function pickCafe(list) {
  if (!list?.length) return null;
  let id = ''; try { id = localStorage.getItem(CAFE_KEY) || ''; } catch { /* تجاهل */ }
  return list.find((c) => c.id === id) || list[0];
}
/** اسم قصير للمقهى في قائمة التبديل */
export const cafeLabel = (c) => (c.parent_id ? `فرع ${c.branch_label || c.name}` : `${c.name} (الرئيسي)`);
/** قائمة تبديل الفرع (تظهر فقط لمن عنده أكثر من مقهى) */
export function cafeSwitchHTML(list, cur, cls = '') {
  if (!list || list.length < 2) return '';
  return `<label class="cafe-switch ${cls}">
    <select class="input" data-cafe-switch aria-label="الفرع الحالي">${list.map((c) =>
      `<option value="${esc(c.id)}"${c.id === cur.id ? ' selected' : ''}>${esc(cafeLabel(c))}</option>`).join('')}</select></label>`;
}
/** حفظ الفرع المختار لكل الأدوات على هذا الجهاز */
export function setActiveCafe(id) { try { localStorage.setItem(CAFE_KEY, id); } catch { /* تجاهل */ } }
/** تبديل الفرع: يُحفظ الاختيار وتُعاد الصفحة على الفرع الجديد */
export function bindCafeSwitch(scope = document) {
  scope.querySelectorAll('[data-cafe-switch]').forEach((s) => s.addEventListener('change', () => {
    setActiveCafe(s.value);
    location.reload();
  }));
}

// ---------- هوية المقهى ----------
// لون نص مقروء فوق لون المقهى
export function onColor(hex) {
  const n = parseInt(String(hex || '').slice(1), 16);
  if (Number.isNaN(n)) return '#fff';
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? '#14201f' : '#ffffff';
}
export function applyBrand(cafe) {
  const root = document.documentElement.style;
  root.setProperty('--cafe', cafe.brand_color);
  root.setProperty('--on-cafe', onColor(cafe.brand_color));
}
// علامة المقهى: اللوغو إذا موجود، وإلا أول حرف من الاسم
export function cafeMarkHTML(cafe) {
  return cafe.logo_url
    ? `<img src="${esc(mediaUrl(cafe.logo_url))}" alt="">`
    : esc([...String(cafe.name || '').trim()][0] || '☕');
}

export function bindThemeButton(btn) {
  btn?.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
  });
}
export function registerSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js', { scope: '../' }).catch(() => { /* التطبيق يعمل بدونه */ });
}
