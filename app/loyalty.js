// =========================================================
// تطبيق PrimeView — أداة «بطاقة الولاء» بتصميم ديلي دوز
// البحث عن زبون برقم جواله، بطاقة جديدة، الأختام والمكافأة، إرسال البطاقة عالواتساب أو بكود QR،
// وللإدارة: قائمة الزبائن، سجل الحركات، والإعدادات (كم ختم وشو المكافأة).
// الختم بينحط لحاله لما ينقبض الطلب المربوط بالبطاقة (pv_0009)؛ هون الواجهة بس.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber, registerSW } from './core.js';
import { bootTool, openModal, confirmDialog, withBusy } from './kit/kit.js';
import { onCafeChanges } from './kit/pay-kit.js';
import { qrMatrix, drawQr } from './kit/qr.js';
import { cardUrl, cardWhatsApp, stampsHTML, cardLabel } from './kit/loyalty-kit.js';

let cafe = null, root = null, data = null, tab = null, found = null, q = '';
const boss = () => ['owner', 'manager'].includes(data?.role);
const KIND = { stamp: ['ختم', 'badge-ok'], unstamp: ['استرجاع ختم', 'badge'], redeem: ['مكافأة 🎁', 'badge-gold'], adjust: ['تعديل', 'badge-warn'] };
const REWARDS = ['مشروب مجاني', 'قهوة مجانية', 'حلوى مجانية', 'خصم 50%'];
const fmtWhen = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
const fmtDay = (ts) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'Asia/Damascus', day: 'numeric', month: 'short' }).format(new Date(ts));

async function start() {
  const r = await bootTool({ sb, active: 'loyalty', title: '🎟️ بطاقة الولاء', module: 'loyalty', label: 'بطاقة الولاء' });
  if (!r) return;
  ({ cafe, root } = r);
  $('#top-actions').innerHTML = '<span class="conn" id="conn" title="التحديث اللحظي"></span>';
  root.innerHTML = '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>';
  await load();
  onCafeChanges(cafe.id, () => { if (!document.querySelector('.modal')) load(true); }, { onConn: (s) => { const c = $('#conn'); if (c) c.className = `conn ${s}`; } });
}

let loading = false;
async function load(silent = false) {
  if (loading) return;
  loading = true;
  try {
    const { data: d, error } = await sb.rpc('loyalty_admin', { p_cafe: cafe.id });
    if (error) throw error;
    data = d;
    if (found) {   // حدّث البطاقة المفتوحة
      const { data: c } = await sb.rpc('loyalty_find', { p_cafe: cafe.id, p_phone: found.phone });
      if (c && c.found !== false) found = c;
    }
    if (!silent || !$('[data-body]')) render(); else { renderStats(); renderFound(); renderTab(); }
  } catch (e) {
    if (!data) root.innerHTML = `<div class="state"><h3>تعذّر التحميل</h3><p>${esc(errText(e))}</p></div>`;
    else toast(errText(e), true);
  } finally { loading = false; }
}

function tabs() { return boss() ? [['customers', '👥 الزبائن'], ['moves', '🔄 السجل'], ['settings', '⚙️ الإعدادات']] : [['moves', '🔄 حركات اليوم']]; }
function render() {
  if (!tabs().some(([k]) => k === tab)) tab = tabs()[0][0];
  root.innerHTML = `<div class="page-head"><h2>بطاقة الولاء</h2>
      <div class="row"><button class="btn btn-add" type="button" data-new>+ بطاقة جديدة</button></div></div>
    <p class="muted" data-rule style="margin:-4px 0 12px"></p>
    <form class="panel loy-search" data-find novalidate style="margin-bottom:12px">
      <input class="input num" id="lf-phone" inputmode="tel" dir="ltr" maxlength="16" placeholder="09xxxxxxxx" aria-label="رقم جوال الزبون" title="رقم جوال الزبون" autocomplete="off">
      <button class="btn btn-add" type="submit">🔍 بحث</button>
      <p class="form-error" role="alert" style="flex-basis:100%;margin:0"></p>
    </form>
    <div data-found></div>
    <div class="kpis" data-stats></div>
    <div class="filters" role="tablist" data-tabs></div>
    <div data-body></div>`;
  renderStats(); renderFound(); renderTab();
}

