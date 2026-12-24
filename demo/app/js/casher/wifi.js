import{sb as x,html as i,setHTML as y,$ as b,$$ as k,toast as _,errMsg as $,withBusy as z,confirmDialog as C}from"../common.js";import{loadingTpl as L,errorTpl as T,switchTpl as I}from"./util.js";export function mount(s,m){let a=false;let e=[];let n=null;async function c(){y(s,L());const[t,r]=await Promise.all([x.from("settings").select("wifi_lock, allowed_networks").maybeSingle(),x.rpc("my_network_ip")]);if(t.error){y(s,T(t.error));return}a=t.data.wifi_lock;e=[...t.data.allowed_networks||[]];n=r.error?null:r.data;o()}const p=()=>n?.ip&&e.some(t=>v(n.ip,t));function o(){y(s,i`
      <div class="page-head"><h2>شبكة الواي فاي</h2>
        ${a?i`<span class="badge badge-ok">🔒 القفل مفعّل</span>`:i`<span class="badge">🔓 القفل متوقف</span>`}</div>

      <div class="card section" style="max-width:640px">
        <p style="margin-bottom:10px">عند تفعيل القفل، <b>لا يستطيع أحد رؤية المنيو أو إرسال طلب إلا من شبكة الكافيه</b>.
          من يحفظ صورة QR ويحاول الطلب من خارج الكافيه سيُرفض طلبه من قاعدة البيانات مباشرة.</p>
        <p class="muted" style="font-size:13px">لوحة الكاشير والمطبخ لا تتأثر بالقفل.</p>
      </div>

      <div class="card section" style="max-width:640px">
        <h3 style="font-size:16px;margin-bottom:8px">عنوان شبكتك الآن</h3>
        ${n?.ip?i`<p><b class="num" dir="ltr">${n.ip}</b>
            ${p()?i` <span class="badge badge-ok">ضمن القائمة</span>`:i` <span class="badge badge-warn">ليس ضمن القائمة</span>`}</p>
          <p class="muted" style="font-size:13px;margin:6px 0 10px">تأكد أن هذا الجهاز متصل بواي فاي الكافيه (وليس بيانات الجوال) قبل استخدام هذا العنوان.</p>
          <button class="btn" data-use-mine type="button" ${p()?i`disabled`:""}>+ استخدم شبكتي الحالية</button>`:i`<p class="muted">تعذّر معرفة عنوان الشبكة الحالي.</p>`}
      </div>

      <div class="card section" style="max-width:640px">
        <h3 style="font-size:16px;margin-bottom:8px">الشبكات المسموحة</h3>
        <div data-list>${e.length?e.map((t,r)=>i`
          <div class="row" style="margin-bottom:8px" data-i="${r}">
            <input class="input num" dir="ltr" data-net value="${t}" style="flex:1" aria-label="عنوان الشبكة">
            <button class="btn btn-sm btn-danger" data-remove type="button">حذف</button>
          </div>`):i`<p class="muted" style="margin-bottom:8px">لا توجد عناوين بعد.</p>`}</div>
        <button class="btn btn-sm" data-add type="button" ${e.length>=10?i`disabled`:""}>+ إضافة عنوان يدوياً</button>

        <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
        <label class="row" style="justify-content:space-between;margin-bottom:14px">
          <span><b>تفعيل القفل</b><br><span class="muted" style="font-size:13px">الطلب فقط من الشبكات أعلاه</span></span>
          ${I(i`data-lock`,a,false,"تفعيل القفل")}
        </label>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-gold" data-save type="button">حفظ</button>
      </div>

      <div class="card" style="max-width:640px">
        <h3 style="font-size:16px;margin-bottom:8px">⚠️ مهم</h3>
        <ul class="muted" style="font-size:13px;padding-inline-start:18px;line-height:1.9">
          <li>عنوان إنترنت الكافيه قد يتغير عند إعادة تشغيل الراوتر أو من مزوّد الإنترنت. إذا اشتكى الزبائن أن المنيو لا يفتح وهم على الواي فاي، افتح هذه الصفحة من جهاز متصل بالواي فاي واضغط "استخدم شبكتي الحالية" ثم "حفظ".</li>
          <li>الزبون الذي يستخدم بيانات الجوال (4G) لن يستطيع الطلب؛ ستظهر له رسالة تطلب الاتصال بالواي فاي.</li>
          <li>إذا كان للكافيه أكثر من خط إنترنت، أضف عنوان كل خط.</li>
        </ul>
      </div>`)}function l(){return k("[data-net]",s).map(t=>t.value.trim()).filter(Boolean)}s.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return c();if(t.target.closest("[data-use-mine]")&&n?.suggested){e=l();e.push(n.suggested);a=b("[data-lock]",s).checked;o();return}if(t.target.closest("[data-add]")){e=l();e.push("");a=b("[data-lock]",s).checked;o();k("[data-net]",s).pop()?.focus();return}const r=t.target.closest("[data-remove]");if(r){e=l();const u=Number(r.closest("[data-i]").dataset.i);e.splice(u,1);a=b("[data-lock]",s).checked;o();return}const h=t.target.closest("[data-save]");if(h){const u=b(".form-error",s);u.textContent="";const f=l();const g=b("[data-lock]",s).checked;if(g&&!f.length){u.textContent="أضف عنوان شبكة واحد على الأقل قبل تفعيل القفل.";return}if(g&&n?.ip&&!f.some(d=>v(n.ip,d))){const d=await C("شبكتك الحالية ليست ضمن القائمة. إذا كنت داخل الكافيه الآن فالأرجح أن العنوان خاطئ وسيُمنع الزبائن من الطلب. هل تريد المتابعة؟",{okLabel:"متابعة على أي حال",danger:true});if(!d)return}await z(h,async()=>{const{data:d,error:w}=await x.rpc("set_wifi_lock",{p_enabled:g,p_networks:f});if(w){u.textContent=$(w);return}a=d.wifi_lock;e=[...d.allowed_networks];m.settings.wifi_lock=a;o();_(a?"تم تفعيل قفل الواي فاي":"تم الحفظ — القفل متوقف","success")})}});c()}function v(s,m){const[a,e]=String(m).split("/");if(!s.includes("."))return true;if(!a.includes("."))return false;const n=e===void 0?32:Number(e);const c=o=>o.split(".").reduce((l,t)=>(l<<8)+(Number(t)&255),0)>>>0;const p=n===0?0:~0<<32-n>>>0;return(c(s)&p)===(c(a)&p)}
