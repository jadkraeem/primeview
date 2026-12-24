import{sb as E,html as o,setHTML as u,$ as i,staffGate as _,signOut as L,elapsed as m,minutesSince as b,fmtTime as S,unlockAudio as C,audioReady as p,beep as h,toast as d,toastError as $,withBusy as O,ROLE_LABELS as w,themeButtonTpl as B}from"./common.js";import{startOrdersFeed as T,changeStatus as A,orderPlace as f}from"./orders-feed.js";import{mountAssistant as q}from"./assistant.js";const y=i("#app");let r=15;let g=[];let v;const l=new Set;const x=[{key:"new",title:"جديد",action:{to:"preparing",label:"بدء التحضير",cls:"btn-gold"}},{key:"preparing",title:"قيد التحضير",action:{to:"ready",label:"جاهز ✓",cls:"btn-ok"}},{key:"ready",title:"جاهز للتسليم",action:null}];function F(s,a){const e=b(s.created_at);const t=s.status==="ready";const n=t?"":e>=r?"late":e>=r*.7?"warn":"";return o`
    <article class="order ${n} ${l.has(s.id)?"is-new":""}" data-id="${s.id}">
      <div class="order-head">
        <b>${f(s)}</b>
        <span class="muted num" style="font-size:13px">#${s.id} · ${S(s.created_at)}</span>
        <span class="timer" data-since="${t?"":s.created_at}">${t?"✓":m(s.created_at)}</span>
      </div>
      <div class="order-body">
        ${(s.order_items||[]).map(c=>o`<div class="order-line">
          <span class="q num">${c.qty}×</span>${c.item_name}
          ${c.note?o`<span class="note">✎ ${c.note}</span>`:""}</div>`)}
      </div>
      ${a.action?o`<div class="order-foot">
        <button class="btn ${a.action.cls}" data-to="${a.action.to}" type="button">${a.action.label}</button>
      </div>`:""}
    </article>`}function M(){const s=i("#board");if(!s)return;u(s,o`${x.map(a=>{const e=g.filter(t=>t.status===a.key);return o`<section class="k-col" data-col="${a.key}">
      <div class="k-col-head"><h2>${a.title}</h2><span class="badge num">${e.length}</span></div>
      <div class="k-col-body">${e.length?e.map(t=>F(t,a)):o`<div class="state">لا توجد طلبات</div>`}</div>
    </section>`})}`)}function N(){document.querySelectorAll(".order [data-since]").forEach(s=>{const a=s.dataset.since;if(!a)return;s.textContent=m(a);const e=b(a);const t=s.closest(".order");t.classList.toggle("late",e>=r);t.classList.toggle("warn",e<r&&e>=r*.7)})}function R(s){u(y,o`
    <header class="topbar"><div class="topbar-in">
      <span class="brand">Mr Black<small>COFFEE & LOUNGE</small></span><b>المطبخ</b>
      <span class="conn" id="conn" title="الاتصال اللحظي"></span>
      <span class="spacer"></span>
      ${B()}
      <button class="btn btn-sm" id="sound-btn" type="button">🔔 تفعيل الصوت</button>
      ${s.role!=="kitchen"?o`<a class="btn btn-sm" href="casher.html">لوحة الكاشير</a>`:""}
      <span class="user-chip">${s.full_name} · ${w[s.role]}</span>
      <button class="btn btn-sm btn-ghost" id="logout" type="button">خروج</button>
    </div></header>
    <main class="k-board" id="board"><div class="state" style="grid-column:1/-1"><div class="spinner"></div>جارٍ تحميل الطلبات…</div></main>`);i("#logout").onclick=()=>L();const a=i("#sound-btn");a.onclick=()=>{C();setTimeout(()=>{if(p()){a.textContent="🔔 الصوت مفعّل";a.classList.add("btn-gold");h(1)}else d("تعذّر تفعيل الصوت في هذا المتصفح.","error")},100)};i("#board").addEventListener("click",async e=>{const t=e.target.closest("[data-to]");if(!t)return;const n=Number(t.closest("[data-id]").dataset.id);const c=t.dataset.to;await O(t,async()=>{try{await A(n,c);l.delete(n);v.patch(n,{status:c});if(c==="ready")d(`الطلب #${n} جاهز`,"success")}catch(k){$(k)}})})}_({root:y,allowed:["kitchen","manager","cashier"],title:"👨‍🍳 دخول المطبخ",onReady:async s=>{R(s);const{data:a}=await E.from("settings").select("late_minutes").maybeSingle();if(a?.late_minutes)r=a.late_minutes;v=T({mode:"kitchen",onChange:(e,{newIds:t})=>{g=e;t.forEach(n=>l.add(n));if(t.length){h(3);d(t.length>1?`${t.length} طلبات جديدة`:`طلب جديد — ${f(e.find(n=>n.id===t[0])||{})}`);if(!p())d("فعّل الصوت من الزر أعلى الشاشة لسماع التنبيهات.","error");setTimeout(()=>t.forEach(n=>l.delete(n)),6e3)}M()},onConn:e=>{const t=i("#conn");if(t)t.className=`conn ${e}`},onError:$});setInterval(N,1e3);q(s)}});
