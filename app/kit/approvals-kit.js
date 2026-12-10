// =========================================================
// مشترك للموافقات وسجل التتبع:
// - قاعدة «لحاله أو بموافقة» (نفس اللي بالقاعدة pv_0012؛ القاعدة هي الحكم الأخير).
// - نافذة «اكتب السبب»، ونافذة تعديل الطلب، وإرسال طلب موافقة.
// - زر «الموافقات» بالشريط العلوي للمالك والمدير، مع تنبيه لما يجي طلب جديد.
// =========================================================
import { sb, $, esc, toast, errText, fmtNum, fmtPrice, parseNumber } from '../core.js';
import { openModal, withBusy } from './kit.js';
import { beep } from './orders-kit.js';

const MIN15 = 15 * 60 * 1000;
export const isBoss = (cafe) => ['owner', 'manager'].includes(cafe.role);
/** الكاشير بيلغي/بيعدّل لحاله: خلال ربع ساعة، ما انقبض، ما انطبعت فاتورته، ولسا ما صار جاهز */
export const orderDirect = (o) => !o.paid && !o.printed_at && ['new', 'preparing'].includes(o.status) && Date.now() - new Date(o.created_at) < MIN15;
/** الكاشير بيعدّل/بيحذف مصروفه هو لحاله خلال ربع ساعة */
export const expenseDirect = (e) => !!e.mine && Date.now() - new Date(e.at) < MIN15;
export const KIND_LABEL = { order_cancel: 'إلغاء طلب', order_edit: 'تعديل طلب', expense_edit: 'تعديل مصروف', expense_delete: 'حذف مصروف' };

/** نافذة «اكتب السبب». بترجع النص، أو null إذا انسكّرت */
export function askReason(title, { label = 'السبب', ok = 'إرسال للموافقة', note = '', danger = false, optional = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal(title, `<form novalidate>
      ${note ? `<p class="note">${note}</p>` : ''}
      <div class="field"><label for="rs-text">${esc(label)}${optional ? ' (اختياري)' : ''}</label>
        <input class="input" id="rs-text" name="reason" maxlength="${optional ? 120 : 200}" ${optional ? '' : 'required'} placeholder="مثلاً: غيّر الزبون رأيه"></div>
      <p class="form-error" role="alert"></p>
      <div class="row"><button class="btn ${danger ? 'btn-red' : 'btn-add'}" type="submit">${esc(ok)}</button>
        <button class="btn" type="button" data-close>رجوع</button></div></form>`);
    const f = m.body.querySelector('form');
    const finish = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = f.reason.value.trim();
      if (!optional && v.length < 3) { $('.form-error', f).textContent = 'اكتب السبب (3 أحرف على الأقل).'; f.reason.focus(); return; }
      finish(v);
    });
    setTimeout(() => f.reason.focus(), 50);
    new MutationObserver((_, ob) => { if (!m.root.isConnected) { ob.disconnect(); finish(null); } }).observe(document.body, { childList: true });
  });
}

/** طلب موافقة. بيرجّع الطلب أو null */
export async function requestApproval(cafeId, kind, target, payload, reason) {
  const { data, error } = await sb.rpc('request_create', { p_cafe: cafeId, p_kind: kind, p_target: target, p_payload: payload || {}, p_reason: reason });
  if (error) { toast(errText(error), true); return null; }
  toast('أُرسل الطلب إلى المالك والمدير، ولن يتغير شيء حتى يوافقا ✓');
  return data;
}

