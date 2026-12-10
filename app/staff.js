// =========================================================
// تطبيق PrimeView — أداة «الموظفين» (للمالك بس) بتصميم ديلي دوز
// المالك بيعمل كود دعوة لكل موظف بدوره، والموظف بيفعّله من شاشة الدخول ← «عندي كود موظف».
// الصلاحيات بالقاعدة (pv_0007)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, ROLE, registerSW } from './core.js';
import { bootTool, openModal, confirmDialog, withBusy } from './kit/kit.js';

let cafe = null, root = null, data = { members: [], invites: [] };
const fmtDay = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', dateStyle: 'medium' }).format(new Date(d));
const ROLES = [
  ['manager', 'مدير', 'كل الأدوات: المنيو والطلبات والصندوق والتقارير والإعدادات، عدا إدارة الموظفين.'],
  ['cashier', 'كاشير', 'الطلبات والدفع والصندوق والمصاريف، ويستطيع تحديد الصنف «نفد» في المنيو.'],
  ['kitchen', 'مطبخ', 'شاشة المطبخ، ويستطيع تحديد الصنف «نفد» في المنيو.'],
];
const BADGE = { owner: 'badge-gold', manager: 'badge-ok', cashier: 'badge-warn', kitchen: 'badge' };
const appUrl = () => new URL('./?staff=1', location.href).href;

async function start() {
  const r = await bootTool({ sb, active: 'staff', title: '👥 الموظفون', module: null, label: 'إدارة الموظفين' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = `
    <div class="page-head"><h2>الموظفون</h2>
      <div class="row"><button class="btn btn-add" type="button" data-invite>+ موظف جديد</button></div></div>
    <p class="muted" style="margin-bottom:16px">لكل موظف حساب خاص ببريده الإلكتروني وكلمة مروره، ولا يرى إلا الأدوات المناسبة لدوره.
      أنشئ «رمز موظف» وأرسله إليه عبر واتساب، فيفتح الرابط الذي يصله وينشئ حسابه.</p>
    <div data-list><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>`;
  await load();
}

async function load() {
  const { data: d, error } = await sb.rpc('staff_list', { p_cafe: cafe.id });
  if (error) { $('[data-list]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p></div>`; return; }
  data = d; render();
}

function render() {
  const members = data.members.map((m) => `<article class="card staff-card" data-user="${esc(m.user_id)}">
      <header><b>${esc(m.name || m.email.split('@')[0])}${m.me ? ' <small class="muted">(أنت)</small>' : ''}</b>
        <span class="badge ${BADGE[m.role] || 'badge'}">${esc(ROLE[m.role])}</span></header>
      <p class="muted" dir="ltr" style="text-align:end">${esc(m.email)}</p>
      <p class="muted">من ${esc(fmtDay(m.since))}</p>
      <div class="row">${m.role === 'owner'
        ? '<button class="btn btn-sm" type="button" data-edit>✏️ تعديل اسمي</button>'
        : '<button class="btn btn-sm" type="button" data-edit>✏️ تعديل</button><button class="btn btn-sm btn-ghost" type="button" data-remove>إزالة</button>'}</div>
    </article>`).join('');
  const invites = data.invites.length ? `<h3 class="list-title">رموز لم تُفعَّل بعد</h3>
    <div class="cards">${data.invites.map((i) => `<article class="card staff-card" data-invite-id="${i.id}">
      <header><b>${esc(i.name)}</b><span class="badge ${BADGE[i.role]}">${esc(ROLE[i.role])}</span></header>
      <p class="muted">صالح حتى ${esc(fmtDay(i.expires_at))}</p>
      <div class="row"><button class="btn btn-sm btn-ghost" type="button" data-revoke>إلغاء الرمز</button></div></article>`).join('')}</div>` : '';
  $('[data-list]').innerHTML = `<h3 class="list-title">الفريق (${data.members.length})</h3>
    <div class="cards">${members}</div>${invites}`;
}

const roleSeg = (cur) => `<div class="status-opts" data-roles>${ROLES.map(([k, l, d]) => `<button class="btn${k === cur ? ' on' : ''}" type="button" data-role="${k}">
  <span><b>${l}</b><br><small class="muted">${d}</small></span></button>`).join('')}</div>`;
function bindRoles(m) {
  let role = m.body.querySelector('[data-role].on')?.dataset.role || '';
  m.body.querySelector('[data-roles]')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-role]'); if (!b) return;
    role = b.dataset.role;
    m.body.querySelectorAll('[data-role]').forEach((x) => x.classList.toggle('on', x === b));
  });
  return () => role;
}

// ---------- موظف جديد: كود دعوة ----------
function invite() {
  const m = openModal('+ موظف جديد', `<form novalidate>
    <div class="field"><label for="iv-name">اسم الموظف</label><input class="input" id="iv-name" name="name" maxlength="40" placeholder="مثلاً: سامر" required></div>
    <div class="field"><label>الدور</label>${roleSeg('cashier')}</div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit">إنشاء الرمز</button></form>`);
  const getRole = bindRoles(m), f = m.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = f.name.value.trim(), err = $('.form-error', f);
    if (name.length < 2) { err.textContent = 'اكتب اسم الموظف.'; f.name.focus(); return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data: inv, error } = await sb.rpc('staff_invite_create', { p_cafe: cafe.id, p_name: name, p_role: getRole() });
    withBusy(btn, false);
    if (error) { err.textContent = errText(error); return; }
    showCode(m, inv);
    load();
  });
}

