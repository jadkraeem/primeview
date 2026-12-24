import{sb as R,html as d,setHTML as u,$ as _,money as $,elapsed as E,minutesSince as D,fmtTime as A,toast as C,toastError as H,withBusy as M,confirmDialog as P,todayYMD as w,dayStart as I,addDays as U,STATUS_LABELS as S,STATUS_BADGE as O}from"../common.js";import{changeStatus as z,orderPlace as q,ORDER_SELECT as F}from"../orders-feed.js";import{loadingTpl as G,errorTpl as X,emptyTpl as k,printTpl as Y}from"./util.js";import{receiptTpl as x}from"./receipt.js";import{openPayment as J}from"./payment.js";const K={new:[{to:"preparing",label:"بدء التحضير",cls:"btn-gold"}],preparing:[{to:"ready",label:"جاهز",cls:"btn-ok"}],ready:[{to:"served",label:"تم التسليم",cls:"btn-gold"}],served:[]};const Q=[["all","الكل"],["new","جديد"],["preparing","قيد التحضير"],["ready","جاهز"],["unpaid","غير مدفوع"]];export const payBadge=l=>l.paid_at?d`<span class="badge badge-paid">مدفوع ${l.payment_method==="card"?"💳":"💵"}</span>`:d`<span class="badge badge-unpaid">غير مدفوع</span>`;export function mount(l,o){let b="active";let m="all";let g=w();let T=[];u(l,d`
    <div class="page-head">
      <div class="filters" style="margin:0">
        <button class="btn btn-sm on" data-mode="active" type="button">الطلبات المفتوحة</button>
        <button class="btn btn-sm" data-mode="history" type="button">السجل</button>
      </div>
      <button class="btn btn-gold btn-sm" data-go-pos type="button">+ طلب جديد</button>
    </div>
    <div id="o-body"></div>`);const y=_("#o-body",l);function B(t){const n=o.settings.late_minutes||15;const r=["new","preparing"].includes(t.status);const i=D(t.created_at);const a=r?i>=n?"late":i>=n*.7?"warn":"":"";const e=t.status==="served"?"سُلِّم — بانتظار الدفع":S[t.status];return d`<article class="order ${a}" data-id="${t.id}">
      <div class="order-head">
        <b>${q(t)}</b>
        <span class="badge ${O[t.status]}">${e}</span>
        <span class="timer" data-since="${r?t.created_at:""}">${r?E(t.created_at):"✓"}</span>
      </div>
      <div class="order-body">
        <div class="row" style="justify-content:space-between;margin-bottom:4px">
          <span class="muted num" style="font-size:12px">#${t.id} · ${A(t.created_at)}</span>${payBadge(t)}</div>
        ${(t.order_items||[]).map(s=>d`<div class="order-line"><span class="q num">${s.qty}×</span>${s.item_name}
          ${s.note?d`<span class="note">✎ ${s.note}</span>`:""}</div>`)}
        <div class="row" style="justify-content:space-between;margin-top:8px;font-weight:800">
          <span>الإجمالي</span><span class="num" style="color:var(--gold)">${$(t.total)}</span></div>
      </div>
      <div class="order-foot">
        ${!t.paid_at?d`<button class="btn btn-sm btn-ok" data-pay type="button">💵 تحصيل</button>`:""}
        ${K[t.status].map(s=>d`<button class="btn btn-sm ${s.cls}" data-to="${s.to}" type="button">${s.label}</button>`)}
        <button class="btn btn-sm btn-ghost" data-print type="button" title="طباعة">🖨</button>
        ${!t.paid_at&&t.status!=="served"?d`<button class="btn btn-sm btn-danger" data-to="cancelled" type="button" title="إلغاء">✕</button>`:""}
      </div>
    </article>`}function f(){if(b!=="active")return;const t={new:0,preparing:1,ready:2,served:3};const n=[...o.orders].sort((e,s)=>t[e.status]-t[s.status]||new Date(e.created_at)-new Date(s.created_at));const r=n.filter(e=>m==="all"||(m==="unpaid"?!e.paid_at:e.status===m));const i=e=>n.filter(s=>e==="all"?true:e==="unpaid"?!s.paid_at:s.status===e).length;const a=n.filter(e=>!e.paid_at).reduce((e,s)=>e+Number(s.total),0);u(y,d`
      <div class="filters">
        ${Q.map(([e,s])=>d`<button class="btn btn-sm ${m===e?"on":""}" data-filter="${e}" type="button">${s} <span class="num">(${i(e)})</span></button>`)}
        ${a?d`<span class="badge badge-unpaid" style="margin-inline-start:auto">غير محصّل: ${$(a)}</span>`:""}
      </div>
      ${r.length?d`<div class="orders-grid">${r.map(B)}</div>`:k("لا توجد طلبات هنا","تظهر الطلبات الجديدة فوراً مع تنبيه صوتي، وتبقى حتى تُسلَّم وتُدفع.")}`)}function N(){const t=o.settings.late_minutes||15;l.querySelectorAll(".order [data-since]").forEach(n=>{if(!n.dataset.since)return;n.textContent=E(n.dataset.since);const r=D(n.dataset.since);const i=n.closest(".order");i.classList.toggle("late",r>=t);i.classList.toggle("warn",r<t&&r>=t*.7)})}async function v(){u(y,d`
      <div class="filters">
        <input class="input" type="date" id="h-date" value="${g}" max="${w()}">
      </div>
      <div id="h-list">${G()}</div>`);_("#h-date",y).onchange=a=>{g=a.target.value||w();v()};const{data:t,error:n}=await R.from("orders").select(F).gte("created_at",I(g).toISOString()).lt("created_at",I(U(g,1)).toISOString()).order("created_at",{ascending:false}).limit(500);const r=_("#h-list",y);if(!r)return;if(n){u(r,X(n));return}T=t;if(!t.length){u(r,k("لا توجد طلبات في هذا اليوم"));return}const i=t.filter(a=>a.paid_at&&a.status!=="cancelled").reduce((a,e)=>a+Number(e.total),0);u(r,d`
      <p class="muted" style="margin-bottom:8px">${t.length} طلب · المحصّل: <b class="num" style="color:var(--gold)">${$(i)}</b></p>
      <div class="table-wrap"><table class="data">
        <thead><tr><th>#</th><th>الوقت</th><th>المكان</th><th>الأصناف</th><th>الإجمالي</th><th>الحالة</th><th>الدفع</th><th></th></tr></thead>
        <tbody>${t.map(a=>d`<tr data-id="${a.id}">
          <td class="num">${a.id}</td><td class="num">${A(a.created_at)}</td><td>${q(a)}</td>
          <td class="wrap">${a.order_items.map(e=>`${e.qty}× ${e.item_name}`).join("، ")}</td>
          <td class="num">${$(a.total)}</td>
          <td><span class="badge ${O[a.status]}">${S[a.status]}</span></td>
          <td>${a.status==="cancelled"?"—":payBadge(a)}</td>
          <td><div class="row">${!a.paid_at&&a.status!=="cancelled"?d`<button class="btn btn-sm btn-ok" data-pay type="button">تحصيل</button>`:""}
            <button class="btn btn-sm btn-ghost" data-print type="button">🖨</button></div></td></tr>`)}
        </tbody></table></div>`)}function h(){l.querySelectorAll("[data-mode]").forEach(t=>t.classList.toggle("on",t.dataset.mode===b));if(b==="active")f();else v()}l.addEventListener("click",async t=>{const n=t.target.closest("[data-mode]");if(n){b=n.dataset.mode;h();return}const r=t.target.closest("[data-filter]");if(r){m=r.dataset.filter;f();return}if(t.target.closest("[data-go-pos]")){o.go("pos");return}if(t.target.closest("[data-retry]")){h();return}const i=t.target.closest("[data-id]");if(!i)return;const a=Number(i.dataset.id);const e=o.orders.find(c=>c.id===a)||T.find(c=>c.id===a);if(!e)return;if(t.target.closest("[data-print]")){Y(x(e,o.settings));return}if(t.target.closest("[data-pay]")){const c=await J(e,o);if(c&&b==="history")v();return}const s=t.target.closest("[data-to]");if(!s)return;const p=s.dataset.to;if(p==="cancelled"&&!await P(`إلغاء الطلب #${a}؟ سيتم إرجاع الكميات إلى المخزون.`,{okLabel:"نعم، إلغاء الطلب",danger:true}))return;await M(s,async()=>{try{await z(a,p);o.feed.patch(a,{status:p,...p==="served"?{served_at:new Date().toISOString()}:{}});C(p==="served"&&!e.paid_at?`الطلب #${a} سُلِّم — لا تنسَ التحصيل`:`الطلب #${a}: ${S[p]}`,"success")}catch(c){H(c)}})});const L=()=>f();o.ordersListeners.add(L);const j=setInterval(N,1e3);h();return()=>{o.ordersListeners.delete(L);clearInterval(j)}}
