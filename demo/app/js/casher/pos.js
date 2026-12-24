import{sb as h,html as n,setHTML as r,$ as p,$$ as K,money as f,errMsg as S,toast as M,withBusy as P}from"../common.js";import{loadingTpl as Q,errorTpl as X,emptyTpl as D}from"./util.js";import{openPayment as F}from"./payment.js";const B=200;export function mount(i,k){let x=[];let w=[];let j=[];let v="all";let _="";let u="takeaway";let g="";let o=[];let C=0;const T=t=>w.find(e=>e.id===t);const $=t=>o.filter(e=>e.item_id===t).reduce((e,a)=>e+a.qty,0);const O=()=>Math.random().toString(36).slice(2,9);async function L(){r(i,Q());const[t,e,a]=await Promise.all([h.from("categories").select("id, name").eq("active",true).order("sort").order("id"),h.from("menu_items").select("id, category_id, name, price, sold_out, sort").order("sort").order("id"),h.from("cafe_tables").select("number, label").eq("active",true).order("number")]);const s=t.error||e.error||a.error;if(s){r(i,X(s));return}x=t.data;w=e.data.filter(d=>x.some(b=>b.id===d.category_id));j=a.data;A()}function A(){r(i,n`
      <div class="pos">
        <section>
          <div class="filters">
            <input class="input" type="search" data-search placeholder="🔍 بحث سريع عن صنف…" style="max-width:260px" value="${_}">
          </div>
          <div class="filters" data-cats></div>
          <div class="pos-tiles" data-tiles></div>
        </section>
        <aside class="card ticket">
          <div class="row" style="justify-content:space-between">
            <h3 style="font-size:17px">🧾 الطلب الحالي</h3>
            <button class="btn btn-sm btn-ghost" data-clear type="button">تفريغ</button>
          </div>
          <div class="row" style="margin-top:10px">
            <div class="seg">
              <button type="button" data-type="takeaway">🥡 سفري</button>
              <button type="button" data-type="table">🪑 طاولة</button>
            </div>
            <select class="input" data-table style="width:auto;min-width:120px">
              <option value="">اختر الطاولة</option>
              ${j.map(t=>n`<option value="${t.number}">طاولة ${t.number}${t.label?` — ${t.label}`:""}</option>`)}
            </select>
          </div>
          <div class="ticket-lines" data-lines></div>
          <div data-totals></div>
          <p class="form-error" data-err></p>
          <div class="row">
            <button class="btn btn-gold" data-send-pay type="button" style="flex:1;min-height:48px">💵 إرسال وتحصيل</button>
            <button class="btn" data-send type="button" style="min-height:48px">إرسال للمطبخ</button>
          </div>
        </aside>
      </div>`);z();l();m()}function z(){r(p("[data-cats]",i),n`
      <button class="btn btn-sm ${v==="all"?"on":""}" data-cat="all" type="button">الكل</button>
      ${x.map(t=>n`<button class="btn btn-sm ${String(v)===String(t.id)?"on":""}" data-cat="${t.id}" type="button">${t.name}</button>`)}`)}function l(){const t=w.filter(e=>(v==="all"||e.category_id===Number(v))&&(!_||e.name.includes(_)));r(p("[data-tiles]",i),t.length?n`${t.map(e=>n`
      <button class="pos-tile ${e.sold_out?"sold":""}" data-item="${e.id}" type="button" ${e.sold_out?n`disabled`:""}>
        ${$(e.id)?n`<span class="in-cart num">${$(e.id)}</span>`:""}
        <b>${e.name}</b><small class="num">${e.sold_out?"نفد":f(e.price)}</small></button>`)}`:D("لا توجد أصناف"))}function m(){K("[data-type]",i).forEach(a=>a.classList.toggle("on",a.dataset.type===u));const t=p("[data-table]",i);t.classList.toggle("hidden",u!=="table");t.value=g;const e=p("[data-lines]",i);if(!o.length){r(e,n`<p class="muted" style="text-align:center;padding:24px 0">اضغط على الأصناف لإضافتها</p>`);r(p("[data-totals]",i),"");return}r(e,n`${o.map(a=>{const s=T(a.item_id);return n`<div class="cart-line" data-key="${a.key}" style="padding:8px 0;border-bottom:1px dashed var(--line)">
        <div class="row" style="justify-content:space-between">
          <b style="font-size:14px">${s?.name??"صنف"}</b>
          <div class="stepper" style="display:flex;align-items:center;gap:6px">
            <button class="btn btn-sm" data-dec type="button" aria-label="إنقاص">−</button>
            <span class="num" style="min-width:20px;text-align:center;font-weight:800">${a.qty}</span>
            <button class="btn btn-sm btn-gold" data-inc type="button" aria-label="زيادة">+</button>
          </div>
        </div>
        <input class="input" data-note maxlength="${B}" placeholder="ملاحظة (اختياري)" value="${a.note}" style="margin-top:6px;min-height:34px;font-size:13px">
      </div>`})}`);H()}async function H(){const t=p("[data-totals]",i);if(!t||!o.length)return;const e=++C;t.style.opacity=".5";const{data:a,error:s}=await h.rpc("quote_order",{p_items:E()});if(e!==C||!t.isConnected)return;t.style.opacity="1";if(s){r(t,n`<p class="form-error">${S(s)}</p>`);return}r(t,n`<div class="totals" style="border-top:1px dashed var(--line);padding-top:8px;font-size:14px">
      <div class="row" style="justify-content:space-between"><span>المجموع</span><span class="num">${f(a.subtotal)}</span></div>
      ${a.discount?n`<div class="row" style="justify-content:space-between"><span>الخصم</span><span class="num">− ${f(a.discount)}</span></div>`:""}
      ${a.service?n`<div class="row" style="justify-content:space-between"><span>الخدمة</span><span class="num">${f(a.service)}</span></div>`:""}
      ${a.tax?n`<div class="row" style="justify-content:space-between"><span>الضريبة</span><span class="num">${f(a.tax)}</span></div>`:""}
      <div class="row" style="justify-content:space-between;font-size:20px;font-weight:800;color:var(--gold);margin-top:4px"><span>الإجمالي</span><span class="num">${f(a.total)}</span></div>
    </div>`)}const E=()=>o.map(t=>({item_id:t.item_id,qty:t.qty,note:t.note.trim()||null}));function I(t){const e=T(t);if(!e||e.sold_out)return;if($(t)>=50){M("الحد الأقصى 50 من الصنف الواحد.","error");return}const a=o.find(s=>s.item_id===t&&!s.note);if(a)a.qty+=1;else o.push({key:O(),item_id:t,qty:1,note:""});l();m()}async function N(t,e){const a=p("[data-err]",i);a.textContent="";if(!o.length){a.textContent="أضف صنفاً واحداً على الأقل.";return}if(u==="table"&&!g){a.textContent="اختر رقم الطاولة.";return}if(e&&!k.shift){a.textContent='لا توجد وردية مفتوحة. افتح وردية أولاً، أو استخدم "إرسال للمطبخ" والتحصيل لاحقاً.';return}await P(t,async()=>{const{data:s,error:d}=await h.rpc("pos_create_order",{p_type:u,p_table:u==="table"?Number(g):null,p_items:E()});if(d){a.textContent=S(d);return}M(`تم إرسال الطلب #${s.order_id} للمطبخ`,"success");const b={id:s.order_id,total:s.total,order_type:s.order_type,table_number:s.table_number,created_at:s.created_at,subtotal:s.subtotal,discount:s.discount,service:s.service,tax:s.tax,order_items:s.lines.map(c=>({item_name:c.item_name,qty:c.qty,note:c.note,line_total:c.line_total}))};o=[];g="";l();m();if(e)await F(b,k)})}i.addEventListener("click",t=>{if(t.target.closest("[data-retry]"))return L();const e=t.target.closest("[data-item]");if(e)return I(Number(e.dataset.item));const a=t.target.closest("[data-cat]");if(a){v=a.dataset.cat;z();l();return}const s=t.target.closest("[data-type]");if(s){u=s.dataset.type;m();return}if(t.target.closest("[data-clear]")){o=[];l();m();return}const d=t.target.closest("[data-key]");if(d){const y=o.find(q=>q.key===d.dataset.key);if(!y)return;if(t.target.closest("[data-inc]")){if($(y.item_id)>=50)return;y.qty+=1}else if(t.target.closest("[data-dec]")){y.qty-=1;if(y.qty<=0)o=o.filter(q=>q!==y)}else return;l();m();return}const b=t.target.closest("[data-send-pay]");if(b)return N(b,true);const c=t.target.closest("[data-send]");if(c)return N(c,false)});i.addEventListener("input",t=>{if(t.target.matches("[data-search]")){_=t.target.value.trim();l();return}if(t.target.matches("[data-note]")){const e=o.find(a=>a.key===t.target.closest("[data-key]").dataset.key);if(e)e.note=t.target.value.slice(0,B)}});i.addEventListener("change",t=>{if(t.target.matches("[data-table]"))g=t.target.value});L()}