// ---------- تعديل الطلب ----------
let menuCache = null;
/** نافذة تعديل الطلب. بترجع الطلب بعد التعديل، أو true إذا انبعت للموافقة، أو null */
export function editOrderDialog(cafe, o) {
  return new Promise((resolve) => {
    const direct = isBoss(cafe) || orderDirect(o);
    const lines = o.lines.map((l) => ({ ...l, orig: { qty: l.qty, note: l.note || '' }, note: l.note || '' }));
    const added = [];   // {item, name, price, qty, note}
    let q = '', done = false;
    const m = openModal(`✏️ تعديل الطلب #${o.no}`, '<div class="state"><div class="spinner"></div>جارٍ التحميل…</div>', { wide: true });
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    new MutationObserver((_, ob) => { if (!m.root.isConnected) { ob.disconnect(); finish(null); } }).observe(document.body, { childList: true });
    const B = (s) => m.body.querySelector(s);
    const total = () => lines.reduce((a, l) => a + l.price * l.qty, 0) + added.reduce((a, x) => a + x.price * x.qty, 0);
    (async () => {
      if (!menuCache) {
        const { data, error } = await sb.rpc('menu_admin', { p_cafe: cafe.id });
        if (error) { m.body.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
        menuCache = data;
      }
      m.body.innerHTML = `
        ${direct ? '' : '<p class="note">⏳ مضى على هذا الطلب أكثر من ربع ساعة، أو طُبعت فاتورته، أو أصبح جاهزاً: يُرسل التعديل إلى المالك أو المدير، ولن يتغير شيء حتى يوافق أحدهما.</p>'}
        <div data-lines class="edit-lines"></div>
        <details class="edit-add"><summary class="btn btn-sm">+ أضف صنفاً</summary>
          <input class="input" type="search" data-q placeholder="ابحث عن صنف…" aria-label="ابحث عن صنف" style="margin:10px 0">
          <div class="pos-tiles" data-tiles style="max-height:30vh;overflow:auto"></div></details>
        <div class="row edit-total"><span>الإجمالي</span><span class="num">${esc(fmtPrice(o.total))} ← <b data-total></b></span></div>
        <div class="field" style="margin-top:10px"><label for="ed-why">سبب التعديل${direct ? ' (اختياري)' : ''}</label>
          <input class="input" id="ed-why" maxlength="200" placeholder="مثلاً: أضاف الزبون صنفاً"></div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-add" type="button" data-save style="width:100%">${direct ? '💾 حفظ التعديل' : '📨 إرسال للموافقة'}</button>`;
      paint();
    })();
    function paint() {
      B('[data-lines]').innerHTML = lines.map((l, i) => `<div class="edit-line${l.qty ? '' : ' removed'}" data-i="${i}">
          <div class="el-head"><b>${esc(l.name)}</b><span class="num muted">${l.qty ? esc(fmtPrice(l.price * l.qty)) : 'محذوف'}</span></div>
          <div class="el-ctrl">
            <div class="el-qty"><button class="btn btn-sm btn-icon" type="button" data-dq="-1" aria-label="أنقص">−</button><b class="num">${fmtNum(l.qty)}</b>
              <button class="btn btn-sm btn-icon" type="button" data-dq="1" aria-label="زد">+</button></div>
            ${l.qty ? '<button class="btn btn-sm btn-ghost" type="button" data-rm aria-label="احذف الصنف">🗑️ احذف</button>' : '<button class="btn btn-sm" type="button" data-back>استرجاع</button>'}
          </div>
          ${l.qty ? `<input class="input el-note" data-note maxlength="200" placeholder="ملاحظة (اختياري)" value="${esc(l.note)}" aria-label="ملاحظة ${esc(l.name)}">` : ''}</div>`).join('')
        + added.map((x, i) => `<div class="edit-line added" data-a="${i}"><div class="el-head"><b>+ ${esc(x.name)}</b><span class="num muted">${esc(fmtPrice(x.price * x.qty))}</span></div>
          <div class="el-ctrl"><div class="el-qty"><button class="btn btn-sm btn-icon" type="button" data-aq="-1" aria-label="أنقص">−</button><b class="num">${fmtNum(x.qty)}</b>
            <button class="btn btn-sm btn-icon" type="button" data-aq="1" aria-label="زد">+</button></div></div></div>`).join('');
      B('[data-total]').textContent = fmtPrice(total());
      const items = (menuCache?.items || []).filter((it) => it.available && (!q || it.name.toLowerCase().includes(q)));
      B('[data-tiles]').innerHTML = items.map((it) => `<button class="pos-tile" type="button" data-add="${it.id}"><b>${esc(it.name)}</b><small class="num">${esc(fmtPrice(it.offer_price ?? it.price))}</small></button>`).join('')
        || '<p class="muted">لا توجد أصناف متوفرة بهذا الاسم.</p>';
    }
    m.body.addEventListener('input', (e) => {
      if (e.target.matches('[data-q]')) { q = e.target.value.trim().toLowerCase(); paint(); return; }
      if (e.target.matches('[data-note]')) lines[Number(e.target.closest('[data-i]').dataset.i)].note = e.target.value;
    });
    m.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const row = b.closest('[data-i]'), arow = b.closest('[data-a]');
      if (row) {
        const l = lines[Number(row.dataset.i)];
        if (b.dataset.dq) l.qty = Math.min(50, Math.max(0, l.qty + Number(b.dataset.dq)));
        else if (b.dataset.rm !== undefined) l.qty = 0;
        else if (b.dataset.back !== undefined) l.qty = l.orig.qty;
        paint(); return;
      }
      if (arow && b.dataset.aq) {
        const i = Number(arow.dataset.a), x = added[i];
        x.qty += Number(b.dataset.aq);
        if (x.qty < 1) added.splice(i, 1); else x.qty = Math.min(50, x.qty);
        paint(); return;
      }
      if (b.dataset.add) {
        const it = menuCache.items.find((x) => x.id === Number(b.dataset.add));
        const ex = added.find((x) => x.item === it.id);
        if (ex) ex.qty = Math.min(50, ex.qty + 1); else added.push({ item: it.id, name: it.name, price: it.offer_price ?? it.price, qty: 1, note: '' });
        paint(); return;
      }
      if (b.dataset.save === undefined) return;
      const err = B('.form-error'), why = B('#ed-why').value.trim();
      err.textContent = '';
      const ops = { lines: [], add: added.map((x) => ({ item: x.item, qty: x.qty, note: x.note })) };
      lines.forEach((l) => {
        const ch = {};
        if (l.qty !== l.orig.qty) ch.qty = l.qty;
        if (l.qty && l.note.trim() !== l.orig.note) ch.note = l.note.trim();
        if (Object.keys(ch).length) ops.lines.push({ id: l.id, ...ch });
      });
      if (!ops.lines.length && !ops.add.length) { err.textContent = 'لم تغيّر شيئاً.'; return; }
      if (!lines.some((l) => l.qty) && !added.length) { err.textContent = 'لا يمكن أن يبقى الطلب فارغاً. لإلغائه استخدم «إلغاء».'; return; }
      if (!direct && why.length < 3) { err.textContent = 'اكتب سبب التعديل (3 أحرف على الأقل).'; B('#ed-why').focus(); return; }
      withBusy(b, true);
      if (direct) {
        const { data, error } = await sb.rpc('order_edit', { p_cafe: cafe.id, p_id: o.id, p_ops: ops, p_reason: why });
        withBusy(b, false);
        if (error) { err.textContent = errText(error); return; }
        toast(`عُدّل الطلب #${o.no} ✓${data.ticket_at ? '' : ' · اطبع ورقة مطبخ جديدة'}`);
        finish(data); m.close();
      } else {
        const { error } = await sb.rpc('request_create', { p_cafe: cafe.id, p_kind: 'order_edit', p_target: o.id, p_payload: ops, p_reason: why });
        withBusy(b, false);
        if (error) { err.textContent = errText(error); return; }
        toast('أُرسل التعديل إلى المالك والمدير، ولن يتغير شيء حتى يوافقا ✓');
        finish(true); m.close();
      }
    });
  });
}

