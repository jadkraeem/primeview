// =========================================================
// مشترك لبطاقة الولاء: رسم الأختام، رابط بطاقة الزبون ورسالة الواتساب،
// وصندوق «ربط بطاقة» اللي بيطلع بنافذة الدفع.
// =========================================================
import { sb, esc, fmtNum, errText } from '../core.js';
import { withBusy } from './kit.js';

/** رابط بطاقة الزبون: بيفتح منيو المقهى وبيحفظ البطاقة على جواله */
export const cardUrl = (cafe, token) => new URL(`../m/?c=${encodeURIComponent(cafe.slug)}&card=${encodeURIComponent(token)}`, location.href).href;

/** رسالة الواتساب للزبون (wa.me بالرقم الدولي 963) */
export function cardWhatsApp(cafe, card) {
  const msg = `أهلاً${card.name ? ` ${card.name}` : ''} ☕\nهذه بطاقة الولاء الخاصة بك في ${cafe.name}: كل طلب = ختم، و${fmtNum(card.needed)} أختام = ${card.reward}.\nافتحها من هنا واحفظها:\n${cardUrl(cafe, card.token)}`;
  return `https://wa.me/963${String(card.phone).slice(1)}?text=${encodeURIComponent(msg)}`;
}

/** الأختام كدوائر: المعبّاية ذهبية */
export function stampsHTML(card, size = '') {
  const n = Number(card.needed), have = Math.min(Number(card.stamps), n);
  return `<div class="stamps ${size}" role="img" aria-label="${fmtNum(card.stamps)} من ${fmtNum(n)} أختام">${Array.from({ length: n }, (_, i) => `<span class="${i < have ? 'on' : ''}">${i < have ? '☕' : fmtNum(i + 1)}</span>`).join('')}</div>`;
}

export const cardLabel = (c) => c.name || c.phone;

/**
 * صندوق ربط البطاقة داخل نافذة الدفع.
 * box = عنصر فاضي، cafe = المقهى، o = الطلب. بيربط البطاقة بالطلب فوراً (والختم بينحط لحاله لما ينقبض).
 */
export function loyaltyBox(box, cafe, o) {
  const cafeId = cafe.id;
  if (o.card) {
    box.innerHTML = `<p class="loy-linked">🎟️ مربوط ببطاقة <b>${esc(cardLabel(o.card))}</b> · يحصل على ختم عند الدفع</p>`;
    return;
  }
  box.innerHTML = `<div class="field" style="margin-bottom:6px"><label for="pay-loy">🎟️ بطاقة الولاء (رقم جوال الزبون، اختياري)</label>
      <div class="link-row"><input class="input num" id="pay-loy" inputmode="tel" dir="ltr" maxlength="16" placeholder="09xxxxxxxx" value="${esc(o.phone || '')}">
      <button class="btn btn-sm" type="button" data-loy-find>ربط</button></div></div>
    <div data-loy-out></div>`;
  const out = box.querySelector('[data-loy-out]');
  const linked = (c) => { out.innerHTML = `<p class="loy-linked">✓ <b>${esc(cardLabel(c))}</b> · ${fmtNum(c.stamps)}/${fmtNum(c.needed)} ختم، ويحصل على ختم عند الدفع${c.ready ? ' · 🎁 لديه مكافأة جاهزة' : ''}</p>
    <a class="btn btn-sm" href="${esc(cardWhatsApp(cafe, c))}" target="_blank" rel="noopener">📲 أرسل له بطاقته عبر واتساب</a>`; box.querySelector('.field').classList.add('hidden'); };
  const attach = async (c, btn) => {
    withBusy(btn, true);
    const { error } = await sb.rpc('loyalty_attach', { p_cafe: cafeId, p_order: o.id, p_card: c.id });
    withBusy(btn, false);
    if (error) { out.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
    linked(c);
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const phone = box.querySelector('#pay-loy').value;
    if (b.dataset.loyFind !== undefined) {
      withBusy(b, true);
      const { data, error } = await sb.rpc('loyalty_find', { p_cafe: cafeId, p_phone: phone });
      withBusy(b, false);
      if (error) { out.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
      if (data.found === false) {
        out.innerHTML = `<p class="muted" style="font-size:13px;margin-bottom:6px">ليست لديه بطاقة. هل ننشئ له واحدة؟</p>
          <div class="link-row"><input class="input" id="pay-loy-name" maxlength="40" placeholder="اسم الزبون (اختياري)">
          <button class="btn btn-sm btn-add" type="button" data-loy-new>+ بطاقة جديدة</button></div>`;
        return;
      }
      await attach(data, b);
    } else if (b.dataset.loyNew !== undefined) {
      withBusy(b, true);
      const { data, error } = await sb.rpc('loyalty_card_create', { p_cafe: cafeId, p_phone: phone, p_name: box.querySelector('#pay-loy-name').value });
      withBusy(b, false);
      if (error) { out.innerHTML = `<p class="form-error">${esc(errText(error))}</p>`; return; }
      await attach(data, b);
    }
  });
}
