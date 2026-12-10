// =========================================================
// عدّة أدوات المقهى بتصميم ديلي دوز: الهيكل (قائمة جانبية + شريط علوي)،
// النوافذ المنبثقة، التأكيد، وألوان المقهى. بيستعملها المنيو وبعده الكاشير والمطبخ.
// =========================================================
import { $, esc, ROLE, toast, pickCafe, cafeSwitchHTML, bindCafeSwitch } from '../core.js';
import { cacheGet, cacheSet, isNetError, clearCaches } from './offline-kit.js';
import { toolsCSS } from '../../js/brand-palette.js';

// أدوات التطبيق الجاهزة: module = الوحدة بالباقة (null = متاحة لكل باقة)، roles = مين بيشوفها
export const TOOLS = [
  { id: 'dashboard', module: 'accounting', icon: '🏠', label: 'نظرة عامة', href: 'dashboard.html', roles: ['owner', 'manager'] },
  { id: 'orders', module: 'orders', icon: '🧾', label: 'الطلبات', href: 'orders.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'kitchen', module: 'kitchen', icon: '👨‍🍳', label: 'المطبخ', href: 'kitchen.html', roles: ['owner', 'manager', 'cashier', 'kitchen'] },
  { id: 'cash', module: 'accounting', icon: '💰', label: 'الصندوق والورديات', href: 'cash.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'reports', module: 'accounting', icon: '📊', label: 'التقارير', href: 'reports.html', roles: ['owner', 'manager'] },
  { id: 'items', module: 'accounting', icon: '🏆', label: 'تقرير الأصناف', href: 'items.html', roles: ['owner', 'manager'] },
  { id: 'payroll', module: 'accounting', icon: '💼', label: 'الرواتب', href: 'payroll.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'inventory', module: 'inventory', icon: '📦', label: 'المخزون', href: 'inventory.html', roles: ['owner', 'manager', 'cashier', 'kitchen'] },
  { id: 'loyalty', module: 'loyalty', icon: '🎟️', label: 'بطاقة الولاء', href: 'loyalty.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'promo', module: 'menu', icon: '📢', label: 'العروض والفعاليات', href: 'promo.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'fx', module: 'menu', icon: '💵', label: 'سعر الدولار', href: 'fx.html', roles: ['owner'] },
  { id: 'menu', module: 'menu', icon: '🍔', label: 'إدارة المنيو', href: 'menu.html', roles: ['owner', 'manager', 'cashier', 'kitchen'] },
  { id: 'printlog', module: 'orders', icon: '🗂️', label: 'سجل الطباعة', href: 'print-log.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'printer', module: 'orders', icon: '🖨️', label: 'إعدادات الطباعة', href: 'printer.html', roles: ['owner', 'manager', 'cashier', 'kitchen'] },
  { id: 'wifi', module: 'orders', icon: '🛜', label: 'شبكة الواي فاي', href: 'wifi.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'nfc', module: 'nfc', icon: '📶', label: 'ملصقات NFC', href: 'nfc.html', roles: ['owner', 'manager'] },
  { id: 'approvals', module: null, icon: '🔔', label: 'الموافقات', href: 'approvals.html', roles: ['owner', 'manager', 'cashier'] },
  { id: 'audit', module: null, icon: '🕵️', label: 'سجل التتبع', href: 'audit.html', roles: ['owner', 'manager'] },
  { id: 'backup', module: null, icon: '💾', label: 'النسخة الاحتياطية', href: 'backup.html', roles: ['owner'] },
  { id: 'staff', module: null, icon: '👥', label: 'الموظفون', href: 'staff.html', roles: ['owner'] },
  { id: 'branches', module: 'branch', icon: '🏬', label: 'الفروع', href: 'branches.html', roles: ['owner'] },
];
/** الأدوات المفتوحة لهالمقهى ولدوري */
export const toolsFor = (cafe) => TOOLS.filter((t) => (!t.module || cafe.modules?.[t.module]) && t.roles.includes(cafe.role));

/** ألوان المقهى على تصميم ديلي دوز (الوضعين) */
export function applyToolsBrand(cafe) {
  let st = document.getElementById('brand-css');
  if (!st) { st = document.createElement('style'); st.id = 'brand-css'; document.head.append(st); }
  st.textContent = toolsCSS(cafe.brand_color);
}

/** الهيكل: القائمة الجانبية + الشريط العلوي. المحتوى بيرجع بـ #tab-root */
export function renderShell(root, { cafe, active, title, cafes }) {
  const tools = toolsFor(cafe);
  root.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar" aria-label="القائمة">
      <div class="side-brand"><span class="brand side-cafe">${esc(cafe.name)}<small>CAFE & MORE</small></span>${cafeSwitchHTML(cafes, cafe, 'side-switch')}</div>
      <nav class="side-nav">
        <div class="side-group"><div class="side-title">المقهى</div>
          ${tools.map((t) => `<a class="side-link${t.id === active ? ' on' : ''}" href="${esc(t.href)}"${t.id === active ? ' aria-current="page"' : ''}>
            <span class="side-ico" aria-hidden="true">${t.icon}</span><span>${esc(t.label)}</span></a>`).join('')}
        </div>
        <div class="side-group"><div class="side-title">الحساب</div>
          <a class="side-link" href="./"><span class="side-ico" aria-hidden="true">🧰</span><span>كل الأدوات</span></a>
        </div>
      </nav>
      <div class="side-user">
        <div><b>${esc(cafe.member_name || cafe.name)}</b><small>${esc(ROLE[cafe.role] || '')}</small></div>
        <button class="btn btn-sm btn-ghost" id="logout" type="button" title="تسجيل الخروج">خروج ⎋</button>
      </div>
    </aside>
    <div class="side-overlay" id="side-overlay"></div>
    <div class="main-area">
      <header class="topbar"><div class="topbar-in">
        <button class="btn btn-sm burger" id="burger" type="button" aria-label="القائمة">☰</button>
        <h1 class="top-title">${esc(title)}</h1>
        <span class="spacer"></span>
        <span id="top-actions" class="row"></span>
        <button class="btn btn-sm help-btn" id="helpBtn" type="button" aria-label="المساعدة والتعليمات" title="المساعدة والتعليمات">؟</button>
        <button class="btn btn-sm theme-btn" id="themeBtn" type="button" aria-label="تبديل الوضع الليلي والنهاري"><span class="sun">☀️</span><span class="moon">🌙</span></button>
      </div></header>
      <main class="page tab-anim" id="tab-root"></main>
    </div>
  </div>`;
  bindCafeSwitch(root);
  const close = () => document.body.classList.remove('side-open');
  $('#burger').onclick = () => document.body.classList.toggle('side-open');
  $('#side-overlay').onclick = close;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return $('#tab-root');
}

// ---------- نافذة منبثقة (نفس نوافذ ديلي دوز) ----------
export function openModal(title, bodyHTML, { wide = false } = {}) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal${wide ? ' modal-wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="btn btn-sm btn-icon" type="button" data-close aria-label="إغلاق">✕</button></div>
    <div class="modal-body">${bodyHTML}</div></div>`;
  const prev = document.activeElement;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    back.remove(); document.removeEventListener('keydown', onKey);
    document.body.classList.remove('modal-open');
    prev?.focus?.();
  }
  back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(back); document.body.classList.add('modal-open');
  const body = back.querySelector('.modal-body');
  (body.querySelector('input, select, textarea, button') || back.querySelector('[data-close]')).focus();
  return { root: back, body, close };
}

/** سؤال تأكيد بنافذة: بيرجع true أو false */
export function confirmDialog(text, okLabel = 'تأكيد', danger = true) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal('تأكيد', `<p style="margin-bottom:16px">${esc(text)}</p>
      <div class="row"><button class="btn ${danger ? 'btn-red' : 'btn-add'}" type="button" data-ok>${esc(okLabel)}</button>
      <button class="btn" type="button" data-close>إلغاء</button></div>`);
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    m.body.querySelector('[data-ok]').addEventListener('click', () => { finish(true); m.close(); });
    new MutationObserver((_, o) => { if (!m.root.isConnected) { o.disconnect(); finish(false); } }).observe(document.body, { childList: true });
    m.body.querySelector('[data-ok]').focus();
  });
}

/** زر مشغول: دوّارة ديلي دوز */
export function withBusy(btn, on) { btn.disabled = on; btn.classList.toggle('is-busy', on); }

/** بداية أي أداة: الجلسة، المقهى، الألوان، الهيكل، وقفل الأداة إذا مو ضمن الباقة.
 *  بترجع { cafe, root } أو null إذا الأداة مقفولة (وبتعرض السبب). */
export async function bootTool({ sb, active, title, module, label, roles }) {
  const { data: { session } } = await sb.auth.getSession();
  // دون إنترنت قد يتعذّر تجديد الجلسة: تكفي جلسة محفوظة على الجهاز مع نسخة المقهى
  const offline = !navigator.onLine;
  const stored = (() => { try { return !!localStorage.getItem('pv-app-auth'); } catch { return false; } })();
  if (!session && !(offline && stored)) { location.replace('./'); return null; }
  const { data, error } = offline ? { error: true } : await sb.rpc('my_cafes');
  let cafe = !error && pickCafe(data);
  if (cafe) cacheSet('cafe', cafe);
  else if (offline || isNetError(error)) cafe = cacheGet('cafe');
  if (!cafe) { location.replace('./'); return null; }
  applyToolsBrand(cafe);
  const root = renderShell($('#app'), { cafe, active, title, cafes: !error ? data : null });
  $('#helpBtn').addEventListener('click', () => import('./help.js').then((m) => m.openHelp(cafe, active)));
  $('#themeBtn').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('pv-theme', next); } catch { /* تجاهل */ }
  });
  $('#logout').addEventListener('click', async () => {
    clearCaches(); await sb.auth.signOut();
    // المطبخ الذي دخل برمز يعود إلى صفحة الرمز
    let pin = ''; try { pin = cafe.role === 'kitchen' ? localStorage.getItem('pv-pin') || '' : ''; } catch { /* تجاهل */ }
    location.replace(pin ? `pin.html?c=${encodeURIComponent(pin)}` : './');
  });
  roles = roles || TOOLS.find((t) => t.id === active)?.roles;
  if (roles && !roles.includes(cafe.role)) {
    root.innerHTML = `<div class="state"><div style="font-size:40px">🔒</div>
      <h3>${esc(label)} ليست ضمن صلاحياتك</h3>
      <p>هذه الأداة مخصّصة لـ: ${esc(roles.map((r) => ({ owner: 'المالك', manager: 'المدير', cashier: 'الكاشير', kitchen: 'المطبخ' })[r]).join('، '))}. إذا احتجتها فاطلب من صاحب المقهى تغيير دورك.</p>
      <a class="btn btn-add" href="./">العودة إلى الأدوات</a></div>`;
    return null;
  }
  if (module && !cafe.modules?.[module]) {
    const expired = cafe.state === 'expired' && cafe.subscribed?.[module];
    root.innerHTML = `<div class="state"><div style="font-size:40px">🔒</div>
      <h3>${expired ? 'انتهى اشتراكك' : `${esc(label)} ليست ضمن باقتك`}</h3>
      <p>${expired ? 'بياناتك كلها محفوظة. جدّد اشتراكك لتعود الأداة إلى العمل كما كانت.' : 'أضف هذه الأداة إلى باقتك لتتمكن من استخدامها.'}</p>
      <a class="btn btn-add" href="./">العودة إلى الأدوات</a></div>`;
    return null;
  }
  // النسخة الاحتياطية التلقائية على جهاز المالك (إذا فعّلها من «النسخة الاحتياطية»)
  if (cafe.role === 'owner') {
    const due = () => import('./backup-kit.js').then((m) => m.runDueBackup(sb, cafe, (t) => toast(t))).catch(() => {});
    setTimeout(due, 8000); setInterval(due, 10 * 60 * 1000);
  }
  return { cafe, root };
}
