import{sb as v,html as s,setHTML as h,$ as b,toast as c,errMsg as p,withBusy as g,confirmDialog as _,openModal as w,formData as $,fmtDateTime as k,ROLE_LABELS as x}from"../common.js";import{loadingTpl as S,errorTpl as T,emptyTpl as F}from"./util.js";async function y(i){const{data:u,error:l}=await v.functions.invoke("manage-staff",{body:i});if(l){let d=null;try{d=(await l.context.json()).error}catch{}throw new Error(d||"تعذّر الاتصال بخدمة الموظفين. تحقق من الإنترنت وحاول مرة أخرى.")}return u}const L=i=>s`${Object.entries(x).map(([u,l])=>s`<option value="${u}" ${i===u?s`selected`:""}>${l}</option>`)}`;export function mount(i,u){let l=[];const d=u.profile.id;async function m(){h(i,S());const{data:t,error:r}=await v.from("profiles").select("id, full_name, role, active, email, created_at").order("created_at");if(r){h(i,T(r));return}l=t;q()}function q(){h(i,s`
      <div class="page-head"><h2>الموظفون</h2><button class="btn btn-gold" data-add type="button">+ موظف</button></div>
      <p class="muted" style="margin-bottom:12px">
        <b>مدير</b>: كل الصلاحيات · <b>كاشير</b>: الطلبات وتوفر الأصناف · <b>مطبخ</b>: شاشة المطبخ فقط. كل الموظفين يستطيعون استخدام المساعد الذكي.</p>
      ${l.length?s`<div class="table-wrap"><table class="data">
        <thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>أُضيف</th><th></th></tr></thead>
        <tbody>${l.map(t=>s`<tr data-id="${t.id}">
          <td><b>${t.full_name}</b>${t.id===d?s` <span class="badge badge-gold">أنت</span>`:""}</td>
          <td dir="ltr" style="text-align:end">${t.email??"—"}</td>
          <td>${x[t.role]}</td>
          <td>${t.active?s`<span class="badge badge-ok">فعّال</span>`:s`<span class="badge badge-danger">معطّل</span>`}</td>
          <td class="num" style="font-size:12px">${k(t.created_at)}</td>
          <td><div class="row">
            <button class="btn btn-sm" data-edit type="button">تعديل</button>
            <button class="btn btn-sm" data-pass type="button">كلمة المرور</button>
            ${t.id!==d?s`
              <button class="btn btn-sm ${t.active?"btn-danger":"btn-ok"}" data-toggle type="button">${t.active?"تعطيل":"تفعيل"}</button>
              <button class="btn btn-sm btn-danger" data-del type="button">حذف</button>`:""}
          </div></td></tr>`)}</tbody></table></div>`:F("لا يوجد موظفون")}`)}function C(){const t=w("موظف جديد",s`
      <form novalidate autocomplete="off">
        <div class="field"><label for="s-name">الاسم</label><input class="input" id="s-name" name="full_name" maxlength="80" required></div>
        <div class="field"><label for="s-email">البريد الإلكتروني (لتسجيل الدخول)</label>
          <input class="input" id="s-email" name="email" type="email" dir="ltr" required autocomplete="off"></div>
        <div class="field"><label for="s-pass">كلمة المرور (8 أحرف على الأقل)</label>
          <input class="input" id="s-pass" name="password" type="password" dir="ltr" minlength="8" maxlength="72" required autocomplete="new-password"></div>
        <div class="field"><label for="s-role">الدور</label><select class="input" id="s-role" name="role">${L("cashier")}</select></div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">إنشاء الحساب</button>
      </form>`);const r=b("form",t.body);const e=b(".form-error",r);r.addEventListener("submit",async o=>{o.preventDefault();const n=$(r);if(!n.full_name.trim()){e.textContent="الاسم مطلوب.";return}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(n.email.trim())){e.textContent="البريد الإلكتروني غير صالح.";return}if(n.password.length<8){e.textContent="كلمة المرور 8 أحرف على الأقل.";return}await g(r.querySelector("[type=submit]"),async()=>{try{await y({action:"create",full_name:n.full_name.trim(),email:n.email.trim(),password:n.password,role:n.role});t.close();c("تم إنشاء حساب الموظف. أعطه البريد وكلمة المرور بشكل خاص.","success",6e3);m()}catch(a){e.textContent=p(a)}})})}function E(t){const r=w(`تعديل — ${t.full_name}`,s`
      <form novalidate>
        <div class="field"><label for="e-name">الاسم</label><input class="input" id="e-name" name="full_name" maxlength="80" required value="${t.full_name}"></div>
        <div class="field"><label for="e-role">الدور</label><select class="input" id="e-role" name="role">${L(t.role)}</select></div>
        ${t.id===d?s`<p class="muted" style="font-size:13px;margin-bottom:10px">تنبيه: إذا غيّرت دورك من "مدير" ستفقد صلاحيات الإدارة فوراً.</p>`:""}
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ</button>
      </form>`);const e=b("form",r.body);const o=b(".form-error",e);e.addEventListener("submit",async n=>{n.preventDefault();const a=$(e);if(!a.full_name.trim()){o.textContent="الاسم مطلوب.";return}await g(e.querySelector("[type=submit]"),async()=>{const{error:f}=await v.from("profiles").update({full_name:a.full_name.trim(),role:a.role}).eq("id",t.id);if(f){o.textContent=p(f);return}r.close();c("تم الحفظ","success");if(t.id===d&&a.role!=="manager")location.reload();else m()})})}function D(t){const r=w(`كلمة مرور جديدة — ${t.full_name}`,s`
      <form novalidate autocomplete="off">
        <div class="field"><label for="p-new">كلمة المرور الجديدة (8 أحرف على الأقل)</label>
          <input class="input" id="p-new" name="password" type="password" dir="ltr" minlength="8" maxlength="72" required autocomplete="new-password"></div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">تغيير</button>
      </form>`);const e=b("form",r.body);const o=b(".form-error",e);e.addEventListener("submit",async n=>{n.preventDefault();const{password:a}=$(e);if(a.length<8){o.textContent="كلمة المرور 8 أحرف على الأقل.";return}await g(e.querySelector("[type=submit]"),async()=>{try{await y({action:"set_password",user_id:t.id,password:a});r.close();c("تم تغيير كلمة المرور","success")}catch(f){o.textContent=p(f)}})})}i.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return m();if(t.target.closest("[data-add]"))return C();const r=t.target.closest("[data-id]");if(!r)return;const e=l.find(a=>a.id===r.dataset.id);if(t.target.closest("[data-edit]"))return E(e);if(t.target.closest("[data-pass]"))return D(e);const o=t.target.closest("[data-toggle]");if(o){const a=!e.active;if(!a&&!await _(`تعطيل حساب ${e.full_name}؟ لن يستطيع تسجيل الدخول.`,{danger:true,okLabel:"تعطيل"}))return;return g(o,async()=>{try{await y({action:"set_active",user_id:e.id,active:a});c(a?"تم تفعيل الحساب":"تم تعطيل الحساب","success");m()}catch(f){c(p(f),"error")}})}const n=t.target.closest("[data-del]");if(n){if(!await _(`حذف حساب ${e.full_name} نهائياً؟ لا يمكن التراجع. (الطلبات السابقة تبقى في التقارير)`,{danger:true,okLabel:"حذف نهائي"}))return;return g(n,async()=>{try{await y({action:"delete",user_id:e.id});c("تم حذف الموظف","success");m()}catch(a){c(p(a),"error")}})}});m()}
