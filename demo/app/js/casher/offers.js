import{sb as u,html as a,setHTML as g,$ as f,money as T,toast as h,toastError as w,errMsg as q,withBusy as C,confirmDialog as E,openModal as N,formData as I,fmtDateTime as x}from"../common.js";import{loadingTpl as M,errorTpl as O,emptyTpl as z,switchTpl as B}from"./util.js";function D(o){if(!o)return"";const c=new Date(o);return new Date(c.getTime()-c.getTimezoneOffset()*6e4).toISOString().slice(0,16)}export function mount(o){let c=[];let m=[];let v=[];async function p(){g(o,M());const[t,e,n]=await Promise.all([u.from("offers").select("*").order("created_at",{ascending:false}),u.from("categories").select("id, name").order("sort"),u.from("menu_items").select("id, name").order("name")]);const i=t.error||e.error||n.error;if(i){g(o,O(i));return}[c,m,v]=[t.data,e.data,n.data];_()}const L=t=>t.item_id?`الصنف: ${v.find(e=>e.id===t.item_id)?.name??"—"}`:t.category_id?`القسم: ${m.find(e=>e.id===t.category_id)?.name??"—"}`:"كل المنيو";const k=t=>t.discount_type==="none"?"بدون خصم":t.discount_type==="percent"?`${Number(t.discount_value)}%`:T(t.discount_value);function S(t){const e=Date.now();if(!t.active)return a`<span class="badge">موقوف</span>`;if(t.starts_at&&new Date(t.starts_at)>e)return a`<span class="badge badge-warn">لم يبدأ</span>`;if(t.ends_at&&new Date(t.ends_at)<=e)return a`<span class="badge badge-danger">منتهي</span>`;return a`<span class="badge badge-ok">فعّال الآن</span>`}function _(){g(o,a`
      <div class="page-head"><h2>العروض</h2><button class="btn btn-gold" data-add type="button">+ عرض</button></div>
      <p class="muted" style="margin-bottom:12px">العروض الفعّالة تظهر للزبائن في صندوق "عروض Mr Black" بصفحة المنيو. إذا انطبق أكثر من خصم على صنف يُطبَّق الأكبر فقط، والخصم يُحسب على السيرفر. نوع "إعلان بدون خصم" يظهر للزبائن فقط ولا يغيّر الأسعار.</p>
      ${c.length?a`<div class="table-wrap"><table class="data">
        <thead><tr><th>العرض</th><th>الخصم</th><th>يُطبَّق على</th><th>الفترة</th><th>الحالة</th><th>تفعيل</th><th></th></tr></thead>
        <tbody>${c.map(t=>a`<tr data-id="${t.id}">
          <td class="wrap"><b>${t.title}</b>${t.description?a`<div class="muted" style="font-size:12px">${t.description}</div>`:""}</td>
          <td class="num">${k(t)}</td><td>${L(t)}</td>
          <td class="num" style="font-size:12px">${t.starts_at?x(t.starts_at):"الآن"}<br>${t.ends_at?`حتى ${x(t.ends_at)}`:"بدون نهاية"}</td>
          <td>${S(t)}</td>
          <td>${B(a`data-active`,t.active,false,"تفعيل")}</td>
          <td><div class="row"><button class="btn btn-sm" data-edit type="button">تعديل</button>
            <button class="btn btn-sm btn-danger" data-del type="button">حذف</button></div></td></tr>`)}
        </tbody></table></div>`:z("لا توجد عروض","أنشئ عرضاً بنسبة أو مبلغ ثابت على صنف أو قسم أو كل المنيو.")}`)}function y(t=null){const e=t?.item_id?"item":t?.category_id?"category":"all";const n=N(t?"تعديل العرض":"عرض جديد",a`
      <form novalidate>
        <div class="field"><label for="of-title">عنوان العرض</label>
          <input class="input" id="of-title" name="title" maxlength="80" required value="${t?.title??""}"></div>
        <div class="field"><label for="of-desc">وصف (اختياري)</label>
          <input class="input" id="of-desc" name="description" maxlength="300" value="${t?.description??""}"></div>
        <div class="grid-2">
          <div class="field"><label for="of-type">نوع الخصم</label>
            <select class="input" id="of-type" name="discount_type">
              <option value="percent" ${t?.discount_type!=="fixed"?a`selected`:""}>نسبة %</option>
              <option value="fixed" ${t?.discount_type==="fixed"?a`selected`:""}>مبلغ ثابت</option>
              <option value="none" ${t?.discount_type==="none"?a`selected`:""}>إعلان بدون خصم</option></select></div>
          <div class="field ${t?.discount_type==="none"?"hidden":""}" data-val><label for="of-val">القيمة</label>
            <input class="input" id="of-val" name="discount_value" type="number" min="1" step="1" required value="${t?Number(t.discount_value):""}"></div>
        </div>
        <div class="field"><label for="of-scope">يُطبَّق على</label>
          <select class="input" id="of-scope" name="scope">
            <option value="all" ${e==="all"?a`selected`:""}>كل المنيو</option>
            <option value="category" ${e==="category"?a`selected`:""}>قسم محدد</option>
            <option value="item" ${e==="item"?a`selected`:""}>صنف محدد</option></select></div>
        <div class="field ${e==="category"?"":"hidden"}" data-for="category"><label for="of-cat">القسم</label>
          <select class="input" id="of-cat" name="category_id">${m.map(d=>a`<option value="${d.id}" ${t?.category_id===d.id?a`selected`:""}>${d.name}</option>`)}</select></div>
        <div class="field ${e==="item"?"":"hidden"}" data-for="item"><label for="of-item">الصنف</label>
          <select class="input" id="of-item" name="item_id">${v.map(d=>a`<option value="${d.id}" ${t?.item_id===d.id?a`selected`:""}>${d.name}</option>`)}</select></div>
        <div class="grid-2">
          <div class="field"><label for="of-start">يبدأ (اختياري)</label>
            <input class="input" id="of-start" name="starts_at" type="datetime-local" value="${D(t?.starts_at)}"></div>
          <div class="field"><label for="of-end">ينتهي (اختياري)</label>
            <input class="input" id="of-end" name="ends_at" type="datetime-local" value="${D(t?.ends_at)}"></div>
        </div>
        <label class="check" style="margin-bottom:12px"><input type="checkbox" name="active" ${t?.active===false?"":a`checked`}> العرض مفعّل</label>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const i=f("form",n.body);const l=f(".form-error",i);f("#of-type",i).addEventListener("change",d=>{f("[data-val]",i).classList.toggle("hidden",d.target.value==="none")});f("#of-scope",i).addEventListener("change",d=>{i.querySelectorAll("[data-for]").forEach(s=>s.classList.toggle("hidden",s.dataset.for!==d.target.value))});i.addEventListener("submit",async d=>{d.preventDefault();const s=I(i);const b=s.discount_type==="none"?1:Number(s.discount_value);const r={title:(s.title||"").trim(),description:(s.description||"").trim()||null,discount_type:s.discount_type,discount_value:b,category_id:s.scope==="category"?Number(s.category_id):null,item_id:s.scope==="item"?Number(s.item_id):null,starts_at:s.starts_at?new Date(s.starts_at).toISOString():null,ends_at:s.ends_at?new Date(s.ends_at).toISOString():null,active:!!s.active};if(!r.title){l.textContent="عنوان العرض مطلوب.";return}if(!(b>0)){l.textContent="قيمة الخصم يجب أن تكون أكبر من صفر.";return}if(r.discount_type==="percent"&&b>100){l.textContent="النسبة لا تتجاوز 100%.";return}if(r.starts_at&&r.ends_at&&r.ends_at<=r.starts_at){l.textContent="تاريخ النهاية يجب أن يكون بعد البداية.";return}if(s.scope==="category"&&!r.category_id){l.textContent="اختر قسماً.";return}if(s.scope==="item"&&!r.item_id){l.textContent="اختر صنفاً.";return}await C(i.querySelector("[type=submit]"),async()=>{const{error:$}=t?await u.from("offers").update(r).eq("id",t.id):await u.from("offers").insert(r);if($){l.textContent=q($);return}n.close();h("تم حفظ العرض","success");p()})})}o.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return p();if(t.target.closest("[data-add]"))return y();const e=t.target.closest("[data-id]");if(!e)return;const n=c.find(i=>i.id===Number(e.dataset.id));if(t.target.closest("[data-edit]"))return y(n);if(t.target.closest("[data-del]")){if(!await E(`حذف العرض "${n.title}"؟`,{danger:true,okLabel:"حذف"}))return;const{error:i}=await u.from("offers").delete().eq("id",n.id);if(i)return w(i);h("تم حذف العرض","success");p()}});o.addEventListener("change",async t=>{if(!t.target.matches("[data-active]"))return;const e=Number(t.target.closest("[data-id]").dataset.id);const n=t.target.checked;const{error:i}=await u.from("offers").update({active:n}).eq("id",e);if(i){t.target.checked=!n;w(i);return}c.find(l=>l.id===e).active=n;_()});p()}
