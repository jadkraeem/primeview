import{html as s,money as n,fmtDateTime as i}from"../common.js";import{orderPlace as d}from"../orders-feed.js";const t={cash:"كاش",card:"بطاقة"};export function receiptTpl(a,e){return s`<div class="receipt">
    <h2>${e?.cafe_name||"Mr Black"}</h2>
    ${e?.address?s`<div style="text-align:center;font-size:11px">${e.address}</div>`:""}
    ${e?.phone?s`<div style="text-align:center;font-size:11px">${e.phone}</div>`:""}
    <hr>
    <div class="r-line"><span>فاتورة #${a.id}</span><span>${d(a)}</span></div>
    <div class="r-line"><span>${i(a.created_at)}</span></div>
    <hr>
    ${(a.order_items||[]).map(p=>s`<div class="r-line"><span>${p.qty}× ${p.item_name}</span><span>${n(p.line_total)}</span></div>
      ${p.note?s`<div style="font-size:11px">  ✎ ${p.note}</div>`:""}`)}
    <hr>
    <div class="r-line"><span>المجموع</span><span>${n(a.subtotal)}</span></div>
    ${a.discount?s`<div class="r-line"><span>الخصم</span><span>− ${n(a.discount)}</span></div>`:""}
    ${a.service?s`<div class="r-line"><span>الخدمة</span><span>${n(a.service)}</span></div>`:""}
    ${a.tax?s`<div class="r-line"><span>الضريبة</span><span>${n(a.tax)}</span></div>`:""}
    <hr>
    <div class="r-line" style="font-size:15px;font-weight:bold"><span>الإجمالي</span><span>${n(a.total)}</span></div>
    ${a.payment_method?s`
      <div class="r-line"><span>الدفع</span><span>${t[a.payment_method]}</span></div>
      ${a.payment_method==="cash"?s`
        <div class="r-line"><span>المستلم</span><span>${n(a.amount_received)}</span></div>
        <div class="r-line"><span>الباقي</span><span>${n(a.change_due)}</span></div>`:""}`:s`<div class="r-line"><span>الحالة</span><span>غير مدفوع</span></div>`}
    <p style="text-align:center;margin-top:8px">شكراً لزيارتكم ☕</p>
  </div>`}