function renderStats() {
  const s = data.settings, st = data.stats;
  $('[data-rule]').innerHTML = `كل طلب مدفوع = ختم${s.min_total ? ` (للطلب بقيمة ${esc(fmtPrice(s.min_total))} فما فوق)` : ''} · <b>${fmtNum(s.needed)} أختام = ${esc(s.reward)}</b>`;
  $('[data-stats]').innerHTML = `
    <div class="kpi gold"><small>بطاقات الزبائن</small><b class="num">${fmtNum(st.cards)}</b></div>
    <div class="kpi"><small>بطاقات جديدة هذا الشهر</small><b class="num">${fmtNum(st.new_month)}</b></div>
    <div class="kpi"><small>أختام هذا الشهر</small><b class="num">${fmtNum(st.stamps_month)}</b></div>
    <div class="kpi"><small>مكافآت هذا الشهر</small><b class="num">${fmtNum(st.rewards_month)}</b></div>
    <div class="kpi ${st.ready ? 'ok' : ''}"><small>مستحقون لمكافأة</small><b class="num">${fmtNum(st.ready)}</b></div>`;
}

// ---------- البطاقة المفتوحة ----------
function renderFound() {
  const box = $('[data-found]');
  if (!found) { box.innerHTML = ''; return; }
  const c = found, left = c.needed - c.stamps;
  box.innerHTML = `<section class="panel loy-card" data-card="${c.id}" style="margin-bottom:14px">
    <header><div><b>${esc(c.name || 'زبون')}</b><div class="muted num" dir="ltr" style="text-align:end">${esc(c.phone)}</div></div>
      <div class="row" style="gap:6px">${boss() ? '<button class="btn btn-sm" type="button" data-edit>✏️ تعديل</button><button class="btn btn-sm" type="button" data-adjust>± أختام</button>' : ''}
        <button class="btn btn-sm btn-ghost" type="button" data-close-card aria-label="إغلاق البطاقة">✕</button></div></header>
    ${stampsHTML(c)}
    ${c.ready ? `<div class="loy-reward">🎁 لديه مكافأة جاهزة: ${esc(c.reward)}</div>
      <button class="btn btn-gold" type="button" data-redeem>تسليم المكافأة 🎁</button>`
      : `<p><b class="num">${fmtNum(c.stamps)}</b> من <b class="num">${fmtNum(c.needed)}</b> · يحتاج إلى <b class="num">${fmtNum(left)}</b> ${left === 1 ? 'ختم' : 'أختام'} للحصول على ${esc(c.reward)}</p>`}
    <p class="muted" style="font-size:13px">حصل على ${fmtNum(c.rewards)} ${c.rewards === 1 ? 'مكافأة' : 'مكافآت'} · مجموع أختامه ${fmtNum(c.earned)} · آخر حركة ${esc(fmtDay(c.last_at))}</p>
    <div class="row">
      <a class="btn btn-sm btn-add" href="${esc(cardWhatsApp(cafe, c))}" target="_blank" rel="noopener">📲 إرسال البطاقة عبر واتساب</a>
      <button class="btn btn-sm" type="button" data-qr>▦ رمز QR للزبون</button>
      <button class="btn btn-sm" type="button" data-copy>نسخ الرابط</button>
    </div>
  </section>`;
}

async function find(phone) {
  const f = $('[data-find]'), err = $('.form-error', f), btn = f.querySelector('[type=submit]');
  err.textContent = '';
  withBusy(btn, true);
  const { data: c, error } = await sb.rpc('loyalty_find', { p_cafe: cafe.id, p_phone: phone });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  if (c.found === false) { found = null; renderFound(); newCard(phone); return; }
  found = c; renderFound();
}

