// =========================================================
// تطبيق PrimeView — أداة «الرواتب»: الموظفون وأجورهم وموعد قبضهم، والسلف والمكافآت والخصومات.
// المالك: يضيف ويعدّل ويحذف، ويسجّل كل الأنواع، ويلغي الدفعات، ويرى الأشهر السابقة.
// المدير والكاشير: يسجّلان «راتب» و«سلفة» للفترة الحالية فقط. الحساب والصلاحيات في القاعدة (pv_0017).
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, ROLE, registerSW } from './core.js';
import { bootTool, openModal, withBusy, confirmDialog } from './kit/kit.js';
import { askReason } from './kit/approvals-kit.js';
import { fmtD, downloadCSV } from './kit/report-kit.js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from '../js/config.js';

let cafe = null, root = null, data = null, month = '', filter = 'all';
let pins = new Map();   // رقم الموظف ← نوع رمز الدخول (للمالك)
const PIN_KINDS = { kitchen: 'المطبخ', waiter: 'كرسون', charcoal: 'أراكيل', hall: 'كرسون وأراكيل' };
const KINDS = { salary: 'راتب', advance: 'سلفة', bonus: 'مكافأة', deduction: 'خصم' };
const PERIODS = { daily: 'يومي', weekly: 'أسبوعي', monthly: 'شهري' };
const SALARY_LABEL = { daily: 'الأجر اليومي', weekly: 'الأجر الأسبوعي', monthly: 'الراتب الشهري' };
const NOW_LABEL = { daily: 'اليوم', weekly: 'هذا الأسبوع', monthly: 'هذا الشهر' };
const WEEKDAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];   // pay_day من 1 إلى 7
const JOBS = ['كاشير', 'باريستا', 'مطبخ', 'كرسون', 'مسؤول أراكيل', 'عامل نظافة', 'مدير صالة'];
const isOwner = () => data?.role === 'owner';
const isNow = () => data && data.ref === data.today;

// ---------- التواريخ (مثل القاعدة: الأسبوع يبدأ السبت) ----------
const utc = (d) => new Date(`${d}T12:00:00Z`);
const shift = (d, n) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
/** موعد القبض للفترة التي فيها التاريخ */
function dueDate(e, ref) {
  if (e.pay_period === 'daily') return ref;
  if (e.pay_period === 'weekly') return shift(e.period_start, Math.min(Math.max(e.pay_day, 1), 7) - 1);
  const [y, m] = ref.split('-').map(Number);
  return `${ref.slice(0, 7)}-${String(Math.min(e.pay_day, new Date(y, m, 0).getDate())).padStart(2, '0')}`;
}
const monthName = (m) => fmtD(`${m}-15`, { month: 'long', year: 'numeric' });

async function start() {
  const r = await bootTool({ sb, active: 'payroll', title: '💼 الرواتب', module: 'accounting', label: 'الرواتب' });
  if (!r) return;
  ({ cafe, root } = r);
  root.innerHTML = '<div data-body><div class="state"><div class="spinner"></div>جارٍ التحميل…</div></div>';
  await load();
}

