import{sb as p,html as f,setHTML as u,$ as c,toast as v,errMsg as b,withBusy as g,formData as h}from"../common.js";import{loadingTpl as _,errorTpl as x}from"./util.js";export function mount(n,l){async function d(){u(n,_());try{await l.loadSettings()}catch(e){u(n,x(e));return}o()}function o(){const e=l.settings;u(n,f`
      <div class="page-head"><h2>الإعدادات</h2></div>
      <form class="card" style="max-width:560px" novalidate>
        <div class="field"><label for="st-name">اسم الكافيه</label>
          <input class="input" id="st-name" name="cafe_name" maxlength="60" required value="${e.cafe_name}"></div>
        <div class="field"><label for="st-tag">العبارة في غلاف المنيو</label>
          <input class="input" id="st-tag" name="tagline" maxlength="120" value="${e.tagline??""}"></div>
        <div class="field"><label for="st-addr">العنوان (يظهر أسفل المنيو)</label>
          <input class="input" id="st-addr" name="address" maxlength="150" value="${e.address??""}"></div>
        <div class="grid-2">
          <div class="field"><label for="st-phone">رقم الهاتف</label>
            <input class="input" id="st-phone" name="phone" maxlength="40" dir="ltr" value="${e.phone??""}"></div>
          <div class="field"><label for="st-hours">أوقات الدوام</label>
            <input class="input" id="st-hours" name="opening_hours" maxlength="80" placeholder="يومياً 8 صباحاً – 12 ليلاً" value="${e.opening_hours??""}"></div>
        </div>
        <div class="field"><label for="st-cur">رمز العملة</label>
          <input class="input" id="st-cur" name="currency" maxlength="10" required value="${e.currency}"></div>
        <div class="grid-2">
          <div class="field"><label for="st-srv">رسوم الخدمة %</label>
            <input class="input" id="st-srv" name="service_percent" type="number" min="0" max="100" step="0.01" value="${Number(e.service_percent)}"></div>
          <div class="field"><label for="st-tax">الضريبة %</label>
            <input class="input" id="st-tax" name="tax_percent" type="number" min="0" max="100" step="0.01" value="${Number(e.tax_percent)}"></div>
        </div>
        <div class="field"><label for="st-late">يُعتبر الطلب متأخراً بعد (دقيقة)</label>
          <input class="input" id="st-late" name="late_minutes" type="number" min="1" max="240" step="1" value="${e.late_minutes}"></div>
        <p class="muted" style="font-size:13px;margin-bottom:12px">الخدمة والضريبة تُحسبان على المبلغ بعد الخصم، وتُطبَّقان على الطلبات الجديدة فقط.</p>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" type="submit">حفظ الإعدادات</button>
      </form>`);const i=c("form",n);const s=c(".form-error",i);i.addEventListener("submit",async m=>{m.preventDefault();const t=h(i);const a={cafe_name:t.cafe_name.trim(),currency:t.currency.trim(),service_percent:Number(t.service_percent||0),tax_percent:Number(t.tax_percent||0),late_minutes:Number(t.late_minutes),tagline:(t.tagline||"").trim()||"أكثر من مجرد قهوة..",address:(t.address||"").trim()||null,phone:(t.phone||"").trim()||null,opening_hours:(t.opening_hours||"").trim()||null};if(!a.cafe_name||!a.currency){s.textContent="اسم الكافيه والعملة مطلوبان.";return}if([a.service_percent,a.tax_percent].some(r=>!(r>=0&&r<=100))){s.textContent="النسب بين 0 و 100.";return}if(!Number.isInteger(a.late_minutes)||a.late_minutes<1||a.late_minutes>240){s.textContent="مدة التأخير بين 1 و 240 دقيقة.";return}await g(i.querySelector("[type=submit]"),async()=>{const{error:r}=await p.from("settings").update(a).eq("id",1);if(r){s.textContent=b(r);return}await l.loadSettings();s.textContent="";v("تم حفظ الإعدادات","success")})})}n.addEventListener("click",e=>{if(e.target.closest("[data-retry]"))d()});d()}
