import{sb as $,html as u,setHTML as S,$ as e,$$ as M,staffGate as x,signOut as B,setCurrency as O,unlockAudio as R,audioReady as T,beep as w,toast as y,toastError as L,ROLE_LABELS as _,themeButtonTpl as A}from"../common.js";import{startOrdersFeed as F,orderPlace as G}from"../orders-feed.js";import{mountAssistant as N}from"../assistant.js";import*as I from"./dashboard.js";import*as P from"./pos.js";import*as U from"./orders.js";import*as H from"./shifts.js";import*as Q from"./expenses.js";import*as j from"./menu-admin.js";import*as q from"./inventory.js";import*as z from"./tables.js";import*as D from"./offers.js";import*as J from"./events.js";import*as K from"./reports.js";import*as V from"./stocktake.js";import*as W from"./staff.js";import*as X from"./wifi.js";import*as Y from"./settings.js";const c=["manager"];const r=["manager","cashier"];const Z=[{title:"العمليات اليومية",tabs:[{key:"dashboard",icon:"🏠",label:"الرئيسية",mod:I,roles:r},{key:"pos",icon:"🧾",label:"نقطة البيع",mod:P,roles:r},{key:"orders",icon:"🔔",label:"الطلبات",mod:U,roles:r,badge:true},{key:"shifts",icon:"💵",label:"الوردية والصندوق",mod:H,roles:r}]},{title:"المالية",tabs:[{key:"expenses",icon:"💸",label:"المصاريف",mod:Q,roles:r},{key:"reports",icon:"📊",label:"التقارير والأرباح",mod:K,roles:c},{key:"stocktake",icon:"📋",label:"الجرد",mod:V,roles:c}]},{title:"المنيو والمحل",tabs:[{key:"menu",icon:"☕",label:"المنيو",mod:j,roles:r},{key:"inventory",icon:"📦",label:"المخزون",mod:q,roles:c},{key:"tables",icon:"🪑",label:"الطاولات و QR",mod:z,roles:c},{key:"offers",icon:"🏷️",label:"العروض",mod:D,roles:c},{key:"events",icon:"🎉",label:"الفعاليات",mod:J,roles:r}]},{title:"النظام",tabs:[{key:"staff",icon:"👥",label:"الموظفون",mod:W,roles:c},{key:"wifi",icon:"📶",label:"الشبكة",mod:X,roles:r},{key:"settings",icon:"⚙️",label:"الإعدادات",mod:Y,roles:c}]}];const E=e("#app");x({root:E,allowed:["manager","cashier"],title:"تسجيل دخول الإدارة",onReady:async l=>{const a={profile:l,isManager:l.role==="manager",settings:null,orders:[],ordersListeners:new Set,async loadSettings(){const{data:t,error:s}=await $.from("settings").select("*").maybeSingle();if(s)throw s;a.settings=t;O(t.currency);return t},go:t=>b(t)};try{await a.loadSettings()}catch(t){L(t);a.settings={late_minutes:15,currency:"ل.س"}}const g=Z.map(t=>({...t,tabs:t.tabs.filter(s=>s.roles.includes(l.role))})).filter(t=>t.tabs.length);const k=g.flatMap(t=>t.tabs);S(E,u`
      <div class="shell">
        <aside class="sidebar" id="sidebar" aria-label="القائمة">
          <div class="side-brand"><span class="brand">Mr Black<small>COFFEE & LOUNGE</small></span></div>
          <nav class="side-nav">${g.map(t=>u`
            <div class="side-group"><div class="side-title">${t.title}</div>
              ${t.tabs.map(s=>u`<button class="side-link" data-tab="${s.key}" type="button">
                <span class="side-ico" aria-hidden="true">${s.icon}</span><span>${s.label}</span>
                ${s.badge?u`<span class="count hidden" id="new-count">0</span>`:""}</button>`)}
            </div>`)}
          </nav>
          <div class="side-user">
            <div><b>${l.full_name}</b><small>${_[l.role]}</small></div>
            <button class="btn btn-sm btn-ghost" id="logout" type="button" title="تسجيل الخروج">خروج ⎋</button>
          </div>
        </aside>
        <div class="side-overlay" id="side-overlay"></div>

        <div class="main-area">
          <header class="topbar no-print"><div class="topbar-in">
            <button class="btn btn-sm burger" id="burger" type="button" aria-label="القائمة">☰</button>
            <h1 class="top-title" id="top-title"></h1>
            <span class="conn" id="conn" title="الاتصال اللحظي بالطلبات"></span>
            <span class="spacer"></span>
            <span class="shift-chip" id="shift-chip"></span>
            ${A()}
            <button class="btn btn-sm" id="sound-btn" type="button">🔔 الصوت</button>
            <a class="btn btn-sm" href="kitchen.html">👨‍🍳 المطبخ</a>
          </div></header>
          <main class="page" id="tab-root"></main>
        </div>
      </div>`);e("#logout").onclick=()=>B();const p=e("#sound-btn");p.onclick=()=>{R();setTimeout(()=>{if(T()){p.textContent="🔔 مفعّل";p.classList.add("btn-gold");w(1)}else y("تعذّر تفعيل الصوت في هذا المتصفح.","error")},100)};const v=e("#sidebar");const f=()=>document.body.classList.remove("side-open");e("#burger").onclick=()=>document.body.classList.toggle("side-open");e("#side-overlay").onclick=f;const C=e("#tab-root");let m=null;function b(t){const s=k.find(n=>n.key===t)||k[0];if(m?.key===s.key){f();return}if(m?.unmount)m.unmount();M(".side-link",v).forEach(n=>{const d=n.dataset.tab===s.key;n.classList.toggle("on",d);n.setAttribute("aria-current",d?"page":"false")});e("#top-title").textContent=`${s.icon} ${s.label}`;const o=document.createElement("div");o.className="tab-anim";C.replaceChildren(o);m={key:s.key,unmount:s.mod.mount(o,a)};setTimeout(()=>o.classList.remove("tab-anim"),900);if(location.hash!==`#${s.key}`)history.replaceState(null,"",`#${s.key}`);f();window.scrollTo({top:0,behavior:"smooth"})}v.addEventListener("click",t=>{const s=t.target.closest("[data-tab]");if(s)b(s.dataset.tab)});window.addEventListener("hashchange",()=>b(location.hash.slice(1)));a.refreshShift=async()=>{const{data:t}=await $.rpc("shift_summary");a.shift=t||null;const s=e("#shift-chip");if(!s)return;s.className=`shift-chip ${t?"open":"closed"}`;s.textContent=t?"● الوردية مفتوحة":"○ لا توجد وردية";s.onclick=()=>b("shifts")};a.refreshShift();a.feed=F({mode:"till",onChange:(t,{newIds:s})=>{a.orders=t;const o=s.filter(i=>t.find(h=>h.id===i)?.created_by!==l.id);const n=t.filter(i=>i.status==="new").length;const d=e("#new-count");if(d){d.textContent=n;d.classList.toggle("hidden",n===0)}document.title=n?`(${n}) Mr Black — الكاشير`:"Mr Black — الكاشير والإدارة";if(o.length){w(3);const i=t.find(h=>h.id===o[0]);y(o.length>1?`${o.length} طلبات جديدة`:`طلب جديد #${o[0]} — ${i?G(i):""}`);if(!T())y("فعّل الصوت من زر 🔔 أعلى الشاشة لسماع التنبيهات.","error")}a.ordersListeners.forEach(i=>i(t,s))},onConn:t=>{const s=e("#conn");if(s)s.className=`conn ${t}`},onError:L});b(location.hash.slice(1)||"dashboard");N(l)}});
