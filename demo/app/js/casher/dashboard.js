import{sb as f,html as e,setHTML as g,$ as G,money as s,fmtNum as O,fmtTime as z,todayYMD as S,dayStart as T,addDays as B,STATUS_LABELS as D,STATUS_BADGE as E}from"../common.js";import{orderPlace as N}from"../orders-feed.js";import{loadingTpl as I,errorTpl as M}from"./util.js";import{payBadge as P}from"./orders.js";export function mount(d,a){let v=true;async function p(r=false){if(r)g(d,I("جارٍ تجهيز لمحة اليوم…"));const n=T(S()).toISOString();const _=T(B(S(),1)).toISOString();const[o,q,w]=await Promise.all([f.from("orders").select("id, status, total, paid_at, payment_method, created_at, order_type, table_number").gte("created_at",n).lt("created_at",_).order("created_at",{ascending:false}).limit(1e3),f.from("expenses").select("amount").gte("spent_at",n).lt("spent_at",_),f.from("menu_items").select("name, stock_qty, low_stock_threshold").eq("track_stock",true),a.refreshShift?.()]);if(!v)return;if(o.error){g(d,M(o.error));return}const k=o.data.filter(t=>t.status!=="cancelled");const i=k.filter(t=>t.paid_at);const l=t=>t.reduce((b,A)=>b+Number(A.total),0);const x=l(i.filter(t=>t.payment_method==="cash"));const L=l(i.filter(t=>t.payment_method==="card"));const u=(q.data||[]).reduce((t,b)=>t+Number(b.amount),0);const h=a.orders.filter(t=>!t.paid_at);const y=(w.data||[]).filter(t=>t.stock_qty<=t.low_stock_threshold);const c=a.shift;g(d,e`
      <div class="quick-actions">
        <button class="quick" data-go="pos" type="button"><span>🧾</span>طلب جديد</button>
        <button class="quick" data-go="orders" type="button"><span>🔔</span>الطلبات المفتوحة (${a.orders.length})</button>
        <button class="quick" data-go="shifts" type="button"><span>💵</span>${c?"إغلاق الوردية":"فتح وردية"}</button>
        <button class="quick" data-go="expenses" type="button"><span>💸</span>تسجيل مصروف</button>
      </div>

      <div class="kpis">
        <div class="kpi gold"><small>المحصّل اليوم</small><b>${s(l(i))}</b></div>
        <div class="kpi"><small>طلبات اليوم</small><b>${O(k.length)}</b></div>
        <div class="kpi"><small>💵 كاش</small><b>${s(x)}</b></div>
        <div class="kpi"><small>💳 بطاقة</small><b>${s(L)}</b></div>
        <div class="kpi ${h.length?"warn":""}"><small>غير محصّل الآن</small><b>${s(l(h))}</b></div>
        <div class="kpi danger"><small>مصاريف اليوم</small><b>${s(u)}</b></div>
        <div class="kpi ${l(i)-u>=0?"ok":"danger"}"><small>صافي اليوم</small><b>${s(l(i)-u)}</b></div>
        <div class="kpi ${c?"ok":"warn"}"><small>الوردية</small><b style="font-size:16px">${c?`مفتوحة · متوقع بالصندوق ${s(c.expected_cash)}`:"لا توجد وردية مفتوحة"}</b></div>
      </div>

      <div class="cols-2">
        <div class="card section"><h3 style="font-size:16px;margin-bottom:8px">آخر الطلبات</h3>
          ${o.data.length?e`<ul class="mini-list">${o.data.slice(0,8).map(t=>e`<li>
            <span><b class="num">#${t.id}</b> · ${N(t)} · <span class="muted num">${z(t.created_at)}</span></span>
            <span class="row" style="gap:6px"><span class="badge ${E[t.status]}">${D[t.status]}</span>
              ${t.status!=="cancelled"?P(t):""}<b class="num">${s(t.total)}</b></span></li>`)}</ul>`:e`<p class="muted">لا توجد طلبات اليوم بعد.</p>`}
        </div>
        <div class="card section"><h3 style="font-size:16px;margin-bottom:8px">⚠️ مخزون منخفض</h3>
          ${y.length?e`<ul class="mini-list">${y.map(t=>e`<li><span>${t.name}</span>
            <span class="badge ${t.stock_qty<=0?"badge-danger":"badge-warn"} num">${t.stock_qty}</span></li>`)}</ul>`:e`<p class="muted">كل الأصناف المتتبَّعة بكميات جيدة ✓</p>`}
        </div>
      </div>`)}d.addEventListener("click",r=>{const n=r.target.closest("[data-go]");if(n)a.go(n.dataset.go);if(r.target.closest("[data-retry]"))p(true)});let m;const $=()=>{clearTimeout(m);m=setTimeout(()=>p(false),600)};a.ordersListeners.add($);p(true);return()=>{v=false;a.ordersListeners.delete($);clearTimeout(m)}}
