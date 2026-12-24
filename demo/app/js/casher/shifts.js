import{sb as p,html as n,setHTML as h,$ as c,money as e,fmtDateTime as m,errMsg as _,toast as $,withBusy as L,confirmDialog as D,formData as z}from"../common.js";import{loadingTpl as q,errorTpl as E,emptyTpl as S,intOr as g,printTpl as B}from"./util.js";export function mount(r,y){let v=[];async function u(){h(r,q());await y.refreshShift();const{data:t,error:a}=await p.from("shifts").select("*").order("opened_at",{ascending:false}).limit(30);if(a){h(r,E(a));return}const d=new Map(((await p.from("profiles").select("id, full_name")).data||[]).map(s=>[s.id,s.full_name]));v=t.map(s=>({...s,opener:d.get(s.opened_by),closer:d.get(s.closed_by)}));C()}const T=t=>t==null?"—":t===0?n`<span class="badge badge-ok">مطابق ✓</span>`:t>0?n`<span class="badge badge-warn num">زيادة ${e(t)}</span>`:n`<span class="badge badge-danger num">نقص ${e(-t)}</span>`;function C(){const t=y.shift;h(r,n`
      ${t?n`
        <div class="kpis">
          <div class="kpi"><small>بداية الصندوق</small><b>${e(t.opening_cash)}</b></div>
          <div class="kpi ok"><small>💵 مبيعات كاش</small><b>${e(t.cash_sales)}</b></div>
          <div class="kpi"><small>💳 مبيعات بطاقة</small><b>${e(t.card_sales)}</b></div>
          <div class="kpi danger"><small>مصاريف من الصندوق</small><b>${e(t.cash_expenses)}</b></div>
          <div class="kpi gold"><small>المتوقع في الصندوق الآن</small><b>${e(t.expected_cash)}</b></div>
          <div class="kpi"><small>طلبات محصّلة</small><b class="num">${t.paid_orders}</b></div>
        </div>
        <div class="card section" style="max-width:560px">
          <h3 style="font-size:17px;margin-bottom:4px">🔒 إغلاق الوردية</h3>
          <p class="muted" style="font-size:13px;margin-bottom:12px">فُتحت ${m(t.opened_at)} بواسطة ${t.opened_by??"—"}.
            عدّ الكاش الموجود فعلياً في الصندوق واكتبه هنا؛ النظام يحسب الزيادة أو النقص.</p>
          ${t.unpaid_open?n`<p class="badge badge-unpaid" style="margin-bottom:10px">تنبيه: يوجد ${t.unpaid_open} طلب غير محصّل.</p>`:""}
          <form data-close-form novalidate>
            <div class="field"><label for="sh-count">الكاش المعدود في الصندوق</label>
              <input class="input num" id="sh-count" name="counted" type="number" min="0" step="1" inputmode="numeric" required></div>
            <div class="pay-change num hidden" data-diff></div>
            <div class="field"><label for="sh-note">ملاحظة (اختياري)</label><input class="input" id="sh-note" name="note" maxlength="300"></div>
            <p class="form-error" role="alert"></p>
            <button class="btn btn-gold" type="submit">إغلاق الوردية</button>
          </form>
        </div>`:n`
        <div class="card section" style="max-width:520px">
          <h3 style="font-size:17px;margin-bottom:4px">🔓 فتح وردية جديدة</h3>
          <p class="muted" style="font-size:13px;margin-bottom:12px">اكتب مبلغ الكاش الموجود في الصندوق عند بداية الوردية (الفكّة). لا يمكن التحصيل بدون وردية مفتوحة.</p>
          <form data-open-form novalidate>
            <div class="field"><label for="sh-open">كاش بداية الوردية</label>
              <input class="input num" id="sh-open" name="opening" type="number" min="0" step="1" inputmode="numeric" value="0" required></div>
            <p class="form-error" role="alert"></p>
            <button class="btn btn-gold" type="submit">فتح الوردية</button>
          </form>
        </div>`}

      <div class="section"><h3>سجل الورديات</h3>
        ${v.length?n`<div class="table-wrap"><table class="data">
          <thead><tr><th>#</th><th>الفتح</th><th>الإغلاق</th><th>البداية</th><th>المتوقع</th><th>المعدود</th><th>الفرق</th><th></th></tr></thead>
          <tbody>${v.map(s=>n`<tr data-id="${s.id}">
            <td class="num">${s.id}</td>
            <td class="num" style="font-size:12px">${m(s.opened_at)}<br><span class="muted">${s.opener??""}</span></td>
            <td class="num" style="font-size:12px">${s.closed_at?m(s.closed_at):n`<span class="badge badge-ok">مفتوحة</span>`}<br><span class="muted">${s.closer??""}</span></td>
            <td class="num">${e(s.opening_cash)}</td>
            <td class="num">${s.expected_cash!=null?e(s.expected_cash):"—"}</td>
            <td class="num">${s.counted_cash!=null?e(s.counted_cash):"—"}</td>
            <td>${T(s.difference)}</td>
            <td>${s.status==="closed"?n`<button class="btn btn-sm btn-ghost" data-print type="button">🖨 تقرير</button>`:""}</td>
          </tr>`)}</tbody></table></div>`:S("لا توجد ورديات بعد")}
      </div>`);const a=c("[data-close-form]",r);if(a){const s=c("#sh-count",a);const o=c("[data-diff]",a);s.addEventListener("input",()=>{const l=g(s.value);if(l===null){o.classList.add("hidden");return}const i=l-Number(t.expected_cash);o.classList.remove("hidden");o.classList.toggle("bad",i<0);o.textContent=i===0?"الصندوق مطابق ✓":i>0?`زيادة: ${e(i)}`:`نقص: ${e(-i)}`});a.addEventListener("submit",async l=>{l.preventDefault();const i=c(".form-error",a);const w=z(a);const f=g(w.counted);if(f===null||f<0){i.textContent="اكتب المبلغ المعدود.";return}if(!await D(`إغلاق الوردية بمبلغ معدود ${e(f)}؟`,{okLabel:"إغلاق الوردية"}))return;await L(a.querySelector("[type=submit]"),async()=>{const{data:b,error:k}=await p.rpc("close_shift",{p_counted_cash:f,p_note:(w.note||"").trim()||null});if(k){i.textContent=_(k);return}$(b.difference===0?"تم إغلاق الوردية — الصندوق مطابق ✓":`تم إغلاق الوردية — الفرق ${e(b.difference)}`,b.difference===0?"success":"error",6e3);x(b);u()})})}const d=c("[data-open-form]",r);if(d){d.addEventListener("submit",async s=>{s.preventDefault();const o=c(".form-error",d);const l=g(z(d).opening);if(l===null||l<0){o.textContent="اكتب مبلغاً صحيحاً (0 أو أكثر).";return}await L(d.querySelector("[type=submit]"),async()=>{const{error:i}=await p.rpc("open_shift",{p_opening_cash:l});if(i){o.textContent=_(i);return}$("تم فتح الوردية ✓","success");u()})})}}function x(t){B(n`<div class="receipt">
      <h2>تقرير وردية #${t.id}</h2>
      <div class="r-line"><span>الفتح</span><span>${m(t.opened_at)}</span></div>
      <div class="r-line"><span>الإغلاق</span><span>${t.closed_at?m(t.closed_at):"—"}</span></div>
      <hr>
      <div class="r-line"><span>بداية الصندوق</span><span>${e(t.opening_cash)}</span></div>
      <div class="r-line"><span>مبيعات كاش</span><span>${e(t.cash_sales)}</span></div>
      <div class="r-line"><span>مبيعات بطاقة</span><span>${e(t.card_sales)}</span></div>
      <div class="r-line"><span>مصاريف من الصندوق</span><span>${e(t.cash_expenses)}</span></div>
      <hr>
      <div class="r-line"><span>المتوقع</span><span>${e(t.expected_cash)}</span></div>
      <div class="r-line"><span>المعدود</span><span>${t.counted_cash!=null?e(t.counted_cash):"—"}</span></div>
      <div class="r-line" style="font-weight:bold"><span>الفرق</span><span>${t.difference!=null?e(t.difference):"—"}</span></div>
      ${t.note?n`<p>ملاحظة: ${t.note}</p>`:""}
    </div>`)}r.addEventListener("click",async t=>{if(t.target.closest("[data-retry]"))return u();const a=t.target.closest("[data-print]");if(a){const{data:d,error:s}=await p.rpc("shift_summary",{p_shift_id:Number(a.closest("[data-id]").dataset.id)});if(s){$(_(s),"error");return}x(d)}});u()}