function showCode(m, inv) {
  const msg = `أهلاً ${inv.name}، هذا رمز حسابك في تطبيق «${cafe.name}» (${ROLE[inv.role]}):\n${inv.code}\n\nافتح الرابط: ${appUrl()}\nأدخل الرمز وأنشئ حسابك ببريدك الإلكتروني وكلمة مرور. الرمز صالح 7 أيام ولمرة واحدة.`;
  m.body.innerHTML = `<div style="text-align:center">
    <p class="muted">رمز ${esc(inv.name)} (${esc(ROLE[inv.role])}):</p>
    <p class="invite-code num" dir="ltr">${esc(inv.code)}</p>
    <p class="note">⚠️ يظهر الرمز الآن مرة واحدة فقط. انسخه أو أرسله إلى الموظف قبل الإغلاق.</p>
    <div class="row" style="justify-content:center">
      <button class="btn btn-add" type="button" data-copy-msg>نسخ الرسالة</button>
      <a class="btn" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">إرسال عبر واتساب</a>
      <button class="btn btn-ghost" type="button" data-close>تم</button></div></div>`;
  m.body.querySelector('[data-copy-msg]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(msg); toast('نُسخت الرسالة ✓'); } catch { toast('تعذّر النسخ. انسخ الرمز يدوياً.', true); }
  });
}

// ---------- تعديل وإزالة ----------
function edit(userId) {
  const mem = data.members.find((x) => x.user_id === userId);
  const owner = mem.role === 'owner';
  const m = openModal(owner ? 'تعديل اسمي' : `تعديل ${mem.name}`, `<form novalidate>
    <div class="field"><label for="ed-name">الاسم</label><input class="input" id="ed-name" name="name" maxlength="40" value="${esc(mem.name)}"></div>
    ${owner ? '' : `<div class="field"><label>الدور</label>${roleSeg(mem.role)}</div>`}
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit">💾 حفظ</button></form>`);
  const getRole = bindRoles(m), f = m.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { error } = await sb.rpc('staff_update', { p_cafe: cafe.id, p_user: userId, p_name: f.name.value.trim(), p_role: owner ? 'owner' : getRole() });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    m.close(); toast('حُفظ ✓'); load();
  });
}
async function remove(userId) {
  const mem = data.members.find((x) => x.user_id === userId);
  if (!await confirmDialog(`إزالة ${mem.name || mem.email} من المقهى؟ سيتوقف دخوله إلى الأدوات فوراً، وتبقى طلباته ومصاريفه القديمة محفوظة.`, 'إزالة')) return;
  const { error } = await sb.rpc('staff_remove', { p_cafe: cafe.id, p_user: userId });
  if (error) { toast(errText(error), true); return; }
  toast('أُزيل الموظف'); load();
}
async function revoke(id) {
  if (!await confirmDialog('إلغاء هذا الرمز؟ لن يعمل بعد ذلك إذا جرّبه أحد.', 'إلغاء الرمز')) return;
  const { error } = await sb.rpc('staff_invite_revoke', { p_cafe: cafe.id, p_id: id });
  if (error) { toast(errText(error), true); return; }
  toast('أُلغي الرمز'); load();
}

document.addEventListener('click', (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const user = b.closest('[data-user]')?.dataset.user;
  if (b.dataset.invite !== undefined) invite();
  else if (b.dataset.edit !== undefined) edit(user);
  else if (b.dataset.remove !== undefined) remove(user);
  else if (b.dataset.revoke !== undefined) revoke(Number(b.closest('[data-invite-id]').dataset.inviteId));
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