function newCard(phone = '') {
  const md = openModal('🎟️ بطاقة جديدة', `<form novalidate>
    ${phone ? '<p class="note" style="margin-bottom:12px">لا توجد بطاقة لهذا الرقم بعد.</p>' : ''}
    <div class="field"><label for="nc-phone">رقم الجوال</label><input class="input num" id="nc-phone" inputmode="tel" dir="ltr" maxlength="16" placeholder="09xxxxxxxx" value="${esc(phone)}"></div>
    <div class="field"><label for="nc-name">الاسم (اختياري)</label><input class="input" id="nc-name" maxlength="40" placeholder="مثلاً: أحمد"></div>
    <p class="muted" style="font-size:13px;margin-bottom:10px">بعد إنشائها، أرسل إليه رابط بطاقته عبر واتساب أو اطلب منه مسح الرمز، ليرى أختامه من جواله.</p>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">+ إنشاء البطاقة</button></form>`);
  const f = md.body.querySelector('form');
  f.querySelector(phone ? '#nc-name' : '#nc-phone').focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data: c, error } = await sb.rpc('loyalty_card_create', { p_cafe: cafe.id, p_phone: f.querySelector('#nc-phone').value, p_name: f.querySelector('#nc-name').value });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    md.close(); found = c; toast('أُنشئت البطاقة ✓'); load(true);
    $('[data-found]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

function editCard() {
  const c = found;
  const md = openModal(`تعديل بطاقة ${cardLabel(c)}`, `<form novalidate>
    <div class="field"><label for="ec-name">الاسم</label><input class="input" id="ec-name" maxlength="40" value="${esc(c.name)}"></div>
    <div class="field"><label for="ec-phone">رقم الجوال</label><input class="input num" id="ec-phone" inputmode="tel" dir="ltr" maxlength="16" value="${esc(c.phone)}"></div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">💾 حفظ</button></form>`);
  const f = md.body.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data: n, error } = await sb.rpc('loyalty_card_update', { p_cafe: cafe.id, p_card: c.id, p_name: f.querySelector('#ec-name').value, p_phone: f.querySelector('#ec-phone').value });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    md.close(); found = n; toast('حُفظ ✓'); load(true);
  });
}

function adjust() {
  const c = found;
  let delta = 1;
  const md = openModal(`± أختام ${cardLabel(c)}`, `<form novalidate>
    <p class="muted" style="margin-bottom:10px">لديه الآن <b class="num">${fmtNum(c.stamps)}</b> ${c.stamps === 1 ? 'ختم' : 'أختام'}. للتصحيح أو الهدايا فقط: يُضاف الختم العادي تلقائياً مع الدفع.</p>
    <div class="seg seg-wide" data-deltas style="margin-bottom:12px">${[-2, -1, 1, 2, 3].map((d) => `<button type="button" data-d="${d}" class="${d === delta ? 'on' : ''}"><span class="num" dir="ltr">${d > 0 ? '+' : '−'}${Math.abs(d)}</span></button>`).join('')}</div>
    <div class="field"><label for="ad-why">السبب</label><input class="input" id="ad-why" maxlength="200" placeholder="مثلاً: نسينا ربط طلبه، هدية افتتاح"></div>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit" style="width:100%">💾 حفظ</button></form>`);
  const f = md.body.querySelector('form');
  md.body.querySelector('[data-deltas]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-d]'); if (!b) return;
    delta = Number(b.dataset.d); md.body.querySelectorAll('[data-d]').forEach((x) => x.classList.toggle('on', x === b));
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('[type=submit]');
    withBusy(btn, true);
    const { data: n, error } = await sb.rpc('loyalty_adjust', { p_cafe: cafe.id, p_card: c.id, p_delta: delta, p_note: f.querySelector('#ad-why').value });
    withBusy(btn, false);
    if (error) { $('.form-error', f).textContent = errText(error); return; }
    md.close(); found = n; toast('حُفظ ✓'); load(true);
  });
}

async function redeem(btn) {
  const c = found;
  if (!await confirmDialog(`تسليم «${c.reward}» إلى ${cardLabel(c)}؟ سيُخصم من بطاقته ${fmtNum(c.needed)} أختام.`, 'تسليم المكافأة', false)) return;
  withBusy(btn, true);
  const { data: n, error } = await sb.rpc('loyalty_redeem', { p_cafe: cafe.id, p_card: c.id });
  withBusy(btn, false);
  if (error) { toast(errText(error), true); return; }
  found = n; toast(`🎁 بالهناء! سُلّمت المكافأة`); load(true);
}

