import{sb as o,html as n,setHTML as f,$ as v,toast as g,toastError as h,errMsg as $,withBusy as x,confirmDialog as D,openModal as k,formData as T,fmtDateTime as y}from"../common.js";import{loadingTpl as S,errorTpl as L,emptyTpl as q,switchTpl as E}from"./util.js";function w(r){if(!r)return"";const i=new Date(r);return new Date(i.getTime()-i.getTimezoneOffset()*6e4).toISOString().slice(0,16)}export function mount(r){let i=[];async function c(){f(r,S());const{data:t,error:e}=await o.from("events").select("*").order("starts_at",{ascending:true,nullsFirst:true});if(e){f(r,L(e));return}i=t;b()}function _(t){const e=Date.now();if(!t.active)return n`<span class="badge">موقوفة</span>`;if(t.ends_at&&new Date(t.ends_at)<=e)return n`<span class="badge badge-danger">انتهت</span>`;if(t.starts_at&&new Date(t.starts_at)>e)return n`<span class="badge badge-warn">قادمة</span>`;return n`<span class="badge badge-ok">ظاهرة الآن</span>`}function b(){f(r,n`
      <div class="page-head"><h2>الفعاليات</h2><button class="btn btn-gold" data-add type="button">+ فعالية</button></div>
      <p class="muted" style="margin-bottom:12px">الفعاليات المفعّلة وغير المنتهية تظهر للزبائن في صندوق "🎉 الفعاليات" بصفحة المنيو.</p>
      ${i.length?n`<div class="table-wrap"><table class="data">
        <thead><tr><th>الفعالية</th><th>الموعد</th><th>الحالة</th><th>تفعيل</th><th></th></tr></thead>
        <tbody>${i.map(t=>n`<tr data-id="${t.id}">
          <td class="wrap"><b>${t.title}</b>${t.description?n`<div class="muted" style="font-size:12px">${t.description}</div>`:""}</td>
          <td class="num" style="font-size:12px">${t.starts_at?y(t.starts_at):"—"}<br>${t.ends_at?`حتى ${y(t.ends_at)}`:"بدون نهاية"}</td>
          <td>${_(t)}</td>
          <td>${E(n`data-active`,t.active,false,"تفعيل")}</td>
          <td><div class="row"><button class="btn btn-sm" data-edit type="button">تعديل</button>
            <button class="btn btn-sm btn-danger" data-del type="button">حذف</button></div></td></tr>`)}
        </tbody></table></div>`:q("لا توجد فعاليات","أضف فعالية مثل: أمسية موسيقية، نقل مباراة، ورشة قهوة…")}`)}function p(t=null){const e=k(t?"تعديل الفعالية":"فعالية جديدة",n`
      <form novalidate>
        <div class="field"><label for="ev-title">عنوان الفعالية</label>
          <input class="input" id="ev-title" name="title" maxlength="80" required value="${t?.title??""}"></div>
        <div class="field"><label for="ev-desc">تفاصيل (اختياري)</label>
          <textarea class="input" id="ev-desc" name="description" maxlength="300">${t?.description??""}</textarea></div>
        <div class="grid-2">
          <div class="field"><label for="ev-start">تبدأ (اختياري)</label>
            <input class="input" id="ev-start" name="starts_at" type="datetime-local" value="${w(t?.starts_at)}"></div>
          <div class="field"><label for="ev-end">تنتهي (اختياري — تختفي بعدها تلقائياً)</label>
            <input class="input" id="ev-end" name="ends_at" type="datetime-local" value="${w(t?.ends_at)}"></div>
        </div>
        <label class="check" style="margin-bottom:12px"><input type="checkbox" name="active" ${t?.active===false?"":n`checked`}> ظاهرة للزبائن</label>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const a=v("form",e.body);const s=v(".form-error",a);a.addEventListener("submit",async u=>{u.preventDefault();const d=T(a);const l={title:(d.title||"").trim(),description:(d.description||"").trim()||null,starts_at:d.starts_at?new Date(d.starts_at).toISOString():null,ends_at:d.ends_at?new Date(d.ends_at).toISOString():null,active:!!d.active};if(!l.title){s.textContent="عنوان الفعالية مطلوب.";return}if(l.starts_at&&l.ends_at&&l.ends_at<=l.starts_at){s.textContent="وقت النهاية يجب أن يكون بعد البداية.";return}await x(a.querySelector("[type=submit]"),async()=>{const{error:m}=t?await o.from("events").update(l).eq("id",t.id):await o.from("events").insert(l);if(m){s.textContent=$(m);return}e.close();g("تم حفظ الفعالية","success");c()})})}r.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return c();if(t.target.closest("[data-add]"))return p();const e=t.target.closest("[data-id]");if(!e)return;const a=i.find(s=>s.id===Number(e.dataset.id));if(t.target.closest("[data-edit]"))return p(a);if(t.target.closest("[data-del]")){if(!await D(`حذف الفعالية "${a.title}"؟`,{danger:true,okLabel:"حذف"}))return;const{error:s}=await o.from("events").delete().eq("id",a.id);if(s)return h(s);g("تم حذف الفعالية","success");c()}});r.addEventListener("change",async t=>{if(!t.target.matches("[data-active]"))return;const e=Number(t.target.closest("[data-id]").dataset.id);const a=t.target.checked;const{error:s}=await o.from("events").update({active:a}).eq("id",e);if(s){t.target.checked=!a;h(s);return}i.find(u=>u.id===e).active=a;b()});c()}
