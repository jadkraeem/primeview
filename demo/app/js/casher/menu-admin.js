import{sb as c,html as a,setHTML as x,$ as m,money as H,toast as p,toastError as S,errMsg as y,withBusy as z,confirmDialog as D,openModal as I,formData as F,safeUrl as O}from"../common.js";import{loadingTpl as P,errorTpl as Q,emptyTpl as j,switchTpl as R,intOr as g}from"./util.js";export function mount(u,q){const _=q.isManager;let d=[];let b=[];let f="all";let $="";async function v(){x(u,P());const[t,e]=await Promise.all([c.from("categories").select("*").order("sort").order("id"),c.from("menu_items").select("*").order("sort").order("id")]);if(t.error||e.error){x(u,Q(t.error||e.error));return}d=t.data;b=e.data;k()}const B=t=>d.find(e=>e.id===t)?.name??"—";function k(){const t=b.filter(e=>(f==="all"||e.category_id===Number(f))&&(!$||e.name.includes($)));x(u,a`
      <div class="page-head">
        <h2>المنيو</h2>
        ${_?a`<div class="row">
          <button class="btn" data-add-cat type="button">+ قسم</button>
          <button class="btn btn-gold" data-add-item type="button" ${d.length?"":a`disabled`}>+ صنف</button></div>`:""}
      </div>

      ${_?a`<div class="section"><h3>الأقسام</h3>
        ${d.length?a`<div class="cat-list">${d.map(e=>a`
          <span class="cat-pill ${e.active?"":"off"}" data-cat-id="${e.id}">
            <span>${e.name}</span><span class="muted num" style="font-size:12px">(${b.filter(s=>s.category_id===e.id).length})</span>
            <button class="btn btn-sm btn-ghost" data-edit-cat type="button" aria-label="تعديل">✎</button>
          </span>`)}</div>`:j("لا توجد أقسام",'ابدأ بإضافة قسم مثل "قهوة ساخنة".')}
      </div>`:a`<p class="muted" style="margin-bottom:12px">عند إيقاف صنف يبقى ظاهراً في منيو الزبائن مكتوباً عليه "نفد حالياً" ولا يمكن طلبه.</p>`}

      <div class="filters">
        <input class="input" type="search" placeholder="بحث عن صنف…" value="${$}" data-search style="max-width:240px">
        <select class="input" data-filter style="width:auto">
          <option value="all">كل الأقسام</option>
          ${d.map(e=>a`<option value="${e.id}" ${String(e.id)===String(f)?a`selected`:""}>${e.name}</option>`)}
        </select>
      </div>

      ${t.length?a`<div class="table-wrap"><table class="data">
        <thead><tr><th>الصنف</th><th>القسم</th><th>السعر</th><th>المخزون</th><th>متوفر</th>${_?a`<th></th>`:""}</tr></thead>
        <tbody>${t.map(e=>a`<tr data-item-id="${e.id}">
          <td class="wrap"><b>${e.name}</b>${e.name_en?a` <span class="muted" dir="ltr" style="font-size:12px">${e.name_en}</span>`:""}${e.sold_out?a` <span class="badge badge-danger">نفد</span>`:""}${e.description?a`<div class="muted" style="font-size:12px">${e.description}</div>`:""}</td>
          <td>${B(e.category_id)}</td>
          <td class="num">${H(e.price)}</td>
          <td class="num">${e.track_stock?a`<span class="badge ${e.stock_qty<=0?"badge-danger":e.stock_qty<=e.low_stock_threshold?"badge-warn":""}">${e.stock_qty}</span>`:a`<span class="muted">—</span>`}</td>
          <td>${R(a`data-avail`,e.available,false,"متوفر")}</td>
          ${_?a`<td><div class="row">
            <button class="btn btn-sm" data-edit-item type="button">تعديل</button>
            <button class="btn btn-sm btn-danger" data-del-item type="button">حذف</button></div></td>`:""}
        </tr>`)}</tbody></table></div>`:j(b.length?"لا توجد نتائج":"لا توجد أصناف بعد")}`)}function L(t=null){const e=I(t?"تعديل القسم":"قسم جديد",a`
      <form novalidate>
        <div class="field"><label for="c-name">اسم القسم</label>
          <input class="input" id="c-name" name="name" maxlength="60" required value="${t?.name??""}"></div>
        <div class="field"><label for="c-sort">ترتيب الظهور (الأصغر أولاً)</label>
          <input class="input" id="c-sort" name="sort" type="number" step="1" value="${t?.sort??d.length+1}"></div>
        <label class="check" style="margin-bottom:14px"><input type="checkbox" name="active" ${t?.active===false?"":a`checked`}> القسم ظاهر للزبائن</label>
        <p class="form-error" role="alert"></p>
        <div class="row">
          <button class="btn btn-gold" type="submit">حفظ</button>
          ${t?a`<button class="btn btn-danger" type="button" data-del>حذف القسم</button>`:""}
        </div>
      </form>`);const s=m("form",e.body);const r=m(".form-error",s);s.addEventListener("submit",async i=>{i.preventDefault();const l=F(s);const n={name:(l.name||"").trim(),sort:g(l.sort,0),active:!!l.active};if(!n.name){r.textContent="اسم القسم مطلوب.";return}await z(s.querySelector("[type=submit]"),async()=>{const o=t?c.from("categories").update(n).eq("id",t.id):c.from("categories").insert(n);const{error:h}=await o;if(h){r.textContent=y(h);return}e.close();p("تم حفظ القسم","success");v()})});m("[data-del]",s)?.addEventListener("click",async()=>{if(!await D(`حذف قسم "${t.name}"؟ لا يمكن حذف قسم يحتوي أصنافاً.`,{danger:true,okLabel:"حذف"}))return;const{error:i}=await c.from("categories").delete().eq("id",t.id);if(i){p(i.code==="23503"?"لا يمكن حذف قسم يحتوي أصنافاً. انقل الأصناف أو احذفها أولاً، أو أخفِ القسم.":y(i),"error");return}e.close();p("تم حذف القسم","success");v()})}function E(t=null){const e=I(t?"تعديل الصنف":"صنف جديد",a`
      <form novalidate>
        <div class="field"><label for="i-name">اسم الصنف</label>
          <input class="input" id="i-name" name="name" maxlength="80" required value="${t?.name??""}"></div>
        <div class="field"><label for="i-en">الاسم بالإنكليزي (اختياري، يظهر تحت الاسم)</label>
          <input class="input" id="i-en" name="name_en" maxlength="80" dir="ltr" value="${t?.name_en??""}"></div>
        <div class="grid-2">
          <div class="field"><label for="i-cat">القسم</label>
            <select class="input" id="i-cat" name="category_id">${d.map(l=>a`<option value="${l.id}" ${(t?.category_id??(f!=="all"?Number(f):d[0]?.id))===l.id?a`selected`:""}>${l.name}</option>`)}</select></div>
          <div class="field"><label for="i-price">السعر (${q.settings.currency})</label>
            <input class="input" id="i-price" name="price" type="number" min="0" step="1" inputmode="numeric" required value="${t?.price??""}"></div>
        </div>
        <div class="field"><label for="i-desc">الوصف (اختياري)</label>
          <textarea class="input" id="i-desc" name="description" maxlength="300">${t?.description??""}</textarea></div>
        <div class="field"><label for="i-img">رابط صورة (اختياري، يبدأ بـ https://)</label>
          <input class="input" id="i-img" name="image_url" type="url" dir="ltr" maxlength="500" value="${t?.image_url??""}"></div>
        <div class="grid-2">
          <div class="field"><label for="i-sort">ترتيب الظهور</label>
            <input class="input" id="i-sort" name="sort" type="number" step="1" value="${t?.sort??0}"></div>
          <div class="field"><label for="i-low">تنبيه المخزون المنخفض عند</label>
            <input class="input" id="i-low" name="low_stock_threshold" type="number" min="0" step="1" value="${t?.low_stock_threshold??5}"></div>
        </div>
        <label class="check" style="margin-bottom:8px"><input type="checkbox" name="available" ${t?.available===false?"":a`checked`}> متوفر للطلب (إذا أُلغي التحديد يظهر "نفد حالياً")</label><br>
        <label class="check" style="margin-bottom:8px"><input type="checkbox" name="track_stock" data-track ${t?.track_stock?a`checked`:""}> تتبّع المخزون لهذا الصنف</label>
        ${!t?a`<div class="field hidden" data-initial><label for="i-qty">الكمية الافتتاحية</label>
          <input class="input" id="i-qty" name="initial_qty" type="number" min="0" step="1" value="0"></div>`:""}
        ${t?.track_stock?a`<p class="muted" style="font-size:13px">لتعديل الكمية استخدم تبويب "المخزون" (حتى تُسجَّل كل حركة في الجرد).</p>`:""}
        <p class="form-error" role="alert" style="margin-top:10px"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const s=m("form",e.body);const r=m(".form-error",s);const i=m("[data-initial]",s);m("[data-track]",s).addEventListener("change",l=>i?.classList.toggle("hidden",!l.target.checked));s.addEventListener("submit",async l=>{l.preventDefault();const n=F(s);const o={name:(n.name||"").trim(),name_en:(n.name_en||"").trim()||null,category_id:g(n.category_id),price:g(n.price),description:(n.description||"").trim()||null,image_url:(n.image_url||"").trim()||null,sort:g(n.sort,0),low_stock_threshold:g(n.low_stock_threshold,5),available:!!n.available,track_stock:!!n.track_stock};if(!o.name){r.textContent="اسم الصنف مطلوب.";return}if(o.price===null||o.price<0){r.textContent="أدخل سعراً صحيحاً (رقم بدون كسور).";return}if(o.image_url&&!O(o.image_url)){r.textContent="رابط الصورة يجب أن يبدأ بـ https://";return}if(o.low_stock_threshold===null||o.low_stock_threshold<0){r.textContent="حد التنبيه غير صالح.";return}const h=g(n.initial_qty,0);await z(s.querySelector("[type=submit]"),async()=>{let T;if(t){const{error:w}=await c.from("menu_items").update(o).eq("id",t.id);if(w){r.textContent=y(w);return}}else{const{data:w,error:N}=await c.from("menu_items").insert(o).select("id").single();if(N){r.textContent=y(N);return}T=w;if(o.track_stock&&h>0){const{error:M}=await c.rpc("adjust_stock",{p_item_id:T.id,p_change:h,p_reason:"restock",p_note:"رصيد افتتاحي"});if(M)p(`تم حفظ الصنف لكن تعذّر تسجيل الكمية: ${y(M)}`,"error")}}e.close();p("تم حفظ الصنف","success");v()})})}u.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return v();if(t.target.closest("[data-add-cat]"))return L();if(t.target.closest("[data-add-item]"))return E();const e=t.target.closest("[data-cat-id]");if(e&&t.target.closest("[data-edit-cat]"))return L(d.find(i=>i.id===Number(e.dataset.catId)));const s=t.target.closest("[data-item-id]");if(!s)return;const r=b.find(i=>i.id===Number(s.dataset.itemId));if(t.target.closest("[data-edit-item]"))return E(r);if(t.target.closest("[data-del-item]")){if(!await D(`حذف "${r.name}" نهائياً؟ الطلبات السابقة تبقى محفوظة في التقارير. يُفضَّل إيقافه بدلاً من حذفه.`,{danger:true,okLabel:"حذف"}))return;const{error:i}=await c.from("menu_items").delete().eq("id",r.id);if(i)return S(i);p("تم حذف الصنف","success");v()}});u.addEventListener("change",async t=>{if(t.target.matches("[data-filter]")){f=t.target.value;k();return}if(t.target.matches("[data-avail]")){const e=Number(t.target.closest("[data-item-id]").dataset.itemId);const s=t.target.checked;t.target.disabled=true;const{error:r}=await c.rpc("set_item_available",{p_item_id:e,p_available:s});t.target.disabled=false;if(r){t.target.checked=!s;S(r);return}const i=b.find(l=>l.id===e);if(i){i.available=s;i.sold_out=!s||i.track_stock&&i.stock_qty<=0}p(s?`"${i?.name}" متوفر الآن`:`"${i?.name}" يظهر الآن للزبائن: نفد حالياً`,"success");k()}});let C;u.addEventListener("input",t=>{if(!t.target.matches("[data-search]"))return;clearTimeout(C);C=setTimeout(()=>{$=t.target.value.trim();k();const e=m("[data-search]",u);e.focus();e.setSelectionRange(e.value.length,e.value.length)},250)});v()}