// ---------- تعديل مصروف ----------
/** نافذة تعديل مصروف (المبلغ والنوع والملاحظة). بترجع true إذا تغيّر أو انبعت */
export function editExpenseDialog(cafe, e, cats) {
  return new Promise((resolve) => {
    const direct = isBoss(cafe) || expenseDirect(e);
    let done = false;
    const m = openModal('✏️ تعديل مصروف', `<form novalidate>
      ${direct ? '' : '<p class="note">⏳ يُرسل التعديل إلى المالك أو المدير، ولن يتغير شيء حتى يوافق أحدهما.</p>'}
      <div class="field"><label for="xe-amount">المبلغ</label><input class="input num" id="xe-amount" name="amount" inputmode="numeric" dir="ltr" value="${esc(fmtNum(e.amount))}"></div>
      <div class="field"><label for="xe-cat">النوع</label><input class="input" id="xe-cat" name="cat" maxlength="40" value="${esc(e.category)}" list="xe-cats">
        <datalist id="xe-cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div class="field"><label for="xe-note">ملاحظة</label><input class="input" id="xe-note" name="note" maxlength="200" value="${esc(e.note || '')}"></div>
      ${direct ? '' : '<div class="field"><label for="xe-why">سبب التعديل</label><input class="input" id="xe-why" name="why" maxlength="200" placeholder="مثلاً: خطأ في المبلغ"></div>'}
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="submit" style="width:100%">${direct ? '💾 حفظ' : '📨 إرسال للموافقة'}</button></form>`);
    const f = m.body.querySelector('form');
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    new MutationObserver((_, ob) => { if (!m.root.isConnected) { ob.disconnect(); finish(false); } }).observe(document.body, { childList: true });
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('.form-error', f), amount = parseNumber(f.amount.value), cat = f.cat.value.trim(), note = f.note.value.trim();
      if (!amount) { err.textContent = 'اكتب المبلغ.'; f.amount.focus(); return; }
      if (!cat) { err.textContent = 'اكتب نوع المصروف.'; f.cat.focus(); return; }
      if (amount === Number(e.amount) && cat === e.category && note === (e.note || '')) { err.textContent = 'لم تغيّر شيئاً.'; return; }
      const why = f.why?.value.trim() || '';
      if (!direct && why.length < 3) { err.textContent = 'اكتب سبب التعديل (3 أحرف على الأقل).'; f.why.focus(); return; }
      const btn = f.querySelector('[type=submit]');
      withBusy(btn, true);
      const { error } = direct
        ? await sb.rpc('expense_edit', { p_cafe: cafe.id, p_id: e.id, p_amount: amount, p_category: cat, p_note: note })
        : await sb.rpc('request_create', { p_cafe: cafe.id, p_kind: 'expense_edit', p_target: e.id, p_payload: { amount, category: cat, note }, p_reason: why });
      withBusy(btn, false);
      if (error) { err.textContent = errText(error); return; }
      toast(direct ? 'عُدّل المصروف ✓' : 'أُرسل التعديل إلى المالك والمدير ✓');
      finish(true); m.close();
    });
  });
}

