import{sb as $,html as r,$ as m,$$ as _,money as l,fmtNum as x,errMsg as w,toast as L,withBusy as C,openModal as M}from"../common.js";import{orderPlace as N}from"../orders-feed.js";import{printTpl as k}from"./util.js";import{receiptTpl as E}from"./receipt.js";function S(t){const s=[5e3,1e4,5e4,1e5];const n=new Set([t]);s.forEach(e=>n.add(Math.ceil(t/e)*e));return[...n].filter(e=>e>=t).sort((e,i)=>e-i).slice(0,5)}export function openPayment(t,s){return new Promise(n=>{let e="cash";let i=false;const a=M(`تحصيل — طلب #${t.id}`,r`
      <p class="muted" style="text-align:center">${N(t)}</p>
      <div class="pay-total num">${l(t.total)}</div>
      ${!s.shift?r`<p class="form-error" style="text-align:center">لا توجد وردية مفتوحة. افتح وردية أولاً من "الوردية والصندوق".</p>`:""}
      <div style="text-align:center;margin-bottom:14px">
        <div class="seg" role="radiogroup" aria-label="طريقة الدفع">
          <button type="button" class="on" data-method="cash">💵 كاش</button>
          <button type="button" data-method="card">💳 بطاقة</button>
        </div>
      </div>
      <div data-cash>
        <div class="field"><label for="pay-recv">المبلغ المستلم من الزبون</label>
          <input class="input num" id="pay-recv" type="number" min="0" step="1" inputmode="numeric" value="${t.total}"></div>
        <div class="pay-quick">${S(Number(t.total)).map(o=>r`<button class="btn btn-sm" type="button" data-amt="${o}">${x(o)}</button>`)}</div>
        <div class="pay-change num" data-change>الباقي للزبون: ${l(0)}</div>
      </div>
      <p class="form-error" data-err></p>
      <div class="row">
        <button class="btn btn-gold" data-confirm type="button" style="flex:1;min-height:50px;font-size:16px" ${s.shift?"":r`disabled`}>تأكيد الدفع ✓</button>
        <button class="btn" data-close type="button">إلغاء</button>
      </div>`);const c=m("#pay-recv",a.body);const y=m("[data-change]",a.body);const p=()=>{const o=Number(c.value||0)-Number(t.total);y.textContent=o>=0?`الباقي للزبون: ${l(o)}`:`ناقص: ${l(-o)}`;y.classList.toggle("bad",o<0)};p();c.addEventListener("input",p);c.select();a.body.addEventListener("click",async o=>{const u=o.target.closest("[data-method]");if(u){e=u.dataset.method;_("[data-method]",a.body).forEach(d=>d.classList.toggle("on",d===u));m("[data-cash]",a.body).classList.toggle("hidden",e!=="cash");return}const g=o.target.closest("[data-amt]");if(g){c.value=g.dataset.amt;p();return}const v=o.target.closest("[data-confirm]");if(!v)return;const b=m("[data-err]",a.body);b.textContent="";const h=e==="cash"?Number(c.value||0):null;if(e==="cash"&&(!Number.isInteger(h)||h<Number(t.total))){b.textContent="المبلغ المستلم أقل من الإجمالي.";return}await C(v,async()=>{const{data:d,error:f}=await $.rpc("pay_order",{p_order_id:t.id,p_method:e,p_received:h});if(f){b.textContent=w(f);return}i=true;s.feed?.patch(t.id,{paid_at:new Date().toISOString(),payment_method:e,amount_received:d.received,change_due:d.change});s.refreshShift?.();T(a,t,d,s);n(d)})});new MutationObserver((o,u)=>{if(!a.root.isConnected){u.disconnect();if(!i)n(null)}}).observe(document.body,{childList:true})})}function T(t,s,n,e){const i=t.body;i.innerHTML="";const a=document.createElement("div");a.style.textAlign="center";a.innerHTML=r`
    <div style="font-size:46px">✅</div>
    <h3 style="margin:6px 0">تم الدفع</h3>
    <p class="muted">${n.method==="cash"?"كاش":"بطاقة"} · ${l(n.total)}</p>
    ${n.method==="cash"&&n.change>0?r`<div class="pay-change num">أعطِ الزبون الباقي: ${l(n.change)}</div>`:""}
    <div class="row" style="justify-content:center;margin-top:12px">
      <button class="btn" data-print type="button">🖨 طباعة الإيصال</button>
      <button class="btn btn-gold" data-close type="button">تم</button>
    </div>`.toString();i.appendChild(a);m("[data-print]",a).onclick=()=>{const c=e.feed?.get(s.id)||s;k(E({...c,payment_method:n.method,amount_received:n.received,change_due:n.change},e.settings))};L(`تم تحصيل الطلب #${s.id}`,"success")}
