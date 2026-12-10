// =========================================================
// مشترك للمحاسبة: نافذة الدفع (كاش/بطاقة/تحويل مع حساب الباقي)،
// وإشارة «تغيّر شي» اللحظية للصندوق، وطرق الدفع بالعربي.
// =========================================================
import { sb, esc, fmtNum, fmtPrice, parseNumber, errText } from '../core.js';
import { openModal, withBusy } from './kit.js';
import { loyaltyBox } from './loyalty-kit.js';

export const METHODS = { cash: '💵 كاش', card: '💳 بطاقة', transfer: '📲 تحويل' };

const PRINT_KEY = 'pv-pay-print';   // «اطبع الفاتورة بعد الدفع» محفوظة لكل جهاز
const printAfter = () => { try { return localStorage.getItem(PRINT_KEY) === '1'; } catch { return false; } };

/** نافذة الدفع على طلب. بترجع الطلب بعد الدفع (+ got/change للفاتورة، و print إذا بدّه يطبع) أو null إذا انسكّرت.
 *  cafe = المقهى (إذا بطاقة الولاء مفعّلة بيطلع صندوق ربط البطاقة) */
export function payDialog(cafe, o) {
  const cafeId = cafe.id;
  return new Promise((resolve) => {
    let method = 'cash', done = false;
    const total = Number(o.total);
    // أزرار سريعة: المبلغ نفسه وأقرب فئات أكبر منه
    const quick = [...new Set([total, ...[5000, 10000, 25000, 50000].map((s) => Math.ceil(total / s) * s)])].filter((x) => x >= total).slice(0, 4);
    const m = openModal(`دفع الطلب #${o.no}`, `
      <p class="pay-total num">${esc(fmtPrice(total))}</p>
      <div class="seg seg-wide" data-methods style="margin-bottom:14px">${Object.entries(METHODS).map(([k, l]) => `<button type="button" data-m="${k}" class="${k === method ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div data-cash>
        <div class="field"><label for="pay-got">المبلغ اللي استلمته (اختياري، لحساب الباقي)</label>
          <input class="input num" id="pay-got" inputmode="numeric" dir="ltr" placeholder="${esc(fmtNum(total))}"></div>
        <div class="pay-quick">${quick.map((q) => `<button class="btn btn-sm" type="button" data-q="${q}">${esc(fmtNum(q))}</button>`).join('')}</div>
        <div class="pay-change hidden" data-change></div>
      </div>
      ${cafe.modules?.loyalty ? '<div class="loy-box" data-loy></div>' : ''}
      ${cafe.role !== 'kitchen' ? `<label class="check" style="margin:4px 0 8px"><input type="checkbox" data-print ${printAfter() ? 'checked' : ''}> 🖨️ اطبع الفاتورة بعد الدفع</label>` : ''}
      <p class="form-error" role="alert"></p>
      <button class="btn btn-add" type="button" data-pay style="width:100%;margin-top:6px">تأكيد الدفع ✓</button>`);
    const B = (s) => m.body.querySelector(s);
    if (B('[data-loy]')) loyaltyBox(B('[data-loy]'), cafe, o);
    const change = () => {
      const got = parseNumber(B('#pay-got').value), box = B('[data-change]');
      if (got === null || method !== 'cash') { box.classList.add('hidden'); return; }
      box.classList.remove('hidden');
      box.classList.toggle('bad', got < total);
      box.textContent = got < total ? `ناقص ${fmtPrice(total - got)}` : `الباقي للزبون: ${fmtPrice(got - total)}`;
    };
    B('#pay-got').addEventListener('input', change);
    m.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.m) {
        method = b.dataset.m;
        m.body.querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === b));
        B('[data-cash]').classList.toggle('hidden', method !== 'cash');
      } else if (b.dataset.q) { B('#pay-got').value = fmtNum(Number(b.dataset.q)); change(); }
      else if (b.dataset.pay !== undefined) {
        const got = parseNumber(B('#pay-got').value);
        if (method === 'cash' && got !== null && got < total) { B('.form-error').textContent = 'المبلغ المستلم أقل من المطلوب.'; return; }
        withBusy(b, true);
        const { data, error } = await sb.rpc('order_pay', { p_cafe: cafeId, p_id: o.id, p_method: method });
        withBusy(b, false);
        if (error) { B('.form-error').textContent = errText(error); return; }
        const print = !!B('[data-print]')?.checked;
        try { localStorage.setItem(PRINT_KEY, print ? '1' : '0'); } catch { /* تجاهل */ }
        const paidCash = method === 'cash' && got !== null;
        done = true; resolve({ ...data, got: paidCash ? got : null, change: paidCash ? got - total : null, print }); m.close();
      }
    });
    new MutationObserver((_, ob) => { if (!m.root.isConnected) { ob.disconnect(); if (!done) resolve(null); } }).observe(document.body, { childList: true });
  });
}

/** إشارة لحظية «تغيّر شي بالمقهى» (طلبات، دفع، وردية، مصروف) + تحديث احتياطي */
export function onCafeChanges(cafeId, load, { onConn, every = 30000 } = {}) {
  let timer = null, ready = false;
  const soon = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
  const ch = sb.channel(`orders:${cafeId}`).on('broadcast', { event: 'changed' }, soon)
    .subscribe((s) => {
      onConn?.(s === 'SUBSCRIBED' ? 'on' : s === 'CLOSED' || s === 'CHANNEL_ERROR' || s === 'TIMED_OUT' ? 'off' : '');
      if (s === 'SUBSCRIBED') { if (ready) soon(); ready = true; }
    });
  const poll = setInterval(load, every);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
  return { stop: () => { clearInterval(poll); sb.removeChannel(ch); } };
}