async function load() {
  const { data: d, error } = await sb.rpc('payroll', { p_cafe: cafe.id, p_month: month || null });
  if (error) { $('[data-body]').innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(error))}</p><button class="btn" type="button" data-retry>إعادة المحاولة</button></div>`; return; }
  data = d; month = d.month;
  if (isOwner() && (cafe.modules.orders || cafe.modules.kitchen)) {
    const { data: ps } = await sb.rpc('pin_status', { p_cafe: cafe.id });
    pins = new Map((ps || []).map((p) => [p.employee_id, p.kind]));
  }
  render();
}

function dueBadge(e) {
  if (!e.active) return '<span class="badge">متوقف</span>';
  if (e.left <= 0) return '<span class="badge badge-ok">مقبوض ✓</span>';
  if (!isNow()) return '<span class="badge badge-warn">لم يُقبض كاملاً</span>';
  const d = daysBetween(data.today, dueDate(e, data.ref));
  if (d < 0) return `<span class="badge badge-danger">متأخر ${fmtNum(-d)} يوم</span>`;
  if (d === 0) return '<span class="badge badge-warn">القبض اليوم</span>';
  return `<span class="badge${d <= 3 ? ' badge-warn' : ''}">بعد ${fmtNum(d)} يوم</span>`;
}

function render() {
  const emps = data.employees;
  const live = emps.filter((e) => e.active);
  const leftOf = (p) => live.filter((e) => e.pay_period === p).reduce((a, e) => a + e.left, 0);
  const soon = isNow() ? live.filter((e) => e.left > 0 && daysBetween(data.today, dueDate(e, data.ref)) <= 3) : [];
  const paid = data.payments.filter((p) => !p.voided_at && ['salary', 'advance'].includes(p.kind)).reduce((a, p) => a + p.amount, 0);
  const shown = emps.filter((e) => filter === 'all' || e.pay_period === filter)
    .sort((a, b) => (b.active - a.active) || (isNow() ? dueDate(a, data.ref).localeCompare(dueDate(b, data.ref)) : 0) || a.name.localeCompare(b.name, 'ar'));
  const count = (p) => emps.filter((e) => p === 'all' || e.pay_period === p).length;
  $('[data-body]').innerHTML = `
    <div class="page-head"><h2>الرواتب</h2>
      <div class="row">
        ${isOwner() ? `<label class="sr-only" for="pr-month">الشهر</label><input class="input" type="month" id="pr-month" value="${esc(month)}" max="${esc(data.today.slice(0, 7))}" style="width:auto">
        <button class="btn btn-add" type="button" data-add>+ موظف</button>` : ''}
      </div></div>
    ${isOwner() ? '' : '<p class="muted" style="margin-bottom:12px">تستطيع تسجيل «راتب» أو «سلفة» للفترة الحالية. المكافأة والخصم وتعديل الموظفين للمالك.</p>'}
    ${!isNow() ? `<p class="note">📅 تعرض الآن ${esc(monthName(month))}: الباقي محسوب حتى آخر يوم فيه.</p>` : ''}
    <div class="kpis">
      ${['daily', 'weekly', 'monthly'].filter((p) => live.some((e) => e.pay_period === p)).map((p) => `<div class="kpi ${leftOf(p) ? 'warn' : 'ok'}">
        <small>${PERIODS[p]} · الباقي ${isNow() ? NOW_LABEL[p] : ''}</small><b class="num">${esc(fmtPrice(leftOf(p)))}</b></div>`).join('')}
      <div class="kpi ok"><small>${isOwner() ? `المدفوع في ${esc(monthName(month))}` : 'ما سجّلتَه هذا الشهر'} (رواتب وسلف)</small><b class="num">${esc(fmtPrice(paid))}</b></div>
      ${isNow() ? `<div class="kpi ${soon.length ? 'danger' : ''}"><small>قبضهم خلال 3 أيام أو متأخر</small><b class="num">${fmtNum(soon.length)}</b></div>` : ''}
    </div>
    ${emps.length ? `<div class="filters">${[['all', 'الكل'], ['daily', 'يومي'], ['weekly', 'أسبوعي'], ['monthly', 'شهري']].map(([k, l]) => `<button class="btn btn-sm${filter === k ? ' on' : ''}" type="button" data-filter="${k}">${l} <span class="num">(${fmtNum(count(k))})</span></button>`).join('')}</div>` : ''}
    ${shown.length ? `<div class="table-wrap"><table class="data cards-table"><thead><tr>
        <th>الموظف</th><th>الأجر</th><th>سلف</th><th>مكافأة / خصم</th><th>الباقي</th><th>موعد القبض</th><th></th></tr></thead><tbody>
      ${shown.map((e) => `<tr data-emp="${e.id}" class="${e.active ? '' : 'off'}">
        <td class="wrap item-name"><b>${esc(e.name)}</b><br><small class="muted">${esc([e.job, e.phone, e.shift_hours].filter(Boolean).join(' · ') || '—')}</small>
          ${e.member_name ? `<br><span class="badge badge-ok" style="font-size:11px">🔑 حساب الدخول: ${esc(e.member_name)}</span>` : ''}
          ${pins.has(e.id) ? `<br><span class="badge badge-gold" style="font-size:11px">🔢 يدخل برمز: ${esc(PIN_KINDS[pins.get(e.id)])}</span>` : ''}</td>
        <td class="num" data-l="الأجر">${esc(fmtPrice(e.salary))}<br><small class="muted">${PERIODS[e.pay_period]}</small></td>
        <td class="num" data-l="سلف">${e.advance ? esc(fmtPrice(e.advance)) : '—'}</td>
        <td class="num" data-l="مكافأة / خصم">${e.bonus ? `<span class="kpi-vs ok" style="display:inline">+${fmtNum(e.bonus)}</span> ` : ''}${e.deduction ? `<span class="kpi-vs danger" style="display:inline">−${fmtNum(e.deduction)}</span>` : ''}${!e.bonus && !e.deduction ? '—' : ''}</td>
        <td class="num" data-l="الباقي"><b>${esc(fmtPrice(e.left))}</b>${e.paid_salary ? `<br><small class="muted">قبض ${esc(fmtPrice(e.paid_salary))}</small>` : ''}</td>
        <td data-l="موعد القبض"><small class="num muted">${esc(fmtD(dueDate(e, data.ref), { weekday: 'short', day: 'numeric', month: 'short' }))}</small><br>${dueBadge(e)}</td>
        <td class="actions"><div class="row" style="gap:6px;flex-wrap:nowrap">
          ${e.active ? '<button class="btn btn-sm btn-add" type="button" data-pay>💵 دفعة</button>' : ''}
          ${isOwner() && e.active && (cafe.modules.orders || cafe.modules.kitchen) ? '<button class="btn btn-sm" type="button" data-pin title="رمز الدخول لشاشة المطبخ أو الصالة">🔢 رمز</button>' : ''}
          ${isOwner() ? '<button class="btn btn-sm" type="button" data-edit>✏️ تعديل</button><button class="btn btn-sm btn-ghost" type="button" data-remove>حذف</button>' : ''}</div></td>
      </tr>`).join('')}</tbody></table></div>`
    : `<div class="state"><div style="font-size:40px">💼</div><h3>${emps.length ? 'لا يوجد موظفون بهذه الفترة' : 'لا يوجد موظفون بعد'}</h3>
        <p>${isOwner() ? 'أضف كل موظف مع أجره وموعد قبضه (يومي أو أسبوعي أو شهري)، والنظام يذكّرك بموعده ويحسب الباقي له.' : 'يضيف المالك الموظفين وأجورهم من هنا.'}</p>
        ${isOwner() && !emps.length ? '<button class="btn btn-add" type="button" data-add>+ موظف</button>' : ''}</div>`}
    <section class="section" style="margin-top:18px">
      <div class="page-head"><h3 class="list-title" style="margin:0">${isOwner() ? `دفعات ${esc(monthName(month))}` : 'دفعاتك هذا الشهر'}</h3>
        ${data.payments.length && isOwner() ? '<button class="btn btn-sm" type="button" data-csv>⬇ تنزيل Excel (CSV)</button>' : ''}</div>
      ${data.payments.length ? `<div class="table-wrap"><table class="data cards-table"><thead><tr><th>الموظف</th><th>النوع</th><th>المبلغ</th><th>الوقت</th><th>ملاحظة</th><th></th></tr></thead><tbody>
        ${data.payments.map((p) => `<tr data-payment="${p.id}" class="${p.voided_at ? 'off' : ''}">
          <td class="item-name"><b>${esc(p.name)}</b></td>
          <td data-l="النوع"><span class="badge ${p.kind === 'deduction' ? 'badge-danger' : p.kind === 'bonus' ? 'badge-ok' : p.kind === 'advance' ? 'badge-warn' : ''}">${KINDS[p.kind]}</span></td>
          <td class="num" data-l="المبلغ">${esc(fmtPrice(p.amount))}${p.from_drawer ? '<br><small class="muted">من الدرج</small>' : ''}</td>
          <td class="num" data-l="الوقت" style="white-space:nowrap">${esc(fmtD(p.paid_at.slice(0, 10)))} · ${esc(new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', hour: '2-digit', minute: '2-digit' }).format(new Date(p.paid_at)))}<br><small class="muted">${esc(p.by)}</small></td>
          <td class="wrap" data-l="ملاحظة">${p.voided_at ? `<span class="badge badge-danger">ملغاة</span> ${esc(p.void_reason)}` : esc(p.note || '—')}</td>
          <td class="actions">${isOwner() && !p.voided_at ? '<button class="btn btn-sm btn-ghost" type="button" data-void>إلغاء</button>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">لا توجد دفعات بعد.</p>'}
    </section>`;
}

// ---------- إضافة موظف أو تعديله (المالك) ----------
function empForm(e = null) {
  const free = data.members.filter((m) => m.user_id === e?.member_user_id || !data.employees.some((x) => x.member_user_id === m.user_id));
  const period = e?.pay_period || 'monthly';
  const m = openModal(e ? `تعديل — ${e.name}` : 'موظف جديد', `<form novalidate autocomplete="off">
      <div class="field"><label for="em-name">الاسم</label><input class="input" id="em-name" name="name" maxlength="60" value="${esc(e?.name || '')}" required></div>
      <div class="field"><label for="em-job">الوظيفة</label><input class="input" id="em-job" name="job" maxlength="40" list="em-jobs" value="${esc(e?.job || '')}" placeholder="مثلاً: باريستا">
        <datalist id="em-jobs">${JOBS.map((j) => `<option value="${esc(j)}">`).join('')}</datalist></div>
      <div class="field"><label for="em-period">موعد القبض</label><select class="input" id="em-period" name="pay_period">
        ${Object.entries(PERIODS).map(([k, l]) => `<option value="${k}"${k === period ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field"><label for="em-salary" data-salary-label></label><input class="input num" id="em-salary" name="salary" inputmode="numeric" dir="ltr" value="${e ? esc(String(e.salary)) : ''}" required></div>
      <div class="field" data-day="monthly"><label for="em-day">يوم القبض من كل شهر (1 – 31)</label><input class="input num" id="em-day" name="pay_day" inputmode="numeric" dir="ltr" value="${period === 'monthly' ? e?.pay_day ?? 1 : 1}"></div>
      <div class="field" data-day="weekly"><label for="em-week">يوم القبض من كل أسبوع</label><select class="input" id="em-week" name="week_day">
        ${WEEKDAYS.map((w, i) => `<option value="${i + 1}"${(period === 'weekly' ? e.pay_day : 6) === i + 1 ? ' selected' : ''}>${w}</option>`).join('')}</select></div>
      <details class="more"${e ? ' open' : ''}><summary>تفاصيل إضافية (اختياري)</summary>
        <div class="field"><label for="em-phone">رقم الجوال</label><input class="input" id="em-phone" name="phone" maxlength="20" inputmode="tel" dir="ltr" value="${esc(e?.phone || '')}"></div>
        <div class="field"><label for="em-hours">مواعيد الدوام وتسليم الوردية</label><input class="input" id="em-hours" name="shift_hours" maxlength="60" value="${esc(e?.shift_hours || '')}" placeholder="مثلاً: 9 صباحاً – 4 عصراً"></div>
        <div class="field"><label for="em-hired">تاريخ بدء العمل</label><input class="input" id="em-hired" name="hired_at" type="date" value="${esc(e?.hired_at || '')}"></div>
        <div class="field"><label for="em-note">ملاحظة</label><input class="input" id="em-note" name="note" maxlength="200" value="${esc(e?.note || '')}"></div>
        <div class="field"><label for="em-member">ربطه بحساب دخول في الفريق</label><select class="input" id="em-member" name="member">
          <option value="">لا يوجد</option>${free.map((x) => `<option value="${esc(x.user_id)}"${x.user_id === e?.member_user_id ? ' selected' : ''}>${esc(x.name)} — ${esc(ROLE[x.role] || '')}</option>`).join('')}</select>
          <small class="muted">اختياري. الموظف الذي ليس له حساب (كرسون، عامل) يُضاف هنا دون حساب.</small></div>
      </details>
      ${e ? `<label class="check" style="margin:10px 0"><input type="checkbox" name="active"${e.active ? ' checked' : ''}> على رأس عمله</label>` : ''}
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">حفظ</button></form>`);
  const f = m.body.querySelector('form'), err = $('.form-error', f);
  const sync = () => {
    const p = f.pay_period.value;
    $('[data-salary-label]', f).textContent = `${SALARY_LABEL[p]} (ل.س)`;
    f.querySelectorAll('[data-day]').forEach((x) => x.classList.toggle('hidden', x.dataset.day !== p));
  };
  f.pay_period.addEventListener('change', sync); sync();
  setTimeout(() => f.name.focus(), 50);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const p = f.pay_period.value;
    const salary = parseNumber(f.salary.value);
    const day = p === 'weekly' ? Number(f.week_day.value) : p === 'daily' ? 1 : parseNumber(f.pay_day.value);
    if (!f.name.value.trim()) { err.textContent = 'اكتب اسم الموظف.'; return; }
    if (salary === null || salary < 0) { err.textContent = 'اكتب الأجر رقماً صحيحاً.'; return; }
    if (!day || day < 1 || day > 31) { err.textContent = 'يوم القبض بين 1 و31.'; return; }
    const emp = { name: f.name.value.trim(), job: f.job.value.trim(), pay_period: p, salary, pay_day: day,
      phone: f.phone.value.trim(), shift_hours: f.shift_hours.value.trim(), hired_at: f.hired_at.value || null, note: f.note.value.trim(),
      member_user_id: f.member.value || null, ...(e ? { active: f.active.checked } : {}) };
    const b = f.querySelector('[type=submit]');
    withBusy(b, true);
    const { error } = await sb.rpc('emp_save', { p_cafe: cafe.id, p_id: e?.id ?? null, p_emp: emp });
    withBusy(b, false);
    if (error) { err.textContent = errText(error); return; }
    m.close(); toast(e ? 'حُفظت التعديلات ✓' : `أُضيف ${emp.name} ✓`); load();
  });
}

// ---------- دفعة ----------
function payForm(e) {
  const kinds = isOwner() ? Object.entries(KINDS) : Object.entries(KINDS).filter(([k]) => k === 'salary' || k === 'advance');
  const ref = crypto.randomUUID();   // ضعف الاتصال: إعادة الإرسال لا تسجّل الدفعة مرتين
  const m = openModal(`دفعة — ${e.name}`, `<form novalidate>
      <p class="muted" style="margin-bottom:10px">${PERIODS[e.pay_period]} · ${isNow() ? NOW_LABEL[e.pay_period] : esc(monthName(month))} · المستحق
        <b class="num">${esc(fmtPrice(e.due))}</b> · الباقي <b class="num">${esc(fmtPrice(e.left))}</b></p>
      <div class="field"><label>النوع</label><div class="seg" data-kinds>${kinds.map(([k, l], i) => `<button type="button" data-kind="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="field"><label for="py-amount">المبلغ (ل.س)</label><input class="input num" id="py-amount" name="amount" inputmode="numeric" dir="ltr" value="${e.left > 0 ? e.left : ''}"></div>
      <div class="field"><label for="py-note">ملاحظة (اختياري)</label><input class="input" id="py-note" name="note" maxlength="200"></div>
      <label class="check" data-drawer style="margin-bottom:6px"><input type="checkbox" name="drawer"${data.shift_open ? '' : ' disabled'}> دُفعت من درج الوردية الحالية</label>
      ${data.shift_open ? '' : '<p class="muted" style="font-size:12px;margin-bottom:6px">لا توجد وردية مفتوحة: تُسجَّل الدفعة من خارج الدرج.</p>'}
      <p class="muted" style="font-size:12px;margin-bottom:10px" data-hint></p>
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit">تسجيل</button></form>`);
  const f = m.body.querySelector('form'), err = $('.form-error', f);
  let kind = kinds[0][0];
  const hint = {
    salary: 'يُسجَّل مصروفاً «رواتب» تلقائياً، وينقص الباقي.',
    advance: 'سلفة من الأجر: تُسجَّل مصروفاً، وتُخصم من الباقي لهذه الفترة.',
    bonus: 'مكافأة: تزيد المستحق، وتُسجَّل مصروفاً عند دفعها.',
    deduction: 'خصم: ينقص المستحق فقط، ولا يُسجَّل مصروفاً.',
  };
  const sync = () => {
    f.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x.dataset.kind === kind));
    $('[data-hint]', f).textContent = hint[kind];
    $('[data-drawer]', f).classList.toggle('hidden', kind === 'deduction');
  };
  f.querySelector('[data-kinds]').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-kind]');
    if (!b) return;
    kind = b.dataset.kind;
    f.amount.value = kind === 'salary' && e.left > 0 ? e.left : '';
    sync(); f.amount.focus();
  });
  sync();
  setTimeout(() => f.amount.focus(), 50);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const amount = parseNumber(f.amount.value);
    if (!amount || amount <= 0) { err.textContent = 'اكتب المبلغ.'; return; }
    if ((kind === 'salary' || kind === 'advance') && amount > e.left) { err.textContent = `المبلغ أكبر من الباقي (${fmtPrice(e.left)}). سجّل الزيادة «مكافأة».`; return; }
    const b = f.querySelector('[type=submit]');
    withBusy(b, true);
    const { error } = await sb.rpc('pay_employee', { p_ref: ref, p_cafe: cafe.id, p_emp: e.id, p_kind: kind, p_amount: amount,
      p_from_drawer: kind !== 'deduction' && f.drawer.checked, p_note: f.note.value.trim(), p_date: isNow() ? null : data.ref });
    withBusy(b, false);
    if (error) { err.textContent = errText(error); return; }
    m.close(); toast(`سُجّل ${KINDS[kind]} ${e.name}: ${fmtPrice(amount)} ✓`); load();
  });
}

