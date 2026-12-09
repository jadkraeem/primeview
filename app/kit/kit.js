// =========================================================
// عدّة أدوات المقهى بتصميم ديلي دوز: الهيكل (قائمة جانبية + شريط علوي)،
// النوافذ المنبثقة، التأكيد، وألوان المقهى. بيستعملها المنيو وبعده الكاشير والمطبخ.
// =========================================================
import { $, esc, ROLE } from '../core.js';
import { toolsCSS } from '../../js/brand-palette.js';

// أدوات التطبيق الجاهزة (المفتاح = رقم الوحدة بالباقة)
export const TOOLS = [
  { id: 'menu', icon: '🍔', label: 'إدارة المنيو', href: 'menu.html' },
];

/** ألوان المقهى على تصميم ديلي دوز (الوضعين) */
export function applyToolsBrand(cafe) {
  let st = document.getElementById('brand-css');
  if (!st) { st = document.createElement('style'); st.id = 'brand-css'; document.head.append(st); }
  st.textContent = toolsCSS(cafe.brand_color);
}

/** الهيكل: القائمة الجانبية + الشريط العلوي. المحتوى بيرجع بـ #tab-root */
export function renderShell(root, { cafe, active, title }) {
  const tools = TOOLS.filter((t) => cafe.modules?.[t.id]);
  root.innerHTML = `<div class="shell">
    <aside class="sidebar" id="sidebar" aria-label="القائمة">
      <div class="side-brand"><span class="brand side-cafe">${esc(cafe.name)}<small>CAFE & MORE</small></span></div>
      <nav class="side-nav">
        <div class="side-group"><div class="side-title">المحل</div>
          ${tools.map((t) => `<a class="side-link${t.id === active ? ' on' : ''}" href="${esc(t.href)}"${t.id === active ? ' aria-current="page"' : ''}>
            <span class="side-ico" aria-hidden="true">${t.icon}</span><span>${esc(t.label)}</span></a>`).join('')}
        </div>
        <div class="side-group"><div class="side-title">الحساب</div>
          <a class="side-link" href="./"><span class="side-ico" aria-hidden="true">🧰</span><span>كل الأدوات</span></a>
        </div>
      </nav>
      <div class="side-user">
        <div><b>${esc(cafe.name)}</b><small>${esc(ROLE[cafe.role] || '')}</small></div>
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
        <button class="btn btn-sm theme-btn" id="themeBtn" type="button" aria-label="تبديل الوضع الليلي والنهاري"><span class="sun">☀️</span><span class="moon">🌙</span></button>
      </div></header>
      <main class="page tab-anim" id="tab-root"></main>
    </div>
  </div>`;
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