// ---------- طلبات الموافقة الناطرة ----------
/** بيجيب الطلبات الناطرة (للمالك والمدير: الكل، للكاشير: طلباته). بيرجّع [] إذا ما في صلاحية */
export async function pendingRequests(cafeId) {
  const { data, error } = await sb.rpc('requests_list', { p_cafe: cafeId, p_pending_only: true });
  return error ? [] : data.rows.filter((r) => r.status === 'pending');
}

/** زر «الموافقات» بالشريط العلوي للمالك والمدير: بيبيّن العدد، وبيعمل صوت لما يجي طلب جديد */
export function approvalsBadge(cafe, host) {
  if (!isBoss(cafe) || !host) return { refresh: () => {} };
  const a = document.createElement('a');
  a.className = 'btn btn-sm hidden';
  a.href = 'approvals.html';
  host.prepend(a);
  let last = null;
  async function refresh() {
    const rows = await pendingRequests(cafe.id);
    const n = rows.length;
    a.classList.toggle('hidden', !n);
    a.classList.toggle('btn-gold', n > 0);
    a.textContent = `🔔 موافقات ${fmtNum(n)}`;
    a.setAttribute('aria-label', `${n} طلب موافقة بالانتظار`);
    if (last !== null && n > last) { beep(2); toast(`طلب موافقة جديد من ${rows[0]?.by || 'موظف'}`); }
    last = n;
  }
  refresh();
  setInterval(refresh, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  return { refresh };
}