function csv() {
  downloadCSV(`دفعات-الرواتب-${month}`, [
    ['الموظف', 'النوع', 'المبلغ', 'من الدرج', 'الوقت', 'سجّلها', 'ملاحظة', 'الحالة'],
    ...data.payments.map((p) => [p.name, KINDS[p.kind], p.amount, p.from_drawer ? 'نعم' : 'لا', new Date(p.paid_at).toLocaleString('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus' }),
      p.by, p.note, p.voided_at ? `ملغاة: ${p.void_reason}` : 'فعّالة']),
  ]);
}

// ---------- رمز الدخول (المالك): للمطبخ وعمّال الصالة ----------
const WEAK = /^(\d)\1{5}$|^(123456|654321|012345|543210|123123|112233)$/;
function randomPin() {
  const a = new Uint32Array(1);
  let p = '';
  do { crypto.getRandomValues(a); p = String(a[0] % 1e6).padStart(6, '0'); } while (WEAK.test(p));
  return p;
}
const pinLink = () => new URL(`pin.html?c=${encodeURIComponent(cafe.slug)}`, location.href).href;
function pinForm(emp) {
  const has = pins.get(emp.id);
  const guess = has || (/مطبخ|شيف/.test(emp.job) ? 'kitchen' : /أراكيل|فحم/.test(emp.job) ? 'charcoal' : 'waiter');
  const kinds = Object.entries(PIN_KINDS).filter(([k]) => (k === 'kitchen' ? cafe.modules.kitchen : cafe.modules.orders));
  const m = openModal(`🔢 رمز دخول ${emp.name}`, `<form novalidate>
    <p class="muted" style="margin-bottom:12px">يدخل الموظف من رابط المقهى برمز من ٦ أرقام، دون بريد ولا كلمة مرور. لا يرى إلا شاشة عمله.</p>
    <div class="field"><label for="pin-kind">عمله</label><select class="input" id="pin-kind" name="kind">
      ${kinds.map(([k, l]) => `<option value="${k}" ${k === guess ? 'selected' : ''}>${l}${k === 'kitchen' ? ' (شاشة المطبخ)' : ' (نداءات الطاولات)'}</option>`).join('')}</select></div>
    <div class="field"><label for="pin-val">الرمز (٦ أرقام)</label>
      <div class="row" style="gap:8px;flex-wrap:nowrap"><input class="input num" id="pin-val" name="pin" inputmode="numeric" maxlength="6" dir="ltr" autocomplete="off" value="${randomPin()}">
      <button class="btn" type="button" data-gen>🔀 ولّد</button></div></div>
    ${has ? `<p class="note" style="margin-bottom:12px">لهذا الموظف رمز يعمل الآن (${esc(PIN_KINDS[has])}). الحفظ يستبدله بالرمز الجديد.</p>` : ''}
    <p class="form-error" role="alert"></p>
    <div class="row"><button class="btn btn-add" type="submit">💾 حفظ الرمز</button>
      ${has ? '<button class="btn btn-ghost" type="button" data-pin-off>إلغاء الرمز</button>' : ''}</div>
  </form>`);
  const f = m.body.querySelector('form'), err = $('.form-error', f);
  m.body.querySelector('[data-gen]').addEventListener('click', () => { f.pin.value = randomPin(); });
  m.body.querySelector('[data-pin-off]')?.addEventListener('click', async (e) => {
    if (!await confirmDialog(`إلغاء رمز ${emp.name}؟ يتوقف دخوله بالرمز فوراً.`, 'إلغاء الرمز')) return;
    withBusy(e.target, true);
    const { error } = await sb.rpc('pin_remove', { p_cafe: cafe.id, p_employee: emp.id });
    withBusy(e.target, false);
    if (error) { err.textContent = errText(error); return; }
    m.close(); toast(`أُلغي رمز ${emp.name}`); load();
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pin = f.pin.value.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s/g, '');
    if (!/^\d{6}$/.test(pin)) { err.textContent = 'الرمز ٦ أرقام.'; f.pin.focus(); return; }
    if (WEAK.test(pin)) { err.textContent = 'هذا الرمز سهل التخمين. اضغط «ولّد».'; return; }
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true); err.textContent = '';
    try {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/pin-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session?.access_token || ''}` },
        body: JSON.stringify({ action: 'set', cafe: cafe.id, employee: emp.id, kind: f.kind.value, pin }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || 'تعذّر حفظ الرمز. حاول بعد قليل.');
    } catch (ex) {
      withBusy(btn, false);
      err.textContent = /fetch|network/i.test(ex.message) ? 'تعذّر الاتصال. تأكد من الإنترنت.' : ex.message;
      return;
    }
    m.close(); load();
    pinDone(emp, pin, f.kind.value);
  });
}
/** بعد الحفظ: الرمز والرابط لإرسالهما للموظف */
function pinDone(emp, pin, kind) {
  const link = pinLink();
  const text = `رمز دخولك إلى ${kind === 'kitchen' ? 'شاشة المطبخ' : 'شاشة الصالة'} في ${cafe.name}: ${pin}\nافتح الرابط واكتب الرمز:\n${link}`;
  const m = openModal('✅ حُفظ الرمز', `<p style="margin-bottom:8px">رمز <b>${esc(emp.name)}</b> (${esc(PIN_KINDS[kind])}):</p>
    <p class="pin-big num">${esc(pin)}</p>
    <p class="note" style="margin:10px 0">احفظه أو أرسله الآن: لا يظهر الرمز مرة أخرى. إن نسيه الموظف فاضغط «🔢 رمز» وعيّن رمزاً جديداً.</p>
    <label class="muted" style="font-size:13px">رابط الدخول (واحد لكل موظفي المقهى)</label>
    <div class="pin-share" style="margin:6px 0 14px"><code>${esc(link)}</code><button class="btn btn-sm" type="button" data-copy>📋 نسخ</button></div>
    <div class="row"><button class="btn btn-add" type="button" data-send>📤 إرسال للموظف</button><button class="btn" type="button" data-close>تم</button></div>`);
  m.body.querySelector('[data-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast('نُسخ الرابط ✓'); } catch { toast('انسخ الرابط يدوياً', true); }
  });
  m.body.querySelector('[data-send]').addEventListener('click', async () => {
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  });
}

document.addEventListener('click', async (ev) => {
  if (!root || !root.contains(ev.target)) return;
  const b = ev.target.closest('button');
  if (!b || b.disabled) return;
  if (b.dataset.retry !== undefined) { load(); return; }
  if (b.dataset.add !== undefined) { empForm(); return; }
  if (b.dataset.filter) { filter = b.dataset.filter; render(); return; }
  if (b.dataset.csv !== undefined) { csv(); return; }
  const emp = data?.employees.find((x) => x.id === Number(b.closest('[data-emp]')?.dataset.emp));
  if (emp && b.dataset.pay !== undefined) payForm(emp);
  else if (emp && b.dataset.edit !== undefined) empForm(emp);
  else if (emp && b.dataset.pin !== undefined) pinForm(emp);
  else if (emp && b.dataset.remove !== undefined) {
    if (!await confirmDialog(`حذف ${emp.name} من الرواتب؟ تبقى دفعاته السابقة محفوظة في السجل والمصاريف.`, 'حذف')) return;
    const { error } = await sb.rpc('emp_remove', { p_cafe: cafe.id, p_id: emp.id });
    if (error) toast(errText(error), true); else { toast(`حُذف ${emp.name}`); load(); }
  }
  const pid = Number(b.closest('[data-payment]')?.dataset.payment);
  if (pid && b.dataset.void !== undefined) {
    const p = data.payments.find((x) => x.id === pid);
    const why = await askReason(`إلغاء ${KINDS[p.kind]} ${p.name} (${fmtPrice(p.amount)})`, { label: 'سبب الإلغاء', ok: 'إلغاء الدفعة', danger: true,
      note: p.kind === 'deduction' ? 'يعود الخصم إلى مستحق الموظف.' : 'يُحذف مصروفها من «الصندوق»، ويعود المبلغ إلى الباقي للموظف.' });
    if (!why) return;
    const { error } = await sb.rpc('pay_void', { p_cafe: cafe.id, p_id: pid, p_reason: why });
    if (error) toast(errText(error), true); else { toast('أُلغيت الدفعة'); load(); }
  }
});
document.addEventListener('change', (ev) => {
  if (root?.contains(ev.target) && ev.target.id === 'pr-month' && ev.target.value) { month = ev.target.value; load(); }
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
