import{sb as c,html as s,setHTML as p,$ as u,raw as q,toast as i,toastError as k,errMsg as y,withBusy as R,confirmDialog as T,openModal as w,formData as Q}from"../common.js";import{loadingTpl as L,errorTpl as M,emptyTpl as _,switchTpl as z,printTpl as h,intOr as D}from"./util.js";export function tableUrl(o){const a=new URL("index.html",location.href);a.search=`?table=${o}`;a.hash="";return a.href}function f(o){const a=window.qrcode(0,"M");a.addData(tableUrl(Number(o)));a.make();return q(a.createSvgTag({cellSize:6,margin:2,scalable:true}))}export function mount(o){let a=[];async function b(){p(o,L());const{data:t,error:n}=await c.from("cafe_tables").select("*").order("number");if(n){p(o,M(n));return}a=t;$()}function $(){p(o,s`
      <div class="page-head"><h2>الطاولات و QR</h2>
        <div class="row">
          <button class="btn" data-print-all type="button" ${a.some(t=>t.active)?"":s`disabled`}>🖨 طباعة كل الرموز</button>
          <button class="btn btn-gold" data-add type="button">+ طاولة</button>
        </div></div>
      <p class="muted" style="margin-bottom:12px">كل طاولة لها رمز QR يفتح المنيو برقمها. الطاولة المعطّلة لا تستقبل طلبات.</p>
      ${a.length?s`<div class="qr-grid">${a.map(t=>s`
        <div class="card qr-card" data-id="${t.id}">
          <div class="row" style="justify-content:space-between;margin-bottom:8px">
            <b>طاولة ${t.number}</b>${z(s`data-active`,t.active,false,"فعّالة")}
          </div>
          ${t.label?s`<p class="muted" style="font-size:13px;margin-bottom:6px">${t.label}</p>`:""}
          <button class="btn btn-sm" data-qr type="button" style="width:100%;margin-bottom:6px">عرض QR</button>
          <div class="row"><button class="btn btn-sm" data-edit type="button" style="flex:1">تعديل</button>
            <button class="btn btn-sm btn-danger" data-del type="button" style="flex:1">حذف</button></div>
        </div>`)}</div>`:_("لا توجد طاولات","أضف طاولاتك لتوليد رموز QR.")}`)}function v(t=null){const n=w(t?`تعديل طاولة ${t.number}`:"طاولة جديدة",s`
      <form novalidate>
        <div class="field"><label for="t-num">رقم الطاولة</label>
          <input class="input" id="t-num" name="number" type="number" min="1" max="999" step="1" required
            value="${t?.number??Math.max(0,...a.map(l=>l.number))+1}"></div>
        <div class="field"><label for="t-label">وصف (اختياري)، مثل: الشرفة</label>
          <input class="input" id="t-label" name="label" maxlength="40" value="${t?.label??""}"></div>
        ${t?s`<p class="muted" style="font-size:13px;margin-bottom:10px">تغيير الرقم يتطلب طباعة رمز QR جديد.</p>`:""}
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const e=u("form",n.body);const r=u(".form-error",e);e.addEventListener("submit",async l=>{l.preventDefault();const g=Q(e);const d={number:D(g.number),label:(g.label||"").trim()||null};if(!d.number||d.number<1||d.number>999){r.textContent="رقم الطاولة بين 1 و 999.";return}await R(e.querySelector("[type=submit]"),async()=>{const{error:m}=t?await c.from("cafe_tables").update(d).eq("id",t.id):await c.from("cafe_tables").insert(d);if(m){r.textContent=m.code==="23505"?"يوجد طاولة بهذا الرقم.":y(m);return}n.close();i("تم الحفظ","success");b()})})}function x(t){const n=tableUrl(t.number);const e=w(`QR — طاولة ${t.number}`,s`
      <div class="qr-box">${f(t.number)}</div>
      <p class="muted" style="font-size:12px;text-align:center;word-break:break-all;margin-bottom:12px" dir="ltr">${n}</p>
      <div class="row" style="justify-content:center">
        <button class="btn btn-gold" data-p type="button">🖨 طباعة</button>
        <button class="btn" data-copy type="button">نسخ الرابط</button>
        <a class="btn" href="${n}" target="_blank" rel="noopener">فتح المنيو</a>
      </div>`);u("[data-p]",e.body).onclick=()=>h(s`<div class="qr-print" style="grid-template-columns:1fr;max-width:90mm;margin:auto">
      <div>${f(t.number)}<b>طاولة ${t.number}</b><span>امسح الرمز للطلب</span></div></div>`);u("[data-copy]",e.body).onclick=async()=>{try{await navigator.clipboard.writeText(n);i("تم نسخ الرابط","success")}catch{i("تعذّر النسخ","error")}}}o.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return b();if(t.target.closest("[data-add]"))return v();if(t.target.closest("[data-print-all]")){return h(s`<div class="qr-print">${a.filter(r=>r.active).map(r=>s`<div>${f(r.number)}<b>Mr Black · طاولة ${r.number}</b><span>امسح الرمز للطلب</span></div>`)}</div>`)}const n=t.target.closest("[data-id]");if(!n)return;const e=a.find(r=>r.id===Number(n.dataset.id));if(t.target.closest("[data-qr]"))return x(e);if(t.target.closest("[data-edit]"))return v(e);if(t.target.closest("[data-del]")){if(!await T(`حذف طاولة ${e.number}؟`,{danger:true,okLabel:"حذف"}))return;const{error:r}=await c.from("cafe_tables").delete().eq("id",e.id);if(r)return i(r.code==="23503"?"لهذه الطاولة طلبات سابقة، لذا لا يمكن حذفها. عطّلها بدلاً من ذلك.":y(r),"error");i("تم الحذف","success");b()}});o.addEventListener("change",async t=>{if(!t.target.matches("[data-active]"))return;const n=Number(t.target.closest("[data-id]").dataset.id);const e=t.target.checked;const{error:r}=await c.from("cafe_tables").update({active:e}).eq("id",n);if(r){t.target.checked=!e;k(r);return}a.find(l=>l.id===n).active=e;i(e?"الطاولة فعّالة":"تم تعطيل الطاولة","success")});b()}