function showQr() {
  const url = cardUrl(cafe, found.token);
  const md = openModal(`بطاقة ${cardLabel(found)}`, `<div style="text-align:center">
    <p class="muted" style="margin-bottom:12px">اطلب من الزبون مسح الرمز بكاميرا جواله، فتُفتح بطاقته وتُحفظ لديه.</p>
    <canvas width="260" height="260" data-qrc style="background:#fff;border-radius:12px;padding:10px;max-width:100%" role="img" aria-label="رمز QR لبطاقة الزبون"></canvas></div>`);
  drawQr(md.body.querySelector('[data-qrc]').getContext('2d'), qrMatrix(url), 0, 0, 260);
}

// ---------- التبويبات ----------
function renderTab() {
  $('[data-tabs]').innerHTML = tabs().map(([k, l]) => `<button class="btn btn-sm${tab === k ? ' on' : ''}" type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}">${l}</button>`).join('');
  ({ customers: renderCustomers, moves: renderMoves, settings: renderSettings })[tab]();
}

function renderCustomers() {
  const body = $('[data-body]');
  if (!data.cards.length) {
    body.innerHTML = `<div class="state"><div style="font-size:40px">🎟️</div><h3>لا توجد بطاقات بعد</h3>
      <p>أنشئ بطاقة لأول زبون من «+ بطاقة جديدة»، أو من نافذة الدفع في الطلبات: اكتب رقمه واضغط «ربط».</p></div>`;
    return;
  }
  const list = data.cards.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  const keep = document.activeElement?.matches?.('[data-q]');
  body.innerHTML = `<input class="input" type="search" data-q placeholder="ابحث بالاسم أو الرقم…" aria-label="ابحث عن زبون" value="${esc(q)}" style="margin-bottom:12px;max-width:320px">
    <div class="table-wrap"><table class="data"><thead><tr><th>الزبون</th><th>الأختام</th><th>مكافآت</th><th>آخر حركة</th><th></th></tr></thead><tbody>
    ${list.map((c) => `<tr data-row="${c.id}"><td class="wrap"><b>${esc(c.name || 'زبون')}</b><br><small class="muted num" dir="ltr">${esc(c.phone)}</small></td>
      <td><div class="row" style="gap:8px;flex-wrap:nowrap">${stampsHTML(c, 'sm')}<span class="num">${fmtNum(c.stamps)}/${fmtNum(c.needed)}</span>${c.ready ? '<span class="badge badge-ok">🎁 جاهز</span>' : ''}</div></td>
      <td class="num">${fmtNum(c.rewards)}</td><td class="num muted">${esc(fmtDay(c.last_at))}</td>
      <td><button class="btn btn-sm" type="button" data-open="${c.id}">فتح</button></td></tr>`).join('')}
    </tbody></table></div>
    ${list.length ? '' : '<p class="muted" style="margin-top:10px">لا يوجد زبون بهذا الاسم أو الرقم.</p>'}`;
  if (keep) { const i = $('[data-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}

function renderMoves() {
  const body = $('[data-body]');
  if (!data.moves.length) { body.innerHTML = `<div class="state"><h3>لا توجد حركات${boss() ? '' : ' اليوم'}</h3><p>تظهر هنا الأختام والمكافآت.</p></div>`; return; }
  body.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr><th>الوقت</th><th>الزبون</th><th>الحركة</th><th>الأختام</th><th>ملاحظة</th><th>الموظف</th></tr></thead><tbody>
    ${data.moves.map((m) => { const [kl, kc] = KIND[m.kind] || [m.kind, 'badge']; return `<tr>
      <td class="num muted">${esc(fmtWhen(m.at))}</td><td class="wrap"><b>${esc(m.card || 'زبون')}</b><br><small class="muted num" dir="ltr">${esc(m.phone)}</small></td>
      <td><span class="badge ${kc}">${kl}</span></td>
      <td class="num pct-text ${m.delta >= 0 ? 'ok' : 'danger'}" dir="ltr" style="text-align:end">${m.delta > 0 ? '+' : '−'}${fmtNum(Math.abs(m.delta))}</td>
      <td class="wrap muted">${esc(m.note)}</td><td class="muted">${esc(m.by)}</td></tr>`; }).join('')}
    </tbody></table></div>`;
}

function renderSettings() {
  const s = data.settings;
  $('[data-body]').innerHTML = `<form class="panel" data-settings novalidate style="max-width:560px;display:grid;gap:4px">
    <div class="field"><label for="ls-needed">كم ختماً للمكافأة؟</label>
      <div class="seg seg-wide" data-needed>${[5, 6, 8, 10, 12].map((n) => `<button type="button" data-n="${n}" class="${n === s.needed ? 'on' : ''}"><span class="num">${n}</span></button>`).join('')}</div>
      <input class="input num" id="ls-needed" inputmode="numeric" dir="ltr" value="${s.needed}" style="margin-top:8px;max-width:120px" aria-label="عدد الأختام"></div>
    <div class="field"><label for="ls-reward">ما المكافأة؟</label><input class="input" id="ls-reward" maxlength="60" value="${esc(s.reward)}">
      <div class="chips" style="justify-content:flex-start;margin-top:6px">${REWARDS.map((r) => `<button class="btn btn-sm" type="button" data-rw="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>
    <div class="field"><label for="ls-min">أقل قيمة للطلب ليستحق ختماً (0 = أي طلب)</label><input class="input num" id="ls-min" inputmode="numeric" dir="ltr" value="${esc(fmtNum(s.min_total))}" style="max-width:200px"></div>
    <p class="muted" style="font-size:13px;margin:4px 0 10px">يُضاف الختم تلقائياً عند دفع طلب مرتبط ببطاقة: من نافذة الدفع، أو إذا طلب الزبون من المنيو وبطاقته مفتوحة، أو طلب سفرياً برقم جوال له بطاقة. إذا أُلغي الطلب أو أُلغي الدفع، يُسترجع الختم.</p>
    <p class="form-error" role="alert"></p>
    <button class="btn btn-add" type="submit">💾 حفظ الإعدادات</button></form>`;
}

async function saveSettings(f) {
  const err = $('.form-error', f), needed = parseNumber(f.querySelector('#ls-needed').value), min = parseNumber(f.querySelector('#ls-min').value || '0');
  if (needed === null || needed < 3 || needed > 20) { err.textContent = 'عدد الأختام من 3 إلى 20.'; return; }
  if (min === null) { err.textContent = 'يجب أن تكون أقل قيمة رقماً.'; return; }
  const btn = f.querySelector('[type=submit]');
  withBusy(btn, true);
  const { error } = await sb.rpc('loyalty_settings_save', { p_cafe: cafe.id, p_needed: needed, p_reward: f.querySelector('#ls-reward').value, p_min_total: min });
  withBusy(btn, false);
  if (error) { err.textContent = errText(error); return; }
  toast('حُفظت الإعدادات ✓'); load(true);
}

// ---------- الأحداث ----------
document.addEventListener('submit', (e) => {
  if (!root || !root.contains(e.target)) return;
  e.preventDefault();
  if (e.target.matches('[data-find]')) find($('#lf-phone').value);
  else if (e.target.matches('[data-settings]')) saveSettings(e.target);
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); renderCustomers(); }
});
document.addEventListener('click', async (e) => {
  if (!root || !root.contains(e.target)) return;
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.tab) { tab = d.tab; renderTab(); }
  else if (d.new !== undefined) newCard();
  else if (d.open) { found = data.cards.find((c) => String(c.id) === d.open); renderFound(); $('[data-found]').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
  else if (d.closeCard !== undefined) { found = null; renderFound(); }
  else if (d.edit !== undefined) editCard();
  else if (d.adjust !== undefined) adjust();
  else if (d.redeem !== undefined) redeem(b);
  else if (d.qr !== undefined) showQr();
  else if (d.copy !== undefined) { try { await navigator.clipboard.writeText(cardUrl(cafe, found.token)); toast('نُسخ الرابط ✓'); } catch { toast('تعذّر النسخ. استخدم زر واتساب.', true); } }
  else if (d.n) { $('#ls-needed').value = d.n; b.parentElement.querySelectorAll('[data-n]').forEach((x) => x.classList.toggle('on', x === b)); }
  else if (d.rw) { $('#ls-reward').value = d.rw; }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'ls-needed') document.querySelectorAll('[data-n]').forEach((x) => x.classList.toggle('on', x.dataset.n === e.target.value.trim()));
});

registerSW();
start().catch(() => toast('تعذّر التحميل. تأكد من الإنترنت.', true));
